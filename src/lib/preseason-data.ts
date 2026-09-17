import { PRESEASON_STATUS, PITCHER_POSITIONS, REGULAR_SEASON_STATUS } from "./constants";
import { buildBaseStatMap, isRecomposeEntry, transformEquipment, wasRecompedThisSeason } from "./mmolb-transform";
import type { MmolbApiFeed, MmolbApiPlayer, MmolbApiPlayerRecord } from "./mmolb-api";
import type { PlayerData, RosterPlayer } from "./types";

export interface PreseasonBattingStats {
  PA: number;
  AB: number;
  H: number;
  singles: number;
  doubles: number;
  triples: number;
  homeRuns: number;
  walks: number;
  hitByPitch: number;
  sacrificeFlies: number;
  strikeouts: number;
  totalBases: number;
  OBP: number | null;
  SLG: number | null;
  OPS: number | null;
  SO_PCT: number | null;
}

export interface PreseasonPitchingStats {
  outs: number;
  IP: number;
  earnedRuns: number;
  hitsAllowed: number;
  walks: number;
  strikeouts: number;
  homeRunsAllowed: number;
  ERA: number | null;
  WHIP: number | null;
  K9: number | null;
  HR9: number | null;
}

export interface PreseasonSampleSize {
  PA: number;
  outs: number;
}

/** Pinned P1 -> P2 data contract. Game stats come from the selected Plotter window. */
export interface PreseasonPlayerData extends PlayerData {
  isBench: boolean;
  preseasonBatting: PreseasonBattingStats | null;
  preseasonPitching: PreseasonPitchingStats | null;
  sampleSize: PreseasonSampleSize;
  /** Visible, per-player upstream failures; an empty array means a complete row. */
  dataWarnings: string[];
}

type RawStats = Record<string, number>;

export type PlotterDataWindow = "offseason" | "regular";

export const PLOTTER_WINDOW_STATUS: Readonly<Record<PlotterDataWindow, string>> = Object.freeze({
  offseason: PRESEASON_STATUS,
  regular: REGULAR_SEASON_STATUS,
});

export function isPlotterDataWindow(value: string): value is PlotterDataWindow {
  return value === "offseason" || value === "regular";
}

function findWindowRecord(records: MmolbApiPlayerRecord[], seasonId: string, dataWindow: PlotterDataWindow) {
  return records.find((record) =>
    record.SeasonStatus === PLOTTER_WINDOW_STATUS[dataWindow] && record.SeasonID === seasonId,
  );
}

/** Select exactly the first entry matching both the requested window and live season ID. */
export function extractPlotterStats(
  records: MmolbApiPlayerRecord[],
  currentSeasonId: string,
  dataWindow: PlotterDataWindow,
): Record<string, RawStats> | null;
export function extractPlotterStats(
  records: MmolbApiPlayerRecord[],
  currentSeasonId: string,
  dataWindow: PlotterDataWindow,
  teamId: string,
): RawStats | null;
export function extractPlotterStats(
  records: MmolbApiPlayerRecord[],
  currentSeasonId: string,
  dataWindow: PlotterDataWindow,
  teamId?: string,
): Record<string, RawStats> | RawStats | null {
  const match = findWindowRecord(records, currentSeasonId, dataWindow);
  if (!match) return null;
  return teamId == null ? match.Stats : match.Stats[teamId] ?? null;
}

/**
 * Select exactly the first current-season Offseason entry.
 * Both keys are required: status-only selection can silently reuse stale data.
 */
export function extractPreseasonStats(
  records: MmolbApiPlayerRecord[],
  currentSeasonId: string,
): Record<string, RawStats> | null;
export function extractPreseasonStats(
  records: MmolbApiPlayerRecord[],
  currentSeasonId: string,
  teamId: string,
): RawStats | null;
export function extractPreseasonStats(
  records: MmolbApiPlayerRecord[],
  currentSeasonId: string,
  teamId?: string,
): Record<string, RawStats> | RawStats | null {
  return teamId == null
    ? extractPlotterStats(records, currentSeasonId, "offseason")
    : extractPlotterStats(records, currentSeasonId, "offseason", teamId);
}

