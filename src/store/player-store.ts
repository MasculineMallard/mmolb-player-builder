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

  // Which player a saved build was made for: playerId -> the PlayerData.recomposedAt
  // in effect when the archetype or targets were saved ("never" if none). A recompose
  // keeps the ID, so a newer recompose time means the build belongs to the old player.
  // No entry = made without that knowledge; such builds are never dropped.
  playerBuildRecomposedAt: Record<string, string>;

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
  importPlayer: (mmolbPlayerId: string, requestedArchetypeId?: string | null) => Promise<void>;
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
  "archetypeId" | "playerArchetypes" | "playerTargetOverrides" | "playerBuildRecomposedAt"
>;

const NEVER_RECOMPOSED = "never";

/**
 * Record which player a build is being saved for. Stamps it with the current
 * player's recompose time when this is the loaded player and that time is known;
 * otherwise removes the stamp, so the build is never dropped automatically.
 */
function stampBuild(
  state: Pick<PlayerStore, "player" | "playerBuildRecomposedAt">,
  playerId: string,
): Record<string, string> {
  const next = { ...state.playerBuildRecomposedAt };
  const current = state.player;
  if (current?.mmolbPlayerId === playerId && current.recomposedAt !== undefined) {
    const candidate = current.recomposedAt ?? NEVER_RECOMPOSED;
    const existing = next[playerId];
    // Never move a stamp backwards: an edit made while a stale (older) response is
    // loaded keeps the newer stamp, so the next fresh load can't mistake it for old.
    if (existing === undefined || !isNewerRecompose(existing, candidate)) next[playerId] = candidate;
  } else {
    delete next[playerId];
  }
  return next;
}

/** True when recompose stamp `a` is a later player than `b` ("never" is the earliest). */
function isNewerRecompose(a: string, b: string): boolean {
  if (a === NEVER_RECOMPOSED) return false;
  return b === NEVER_RECOMPOSED || Date.parse(a) > Date.parse(b);
}

/**
 * Drop the archetype pick and custom targets saved for a player when a recompose
 * newer than the one the build was made under has replaced them (same ID, new
 * player). Only a stamped build can be dropped: a build saved before stamps existed,
 * or while the feed was unreadable, is kept, because a wrong keep costs one re-pick
 * and a wrong drop loses the user's work. A stale response (older time, or none)
 * never counts as newer.
 */
export function forgetRecomposedBuild(
  state: SavedBuildState,
  player: PlayerData,
): Partial<SavedBuildState> {
  const id = player.mmolbPlayerId;
  if (player.recomposedAt == null) return {};
  const madeUnder = state.playerBuildRecomposedAt[id];
  if (madeUnder === undefined || !isNewerRecompose(player.recomposedAt, madeUnder)) return {};

  const droppedPick = state.playerArchetypes[id];
  const playerArchetypes = { ...state.playerArchetypes };
  delete playerArchetypes[id];
  const playerTargetOverrides = Object.fromEntries(
    Object.entries(state.playerTargetOverrides).filter(([key]) => !key.startsWith(`${id}::`)),
  );
  const playerBuildRecomposedAt = { ...state.playerBuildRecomposedAt };
  delete playerBuildRecomposedAt[id];
  return {
    playerArchetypes,
    playerTargetOverrides,
    playerBuildRecomposedAt,
    // The dropdown falls back to the last-used archetype; clear it only when that is the dropped pick.
    ...(droppedPick !== undefined && state.archetypeId === droppedPick ? { archetypeId: null } : {}),
  };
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
      playerBuildRecomposedAt: {},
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
        return { playerArchetypes: next, playerBuildRecomposedAt: stampBuild(state, playerId) };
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
          playerBuildRecomposedAt: stampBuild(state, playerId),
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

      importPlayer: async (mmolbPlayerId, requestedArchetypeId) => {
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
            // A shared link's archetype outranks the recompose cleanup above.
            ...(requestedArchetypeId ? { archetypeId: requestedArchetypeId } : {}),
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
        playerBuildRecomposedAt: state.playerBuildRecomposedAt,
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
