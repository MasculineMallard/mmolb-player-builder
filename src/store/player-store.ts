"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { isAbortError } from "@/lib/utils";
import { BASE_PATH } from "@/lib/constants";
import type { PlayerData, RosterPlayer, TeamSearchResult } from "@/lib/types";

export interface RecentPlayer {
  mmolbPlayerId: string;
  name: string;
  level: number;
  teamName: string | null;
  teamEmoji: string | null;
  position: string | null;
  viewedAt: number;
}

const MAX_RECENT = 10;

interface PlayerStore {
  // Current player
  player: PlayerData | null;
  loading: boolean;
  error: string | null;

  // Selected archetype
  archetypeId: string | null;

  // Per-player archetype mapping (playerId -> archetypeId)
  playerArchetypes: Record<string, string>;

  // Per-player manual position override (playerId -> position), persisted so
  // Mulch-o-Meter re-assignments (e.g. DHs the API mislabels) stick across visits.
  playerPositionOverrides: Record<string, string>;

  // Per-player + per-archetype custom stat target overrides.
  // Keyed by `${playerId}::${archetypeId}` -> { statName: target }
  playerTargetOverrides: Record<string, Record<string, number>>;

  // Last seen birth stamp per player (playerId -> PlayerData.birthKey), used to
  // spot a recompose: same ID, new player, so the saved build no longer applies.
  playerBirthKeys: Record<string, string>;

  // Last loaded team roster (for quick switching)
  lastTeam: TeamSearchResult | null;
  lastRoster: RosterPlayer[];

  // Recently viewed players
  recentPlayers: RecentPlayer[];

  // Compare mode
  comparePlayer: PlayerData | null;
  compareLoading: boolean;
  compareError: string | null;

  // Actions
  setPlayer: (player: PlayerData | null) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  setArchetypeId: (id: string | null) => void;
  setPlayerArchetype: (playerId: string, archetypeId: string | null) => void;
  setPlayerPositionOverride: (playerId: string, position: string | null) => void;
  setTargetOverride: (playerId: string, archetypeId: string, statName: string, target: number) => void;
  clearTargetOverrides: (playerId: string, archetypeId: string) => void;
  setLastTeam: (team: TeamSearchResult | null, roster: RosterPlayer[]) => void;
  clearCompare: () => void;

  // Async actions
  importPlayer: (mmolbPlayerId: string) => Promise<void>;
  refreshPlayer: () => Promise<void>;
  importComparePlayer: (mmolbPlayerId: string) => Promise<void>;
}

// Abort controllers for in-flight requests
let importAbort: AbortController | null = null;
let compareAbort: AbortController | null = null;

function addToRecent(
  recentPlayers: RecentPlayer[],
  player: PlayerData
): RecentPlayer[] {
  const entry: RecentPlayer = {
    mmolbPlayerId: player.mmolbPlayerId,
    name: player.name,
    level: player.level,
    teamName: player.teamName,
    teamEmoji: player.teamEmoji,
    position: player.position,
    viewedAt: Date.now(),
  };
  const filtered = recentPlayers.filter(
    (r) => r.mmolbPlayerId !== player.mmolbPlayerId
  );
  return [entry, ...filtered].slice(0, MAX_RECENT);
}

type SavedBuildState = Pick<
  PlayerStore,
  "archetypeId" | "playerArchetypes" | "playerTargetOverrides" | "playerBirthKeys"
>;

/**
 * Drop the archetype pick and custom targets saved for a player when a recompose
 * has replaced them under the same ID. A changed birth stamp means a recompose.
 * A player seen before stamps were stored falls back to the recomposed-this-season flag.
 */
export function forgetRecomposedBuild(
  state: SavedBuildState,
  player: PlayerData,
): Partial<SavedBuildState> {
  const id = player.mmolbPlayerId;
  const stamp = player.birthKey;
  if (!stamp) return {};
  const known = state.playerBirthKeys[id];
  if (known === stamp) return {};

  const playerBirthKeys = { ...state.playerBirthKeys, [id]: stamp };
  if (known === undefined && !player.recomped) return { playerBirthKeys };

  const playerArchetypes = { ...state.playerArchetypes };
  delete playerArchetypes[id];
  const playerTargetOverrides = Object.fromEntries(
    Object.entries(state.playerTargetOverrides).filter(([key]) => !key.startsWith(`${id}::`)),
  );
  return { playerBirthKeys, playerArchetypes, playerTargetOverrides, archetypeId: null };
}

async function fetchPlayer(
  mmolbPlayerId: string,
  signal: AbortSignal,
  fresh = false,
): Promise<PlayerData> {
  const url = fresh
    ? `${BASE_PATH}/api/players/${mmolbPlayerId}?fresh=1`
    : `${BASE_PATH}/api/players/${mmolbPlayerId}`;
  const res = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
  });
  if (!res.ok) {
    throw new Error(
      res.status === 404
        ? "Player not found"
        : res.status === 422
          ? "Player exists but has no stats yet"
          : res.status === 503
            ? "MMOLB API is temporarily unavailable. Try again in a moment."
            : `Server error (${res.status})`
    );
  }
  try {
    return await res.json();
  } catch {
    throw new Error("Invalid response from server");
  }
}