function stat(stats: RawStats, key: string): number {
  const value = stats[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function recoverCurrentBuildStats(
  liveStats: RawStats | undefined,
  offseasonStats: RawStats | null,
  sampleKey: "outs" | "plate_appearances",
): RawStats | null {
  if (!liveStats || !offseasonStats || stat(liveStats, sampleKey) <= 0) return null;
  // Both endpoints must agree that these counters fit inside this team's window line.
  // If one response lags or has a different window, keep the attribute fallback.
  return Object.entries(liveStats).every(([key, value]) =>
    Number.isSafeInteger(value) && value >= 0 && value <= stat(offseasonStats, key),
  ) ? liveStats : null;
}

/** Missing keys in an existing MMOLB stat block mean zero; no block means no sample. */
export function computePreseasonBatting(
  stats: RawStats | null | undefined,
): PreseasonBattingStats | null {
  if (!stats) return null;

  const PA = stat(stats, "plate_appearances");
  const AB = stat(stats, "at_bats");
  const singles = stat(stats, "singles");
  const doubles = stat(stats, "doubles");
  const triples = stat(stats, "triples");
  const homeRuns = stat(stats, "home_runs");
  const walks = stat(stats, "walked");
  const hitByPitch = stat(stats, "hit_by_pitch");
  const sacrificeFlies = stat(stats, "sac_flies");
  const strikeouts = stat(stats, "struck_out");
  const H = singles + doubles + triples + homeRuns;
  const totalBases = singles + (2 * doubles) + (3 * triples) + (4 * homeRuns);
  const obpDenominator = AB + walks + hitByPitch + sacrificeFlies;
  const OBP = obpDenominator > 0
    ? (H + walks + hitByPitch) / obpDenominator
    : null;
  const SLG = AB > 0 ? totalBases / AB : null;

  return {
    PA,
    AB,
    H,
    singles,
    doubles,
    triples,
    homeRuns,
    walks,
    hitByPitch,
    sacrificeFlies,
    strikeouts,
    totalBases,
    OBP,
    SLG,
    OPS: OBP != null && SLG != null ? OBP + SLG : null,
    SO_PCT: PA > 0 ? strikeouts / PA : null,
  };
}

/** IP is always derived from outs; MMOLB does not use baseball's .1/.2 display notation here. */
export function computePreseasonPitching(
  stats: RawStats | null | undefined,
): PreseasonPitchingStats | null {
  if (!stats) return null;

  const outs = stat(stats, "outs");
  const earnedRuns = stat(stats, "earned_runs");
  const hitsAllowed = stat(stats, "hits_allowed");
  const walks = stat(stats, "walks");
  const strikeouts = stat(stats, "strikeouts");
  const homeRunsAllowed = stat(stats, "home_runs_allowed");
  const IP = outs / 3;

  return {
    outs,
    IP,
    earnedRuns,
    hitsAllowed,
    walks,
    strikeouts,
    homeRunsAllowed,
    ERA: IP > 0 ? (9 * earnedRuns) / IP : null,
    WHIP: IP > 0 ? (walks + hitsAllowed) / IP : null,
    K9: IP > 0 ? (9 * strikeouts) / IP : null,
    HR9: IP > 0 ? (9 * homeRunsAllowed) / IP : null,
  };
}

/**
 * True when the player was recomposed during the current Offseason. A recompose
 * keeps the player ID, so the Offseason record can mix the old and new player's
 * games. A recompose earlier in the season is fine: every Offseason game came after it.
 * Proof of a previous player: a recompose event this Offseason in the player's own
 * feed, or any record from before this Offseason. A player simply created this
 * Offseason has neither, and its games are all its own.
 */
export function wasRecomposedThisOffseason(
  raw: MmolbApiPlayer | null,
  records: MmolbApiPlayerRecord[],
  currentSeasonId: string,
  feed: MmolbApiFeed | null = null,
): boolean {
  const current = records.find((record) => record.SeasonID === currentSeasonId);
  if (!current) return false;
  // A recompose event this Offseason is direct proof; it doesn't need the birth fields.
  const recomposeInFeed = (feed?.feed ?? []).some((entry) =>
    isRecomposeEntry(entry) && entry.season === current.Season && entry.status === PRESEASON_STATUS,
  );
  if (recomposeInFeed) return true;
  if (raw?.Birthday !== PRESEASON_STATUS || raw.Birthseason !== current.Season) return false;
  return records.some((record) =>
    record.Season < current.Season ||
    (record.SeasonID === currentSeasonId && record.SeasonStatus !== PRESEASON_STATUS),
  );
}

/**
 * True when the selected window's record can hold a previous player's games.
 * Offseason: see wasRecomposedThisOffseason. Regular Season: the between-season
 * Offseason carries the previous season's number, so any recompose numbered this
 * season came on or after opening day, and the Regular Season record (same player
 * ID) still holds the old player's games. Feed proof first, then the builder's
 * birth-field rule (born after the season started, with earlier-season records).
 */
export function wasRecomposedInWindow(
  raw: MmolbApiPlayer | null,
  records: MmolbApiPlayerRecord[],
  currentSeasonId: string,
  feed: MmolbApiFeed | null,
  dataWindow: PlotterDataWindow,
): boolean {
  if (dataWindow === "offseason") return wasRecomposedThisOffseason(raw, records, currentSeasonId, feed);
  const current = records.find((record) => record.SeasonID === currentSeasonId);
  if (!current) return false;
  const recomposeInFeed = (feed?.feed ?? []).some((entry) =>
    isRecomposeEntry(entry) && entry.season === current.Season,
  );
  if (recomposeInFeed) return true;
  return raw != null && wasRecompedThisSeason(raw, records, currentSeasonId);
}

/** The new build was born inside the window being plotted, so its live counters cover only that window. */
function bornInWindow(raw: MmolbApiPlayer | null, season: number, dataWindow: PlotterDataWindow): boolean {
  if (raw?.Birthseason !== season) return false;
  return dataWindow === "offseason"
    ? raw.Birthday === PRESEASON_STATUS
    : typeof raw.Birthday === "number" && raw.Birthday > 1;
}

function playerRole(position: string | null): "batter" | "pitcher" {
  const basePosition = position?.replace(/\d+$/, "") ?? "";
  return PITCHER_POSITIONS.has(basePosition) ? "pitcher" : "batter";
}

/**
 * Combine roster identity, live base attributes, and the selected Plotter window block.
 * The live player counters reset on a recompose. Only use them when the new
 * build was born during the window being plotted and that window is still open,
 * so they cannot include play from another phase. Names are display-only for both sources.
 */
export function buildPreseasonPlayerData(
  rosterPlayer: RosterPlayer,
  raw: MmolbApiPlayer | null,
  records: MmolbApiPlayerRecord[] | null,
  currentSeasonId: string,
  teamId: string,
  dataWarnings: string[] = [],
  feed: MmolbApiFeed | null = null,
  liveSeasonStatus?: string,
  dataWindow: PlotterDataWindow = "offseason",
): PreseasonPlayerData {
  const position = raw?.Position ?? rosterPlayer.position ?? null;
  const role = playerRole(position);
  const recomposed = records != null &&
    wasRecomposedInWindow(raw, records, currentSeasonId, feed, dataWindow);
  const windowRecord = records && findWindowRecord(records, currentSeasonId, dataWindow);
  const windowStats = windowRecord?.Stats[teamId] ?? null;
  let selected = windowStats;
  if (recomposed) {
    selected = liveSeasonStatus === PLOTTER_WINDOW_STATUS[dataWindow] && windowRecord &&
      bornInWindow(raw, windowRecord.Season, dataWindow) &&
      !records.some((record) => record.Season > windowRecord.Season)
      ? recoverCurrentBuildStats(raw?.Stats?.[teamId], windowStats, role === "pitcher" ? "outs" : "plate_appearances")
      : null;
  }
  const preseasonBatting = role === "batter"
    ? computePreseasonBatting(selected)
    : null;
  const preseasonPitching = role === "pitcher"
    ? computePreseasonPitching(selected)
    : null;
  const lesserBoons = (raw?.LesserBoon ?? raw?.LesserBoons ?? []).map((boon) => boon.Name);
  const greaterBoons = (raw?.GreaterBoon ?? raw?.GreaterBoons ?? []).map((boon) => boon.Name);
  const modifications = (raw?.Modification ?? raw?.Modifications ?? []).map((modification) => modification.Name);
  const pitches = (raw?.PitchTypes ?? []).map((name, index) => ({
    name: name.toLowerCase(),
    frequency: raw?.PitchSelection?.[index] ?? 0,
  })).sort((a, b) => b.frequency - a.frequency);

  return {
    name: raw ? `${raw.FirstName} ${raw.LastName}` : rosterPlayer.name,
    firstName: raw?.FirstName ?? rosterPlayer.firstName,
    lastName: raw?.LastName ?? rosterPlayer.lastName,
    level: raw?.Level ?? rosterPlayer.level,
    teamName: null,
    teamEmoji: null,
    position,
    durability: Math.min(Math.max(Math.round(raw?.LesserDurability ?? 5), 0), 5),
    stats: raw ? buildBaseStatMap(raw) : {},
    equipment: raw ? transformEquipment(raw) : undefined,
    lesserBoons,
    greaterBoons,
    modifications,
    mmolbPlayerId: raw?._id ?? rosterPlayer.mmolbPlayerId,
    pitches,
    // The Plotter's recompose notice identifies rows that still lack a clean sample.
    ...(recomposed && !selected ? { recomped: true } : {}),
    isBench: rosterPlayer.isBench,
    preseasonBatting,
    preseasonPitching,
    sampleSize: {
      PA: preseasonBatting?.PA ?? 0,
      outs: preseasonPitching?.outs ?? 0,
    },
    dataWarnings,
  };
}
