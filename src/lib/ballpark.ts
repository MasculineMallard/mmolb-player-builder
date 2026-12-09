/**
 * Debonair DIRT Diary: ballpark settings math. Pure functions, no I/O.
 *
 * A park is "customized" when the team has ever changed a setting (MMOLDB has a
 * ballpark_config row for it). League averages and ranges use customized parks only
 * (owner decision 2026-12-08); uncustomized parks are drawn as PROBABLE_DEFAULT.
 */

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

/** The three surface cards, plus any surfaces tied with the third card that didn't fit. */
export function topSurfaces(ranked: RankedSurface[]): { top: RankedSurface[]; alsoTied: RankedSurface[] } {
  const top = ranked.slice(0, 3);
  if (top.length < 3) return { top, alsoTied: [] };
  const cutoff = top[2].count;
  return { top, alsoTied: ranked.slice(3).filter((s) => s.count === cutoff) };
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

/** Whole-number difference from the league average, as the settings table shows it. */
export function parkDelta(park: ParkConfig, ranges: Record<SettingKey, Range>): Record<SettingKey, number> {
  const delta = {} as Record<SettingKey, number>;
  for (const key of SETTING_KEYS) delta[key] = Math.round(park[key]) - Math.round(ranges[key].avg);
  return delta;
}