export const usePlayerStore = create<PlayerStore>()(
  persist(
    (set, get) => ({
      player: null,
      loading: false,
      error: null,
      archetypeId: null,
      playerArchetypes: {},
      playerPositionOverrides: {},
      playerTargetOverrides: {},
      playerBirthKeys: {},
      lastTeam: null,
      lastRoster: [],
      recentPlayers: [],
      comparePlayer: null,
      compareLoading: false,
      compareError: null,

      setPlayer: (player) => set({ player, error: null }),
      setLoading: (loading) => set({ loading }),
      setError: (error) => set({ error, loading: false }),
      setArchetypeId: (archetypeId) => set({ archetypeId }),
      setPlayerArchetype: (playerId, archetypeId) => set((state) => {
        const next = { ...state.playerArchetypes };
        if (archetypeId) {
          next[playerId] = archetypeId;
        } else {
          delete next[playerId];
        }
        return { playerArchetypes: next };
      }),
      setPlayerPositionOverride: (playerId, position) => set((state) => {
        const next = { ...state.playerPositionOverrides };
        if (position) {
          next[playerId] = position;
        } else {
          delete next[playerId];
        }
        return { playerPositionOverrides: next };
      }),
      setTargetOverride: (playerId, archetypeId, statName, target) => set((state) => {
        const key = `${playerId}::${archetypeId}`;
        const existing = state.playerTargetOverrides[key] ?? {};
        return {
          playerTargetOverrides: {
            ...state.playerTargetOverrides,
            [key]: { ...existing, [statName]: target },
          },
        };
      }),
      clearTargetOverrides: (playerId, archetypeId) => set((state) => {
        const key = `${playerId}::${archetypeId}`;
        if (!(key in state.playerTargetOverrides)) return {};
        const next = { ...state.playerTargetOverrides };
        delete next[key];
        return { playerTargetOverrides: next };
      }),
      setLastTeam: (lastTeam, lastRoster) => set({ lastTeam, lastRoster }),
      clearCompare: () => set({ comparePlayer: null, compareError: null }),

      importPlayer: async (mmolbPlayerId) => {
        importAbort?.abort();
        const controller = new AbortController();
        importAbort = controller;

        set({ loading: true, error: null });
        try {
          const player = await fetchPlayer(mmolbPlayerId, controller.signal);
          if (controller.signal.aborted) {
            set({ loading: false });
            return;
          }
          set({
            player,
            loading: false,
            error: null,
            recentPlayers: addToRecent(get().recentPlayers, player),
            ...forgetRecomposedBuild(get(), player),
          });
        } catch (e) {
          if (isAbortError(e)) {
            set({ loading: false });
            return;
          }
          console.error("Import player error:", e);
          set({
            error: e instanceof Error ? e.message : "Failed to load player",
            loading: false,
          });
        }
      },

      refreshPlayer: async () => {
        const current = get().player;
        if (!current) return;
        importAbort?.abort();
        const controller = new AbortController();
        importAbort = controller;
        set({ loading: true, error: null });
        try {
          const player = await fetchPlayer(current.mmolbPlayerId, controller.signal, true);
          if (controller.signal.aborted) { set({ loading: false }); return; }
          set({
            player,
            loading: false,
            error: null,
            recentPlayers: addToRecent(get().recentPlayers, player),
            ...forgetRecomposedBuild(get(), player),
          });
        } catch (e) {
          if (isAbortError(e)) { set({ loading: false }); return; }
          set({ error: e instanceof Error ? e.message : "Failed to refresh", loading: false });
        }
      },

      importComparePlayer: async (mmolbPlayerId) => {
        compareAbort?.abort();
        const controller = new AbortController();
        compareAbort = controller;

        set({ compareLoading: true, compareError: null });
        try {
          const player = await fetchPlayer(mmolbPlayerId, controller.signal);
          if (controller.signal.aborted) {
            set({ compareLoading: false });
            return;
          }
          set({ comparePlayer: player, compareLoading: false });
        } catch (e) {
          if (isAbortError(e)) {
            set({ compareLoading: false });
            return;
          }
          console.error("Compare player error:", e);
          set({
            compareLoading: false,
            compareError: e instanceof Error ? e.message : "Failed to load compare player",
          });
        }
      },
    }),
    {
      name: "mmolb-player-store",
      version: 5,
      partialize: (state) => ({
        player: state.player,
        archetypeId: state.archetypeId,
        playerArchetypes: state.playerArchetypes,
        playerPositionOverrides: state.playerPositionOverrides,
        playerTargetOverrides: state.playerTargetOverrides,
        playerBirthKeys: state.playerBirthKeys,
        recentPlayers: state.recentPlayers,
      }),
      migrate: (persisted, version) => {
        const old = persisted as Record<string, unknown>;
        if (version < 2) {
          console.warn(`[player-store] migrating from v${version} to v5`);
          return {
            player: old.player ?? null,
            archetypeId: old.archetypeId ?? null,
            playerArchetypes: {},
            playerPositionOverrides: {},
            playerTargetOverrides: {},
            recentPlayers: [],
          };
        }
        if (version < 3) {
          console.warn(`[player-store] migrating from v${version} to v5`);
          return { ...old, playerArchetypes: {}, playerPositionOverrides: {}, playerTargetOverrides: {} };
        }
        if (version < 4) {
          console.warn(`[player-store] migrating from v${version} to v5`);
          return { ...old, playerPositionOverrides: {}, playerTargetOverrides: {} };
        }
        if (version < 5) {
          console.warn(`[player-store] migrating from v${version} to v5`);
          return { ...old, playerPositionOverrides: {} };
        }
        return persisted as Record<string, unknown>;
      },
    }
  )
);
