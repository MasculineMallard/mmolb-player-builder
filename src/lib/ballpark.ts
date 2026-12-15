/**
 * Debonair DIRT Diary: ballpark settings math. Pure functions, no I/O.
 *
 * A park is "customized" when the team has ever changed a setting (the game API's
 * BallparkConfig is not null). League averages and ranges use customized parks only
 * (owner decision 2026-12-08); uncustomized parks are drawn as PROBABLE_DEFAULT.
 */

import type { MmolbApiTeamBrief } from "./mmolb-api";

export const SETTING_KEYS = [
  "leftField",
  "centerField",
  "rightField",
  "wallHeight",
  "basepathLength",
  "foulTerritoryLine",
  "lighting",
] as const;

export type SettingKey = (typeof SETTING_KEYS)[number];

export type ParkConfig = Record<SettingKey, number> & { surface: string };

export interface BallparkTeam {
  id: string;
  leagueId: string;
  location: string;
  name: string;
  emoji: string;
  color: string;
  ballparkName: string | null;
  /** null = the team never customized its park */
  config: ParkConfig | null;
}

/** One team read live from the game API, with its equipped relic ids. */
export type LiveBallpark = BallparkTeam & { relics: string[] };

/** A game API team doc as a DIRT team. The game sends a null BallparkConfig until a setting is changed. */
export function teamFromApi(doc: MmolbApiTeamBrief, leagueId: string): BallparkTeam {
  const c = doc.BallparkConfig;
  return {
    id: doc._id,
    leagueId,
    location: doc.Location ?? "",
    name: doc.Name ?? "",
    emoji: doc.Emoji ?? "",
    color: doc.Color ?? "",
    ballparkName: doc.BallparkName ?? null,
    config: c
      ? {
          surface: c.PlayingSurface,
          leftField: c.LeftFieldDepth,
          centerField: c.CenterFieldDepth,
          rightField: c.RightFieldDepth,
          wallHeight: c.WallHeight,
          basepathLength: c.BasepathLength,
          foulTerritoryLine: c.FoulTerritoryLine,
          lighting: c.Lighting,
        }
      : null,
  };
}

export interface Range {
  min: number;
  /** Unrounded; round only for display. */
  avg: number;
  max: number;
}

export interface RankedSurface {
  name: string;
  count: number;
  /** Competition rank: 1, 2, 2, 4 */
  rank: number;
  tied: boolean;
  /** "#1" or "T-2" */
  label: string;
}

export interface ParkSummary {
  active: number;
  customized: number;
  /** Every surface in use among customized parks, most common first, ties alphabetical. */
  surfaces: RankedSurface[];
  /** null when no park in the group is customized. */
  ranges: Record<SettingKey, Range> | null;
}

/**
 * Inferred, not exposed by the game: every setting's mode across all configured parks,
 * and 39 configured parks match all seven numbers exactly (RESEARCH.md, 2026-12-08).
 */
export const PROBABLE_DEFAULT: ParkConfig = {
  surface: "Grass",
  leftField: 330,
  centerField: 400,
  rightField: 330,
  wallHeight: 8,
  basepathLength: 90,
  foulTerritoryLine: 60,
  lighting: 50000,
};

export function rankSurfaces(counts: Map<string, number>): RankedSurface[] {
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const perCount = new Map<number, number>();
  for (const [, count] of sorted) perCount.set(count, (perCount.get(count) ?? 0) + 1);

  let rank = 1;
  return sorted.map(([name, count], i) => {
    if (i > 0 && count < sorted[i - 1][1]) rank = i + 1;
    const tied = (perCount.get(count) ?? 0) > 1;
    return { name, count, rank, tied, label: `${tied ? "T-" : "#"}${rank}` };
  });
}

export function summarizeParks(teams: BallparkTeam[]): ParkSummary {
  const configs = teams.flatMap((t) => (t.config ? [t.config] : []));

  const surfaceCounts = new Map<string, number>();
  for (const c of configs) surfaceCounts.set(c.surface, (surfaceCounts.get(c.surface) ?? 0) + 1);

  let ranges: Record<SettingKey, Range> | null = null;
  if (configs.length > 0) {
    ranges = {} as Record<SettingKey, Range>;
    for (const key of SETTING_KEYS) {
      const values = configs.map((c) => c[key]);
      ranges[key] = {
        min: Math.min(...values),
        avg: values.reduce((sum, v) => sum + v, 0) / values.length,
        max: Math.max(...values),
      };
    }
  }

  return {
    active: teams.length,
    customized: configs.length,
    surfaces: rankSurfaces(surfaceCounts),
    ranges,
  };
}
