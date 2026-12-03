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

  // Which player each saved piece of a build was made for: the PlayerData.recomposedAt
  // in effect when it was saved ("never" if none). Keys: `${playerId}` for the archetype
  // pick, `${playerId}::${archetypeId}::${statName}` for each custom target. A recompose
  // keeps the ID, so a newer recompose time means that piece belongs to the old player.
  // No entry = saved without that knowledge; such pieces are never dropped.
  playerBuildStamps: Record<string, string>;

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
  "archetypeId" | "playerArchetypes" | "playerTargetOverrides" | "playerBuildStamps"
>;

const NEVER_RECOMPOSED = "never";

/**
 * Record which player one saved piece (stamp key) was saved for: the loaded
 * player's recompose time when this is the loaded player and that time is known;
 * otherwise the stamp is removed, so that piece is never dropped automatically.
 * Only the piece being saved is touched; the rest of the build keeps its own stamps.
 */
function stampPiece(
  state: Pick<PlayerStore, "player" | "playerBuildStamps">,
  playerId: string,
  stampKey: string,
): Record<string, string> {
  const next = { ...state.playerBuildStamps };
  const current = state.player;
  if (current?.mmolbPlayerId === playerId && current.recomposedAt !== undefined) {
    // Never stamp older than what this player's pieces already prove: a save made
    // while a stale (older) response is loaded takes the newest known stamp instead,
    // so the next fresh load can't mistake it for the previous player's.
    let stamp = current.recomposedAt ?? NEVER_RECOMPOSED;
    for (const [key, known] of Object.entries(next)) {
      if ((key === playerId || key.startsWith(`${playerId}::`)) && isNewerRecompose(known, stamp)) stamp = known;
    }
    next[stampKey] = stamp;
  } else {
    delete next[stampKey];
  }
  return next;
}

/** True when recompose stamp `a` is a later player than `b` ("never" is the earliest). */
function isNewerRecompose(a: string, b: string): boolean {
  if (a === NEVER_RECOMPOSED) return false;
  return b === NEVER_RECOMPOSED || Date.parse(a) > Date.parse(b);
}

/**
 * Drop the pieces of a player's saved build (archetype pick, individual custom
 * targets) that were saved for an older player than the one just loaded: a
 * recompose keeps the ID, so they belong to the previous player. Only stamped
 * pieces can be dropped. Pieces saved before stamps existed, or while the feed was
 * unreadable, are kept, because a wrong keep costs one re-pick and a wrong drop
 * loses the user's work. A stale response (older time, or none) never counts as newer.
 */
export function forgetRecomposedBuild(
  state: SavedBuildState,
  player: PlayerData,
): Partial<SavedBuildState> {
  const id = player.mmolbPlayerId;
  const loaded = player.recomposedAt;
  if (loaded == null) return {};
  const isStale = (stampKey: string) => {
    const stamp = state.playerBuildStamps[stampKey];
    return stamp !== undefined && isNewerRecompose(loaded, stamp);
  };

  const playerBuildStamps = { ...state.playerBuildStamps };
  let changed = false;

  const playerArchetypes = { ...state.playerArchetypes };
  const droppedPick = isStale(id) ? state.playerArchetypes[id] : undefined;
  if (isStale(id)) {
    delete playerArchetypes[id];
    delete playerBuildStamps[id];
    changed = true;
  }

  const playerTargetOverrides: Record<string, Record<string, number>> = {};
  for (const [key, targets] of Object.entries(state.playerTargetOverrides)) {
    if (!key.startsWith(`${id}::`)) {
      playerTargetOverrides[key] = targets;
      continue;
    }
    const kept: Record<string, number> = {};
    for (const [stat, value] of Object.entries(targets)) {
      if (isStale(`${key}::${stat}`)) {
        delete playerBuildStamps[`${key}::${stat}`];
        changed = true;
      } else {
        kept[stat] = value;
      }
    }
    if (Object.keys(kept).length > 0) playerTargetOverrides[key] = kept;
  }

  if (!changed) return {};
  return {
    playerArchetypes,
    playerTargetOverrides,
    playerBuildStamps,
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
      playerBuildStamps: {},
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
        return { playerArchetypes: next, playerBuildStamps: stampPiece(state, playerId, playerId) };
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
          playerBuildStamps: stampPiece(state, playerId, `${key}::${statName}`),
        };
      }),
      clearTargetOverrides: (playerId, archetypeId) => set((state) => {
        const key = `${playerId}::${archetypeId}`;
        if (!(key in state.playerTargetOverrides)) return {};
        const playerBuildStamps = Object.fromEntries(
          Object.entries(state.playerBuildStamps).filter(([stampKey]) => !stampKey.startsWith(`${key}::`)),
        );
        const next = { ...state.playerTargetOverrides };
        delete next[key];
        return { playerTargetOverrides: next, playerBuildStamps };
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
          const cleanup = forgetRecomposedBuild(get(), player);
          // A shared link's archetype outranks the recompose cleanup. When this player has no
          // saved pick of their own, the link's pick is saved as theirs so the dropdown restores
          // it like one (the Arsenal Sage gate opens only for a player's own pick, never the
          // last-used fallback). A pick the user already saved always wins, so reloading a link
          // URL never overwrites it. Custom builds can't travel in a link, so "__custom" is not saved.
          const playerId = player.mmolbPlayerId;
          const picks = cleanup.playerArchetypes ?? get().playerArchetypes;
          const savesLinkPick = !!requestedArchetypeId && requestedArchetypeId !== "__custom" && !(playerId in picks);
          const linked = requestedArchetypeId
            ? {
                archetypeId: requestedArchetypeId,
                ...(savesLinkPick
                  ? {
                      playerArchetypes: { ...picks, [playerId]: requestedArchetypeId },
                      playerBuildStamps: stampPiece(
                        { player, playerBuildStamps: cleanup.playerBuildStamps ?? get().playerBuildStamps },
                        playerId,
                        playerId,
                      ),
                    }
                  : {}),
              }
            : {};
          set({
            player,
            loading: false,
            error: null,
            recentPlayers: addToRecent(get().recentPlayers, player),
            ...cleanup,
            ...linked,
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
        playerBuildStamps: state.playerBuildStamps,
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
