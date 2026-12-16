/**
 * Static reference data for the roster evaluator.
 * Stat tiers = S15 canonical set, single-sourced from src/data/stat-tiers.json
 * (shared with mmolb/sample_eval.py and percentile-builder.ts — ends the drift).
 * Percentile tables from early S11 league data.
 */

import type { PercentileEntry, PlayerRole } from "./evaluator-types";
import type { Archetype } from "./types";
import { createJsonCache, isNonArrayObject } from "./json-cache";
import { BASE_PATH } from "./constants";
import statTiers from "../data/stat-tiers.json";
import type { BoonEntry, BoonsMerged } from "./modifier-source";

// ---------------------------------------------------------------------------
// Stat Tiers (S15 regression — which stats actually matter). Sourced from the
// shared stat-tiers.json so the app, the Python CLI, and the attribute
// percentile builder can never drift apart. See references/s15-tier-rationale.md.
// S17: the JSON's `conditional` block moves Intuition to T2 for pitchers with
// enough pitch types; getStatTiers applies it per player.
// ---------------------------------------------------------------------------

type TierName = "T1" | "T2" | "T3";
type TierLists = { T1: string[]; T2: string[]; T3: string[] };
interface ConditionalTier { minPitchTypes: number; atOrAbove: TierName; below: TierName }
interface StatTiersFile {
  version: string;
  batter: TierLists;
  pitcher: TierLists;
  conditional?: Partial<Record<PlayerRole, Record<string, ConditionalTier>>>;
}
const tiersFile = statTiers as StatTiersFile;
const TIER_NAMES: readonly TierName[] = ["T1", "T2", "T3"];

/** Base tier lists, before any per-player conditional rule. Use getStatTiers to score a player. */
export const STAT_TIERS: Record<PlayerRole, TierLists> = {
  batter: tiersFile.batter,
  pitcher: tiersFile.pitcher,
};

/** Stamp of the tier rules; caches built from tiers (e.g. the attribute-percentile table) carry it. */
export const STAT_TIERS_VERSION: string = tiersFile.version;

/** Pitch-type count at which Intuition moves from T3 to T2 for pitchers. */
export const INTUITION_MIN_PITCH_TYPES: number = statTiers.conditional.pitcher.intuition.minPitchTypes;

/** Number of distinct pitch types (case-insensitive). Missing list counts as 0. */
export function pitchTypeCount(pitches?: { name: string }[] | null): number {
  if (!pitches) return 0;
  return new Set(pitches.map((p) => p.name.toLowerCase())).size;
}

/**
 * Effective tier lists for one player: the base lists with every `conditional`
 * rule for the role applied (stat moves to `atOrAbove` when pitchCount reaches
 * `minPitchTypes`, else to `below`). Returns fresh arrays; STAT_TIERS is never mutated.
 */
export function getStatTiers(role: PlayerRole, pitchCount = 0): TierLists {
  const base = STAT_TIERS[role];
  const tiers: TierLists = { T1: [...base.T1], T2: [...base.T2], T3: [...base.T3] };
  const rules = tiersFile.conditional?.[role] ?? {};
  for (const [stat, rule] of Object.entries(rules)) {
    for (const t of TIER_NAMES) tiers[t] = tiers[t].filter((s) => s !== stat);
    tiers[pitchCount >= rule.minPitchTypes ? rule.atOrAbove : rule.below].push(stat);
  }
  return tiers;
}

/** Plain-language rule for a stat whose tier depends on the pitch count (shown as a star), or null. */
export function conditionalTierNote(role: PlayerRole, stat: string): string | null {
  const rule = tiersFile.conditional?.[role]?.[stat];
  return rule ? `${rule.atOrAbove} with ${rule.minPitchTypes}+ pitch types, ${rule.below} below` : null;
}

/** All role-relevant stat names (batting or pitching 12). */
export const ROLE_STATS: Record<PlayerRole, string[]> = {
  batter: [
    "discipline", "contact", "muscle", "intimidation", "lift",
    "aiming", "vision", "determination", "insight", "performance", "speed",
    "cunning", "selflessness", "wisdom",
  ],
  pitcher: [
    "velocity", "control", "rotation", "stuff", "deception",
    "presence", "guts", "persuasion", "stamina",
    "accuracy", "intuition", "defiance",
  ],
};

// ---------------------------------------------------------------------------
// Batting Percentile Tables (Top X% format: pct=5 = elite, pct=95 = bottom)
// Higher value = better for all except K_PCT
// ---------------------------------------------------------------------------

export const BATTING_PERCENTILES: Record<string, PercentileEntry[]> = {
  AVG: [
    { pct: 5, value: .347 }, { pct: 10, value: .328 }, { pct: 15, value: .316 },
    { pct: 20, value: .306 }, { pct: 25, value: .298 }, { pct: 30, value: .290 },
    { pct: 35, value: .283 }, { pct: 40, value: .277 }, { pct: 45, value: .270 },
    { pct: 50, value: .264 }, { pct: 55, value: .258 }, { pct: 60, value: .252 },
    { pct: 65, value: .246 }, { pct: 70, value: .240 }, { pct: 75, value: .233 },
    { pct: 80, value: .226 }, { pct: 85, value: .217 }, { pct: 90, value: .207 },
    { pct: 95, value: .191 },
  ],
  OBP: [
    { pct: 5, value: .407 }, { pct: 10, value: .391 }, { pct: 15, value: .380 },
    { pct: 20, value: .371 }, { pct: 25, value: .364 }, { pct: 30, value: .358 },
    { pct: 35, value: .352 }, { pct: 40, value: .346 }, { pct: 45, value: .340 },
    { pct: 50, value: .335 }, { pct: 55, value: .329 }, { pct: 60, value: .324 },
    { pct: 65, value: .318 }, { pct: 70, value: .312 }, { pct: 75, value: .305 },
    { pct: 80, value: .299 }, { pct: 85, value: .290 }, { pct: 90, value: .279 },
    { pct: 95, value: .264 },
  ],
  SLG: [
    { pct: 5, value: .622 }, { pct: 10, value: .578 }, { pct: 15, value: .546 },
    { pct: 20, value: .523 }, { pct: 25, value: .504 }, { pct: 30, value: .489 },
    { pct: 35, value: .474 }, { pct: 40, value: .460 }, { pct: 45, value: .447 },
    { pct: 50, value: .434 }, { pct: 55, value: .421 }, { pct: 60, value: .410 },
    { pct: 65, value: .397 }, { pct: 70, value: .385 }, { pct: 75, value: .372 },
    { pct: 80, value: .357 }, { pct: 85, value: .339 }, { pct: 90, value: .318 },
    { pct: 95, value: .289 },
  ],
  OPS: [
    { pct: 5, value: 1.008 }, { pct: 10, value: .956 }, { pct: 15, value: .916 },
    { pct: 20, value: .888 }, { pct: 25, value: .864 }, { pct: 30, value: .842 },
    { pct: 35, value: .823 }, { pct: 40, value: .803 }, { pct: 45, value: .788 },
    { pct: 50, value: .771 }, { pct: 55, value: .753 }, { pct: 60, value: .735 },
    { pct: 65, value: .718 }, { pct: 70, value: .702 }, { pct: 75, value: .684 },
    { pct: 80, value: .662 }, { pct: 85, value: .639 }, { pct: 90, value: .611 },
    { pct: 95, value: .567 },
  ],
  // K%: lower value = better (top 5% K% is 13.8%)
  K_PCT: [
    { pct: 5, value: 13.8 }, { pct: 10, value: 15.4 }, { pct: 15, value: 16.4 },
    { pct: 20, value: 17.3 }, { pct: 25, value: 18.1 }, { pct: 30, value: 18.8 },
    { pct: 35, value: 19.4 }, { pct: 40, value: 20.0 }, { pct: 45, value: 20.6 },
    { pct: 50, value: 21.1 }, { pct: 55, value: 21.7 }, { pct: 60, value: 22.3 },
    { pct: 65, value: 22.9 }, { pct: 70, value: 23.5 }, { pct: 75, value: 24.2 },
    { pct: 80, value: 25.0 }, { pct: 85, value: 25.9 }, { pct: 90, value: 27.0 },
    { pct: 95, value: 28.9 },
  ],
  BB_PCT: [
    { pct: 5, value: 15.8 }, { pct: 10, value: 14.5 }, { pct: 15, value: 13.6 },
    { pct: 20, value: 13.0 }, { pct: 25, value: 12.4 }, { pct: 30, value: 11.9 },
    { pct: 35, value: 11.5 }, { pct: 40, value: 11.1 }, { pct: 45, value: 10.8 },
    { pct: 50, value: 10.4 }, { pct: 55, value: 10.1 }, { pct: 60, value: 9.7 },
    { pct: 65, value: 9.3 }, { pct: 70, value: 8.9 }, { pct: 75, value: 8.4 },
    { pct: 80, value: 8.0 }, { pct: 85, value: 7.4 }, { pct: 90, value: 6.8 },
    { pct: 95, value: 5.9 },
  ],
  // SB%: higher = better. Estimated from S11 steal attempts (players with >= 5 attempts).
  SB_PCT: [
    { pct: 5, value: 0.95 }, { pct: 10, value: 0.90 }, { pct: 15, value: 0.86 },
    { pct: 20, value: 0.83 }, { pct: 25, value: 0.80 }, { pct: 30, value: 0.78 },
    { pct: 35, value: 0.75 }, { pct: 40, value: 0.73 }, { pct: 45, value: 0.71 },
    { pct: 50, value: 0.69 }, { pct: 55, value: 0.67 }, { pct: 60, value: 0.64 },
    { pct: 65, value: 0.61 }, { pct: 70, value: 0.58 }, { pct: 75, value: 0.55 },
    { pct: 80, value: 0.50 }, { pct: 85, value: 0.44 }, { pct: 90, value: 0.38 },
    { pct: 95, value: 0.28 },
  ],
};

// ---------------------------------------------------------------------------
// Pitching Percentile Tables
// Lower value = better for ERA, BB9, HR9, WHIP
// Higher value = better for K9
// ---------------------------------------------------------------------------

export const PITCHING_PERCENTILES: Record<string, PercentileEntry[]> = {
  ERA: [
    { pct: 5, value: 2.34 }, { pct: 10, value: 2.78 }, { pct: 15, value: 3.11 },
    { pct: 20, value: 3.35 }, { pct: 25, value: 3.61 }, { pct: 30, value: 3.82 },
    { pct: 35, value: 4.02 }, { pct: 40, value: 4.25 }, { pct: 45, value: 4.44 },
    { pct: 50, value: 4.66 }, { pct: 55, value: 4.87 }, { pct: 60, value: 5.06 },
    { pct: 65, value: 5.31 }, { pct: 70, value: 5.59 }, { pct: 75, value: 5.87 },
    { pct: 80, value: 6.27 }, { pct: 85, value: 6.70 }, { pct: 90, value: 7.36 },
    { pct: 95, value: 8.59 },
  ],
  BB9: [
    { pct: 5, value: 1.80 }, { pct: 10, value: 2.21 }, { pct: 15, value: 2.45 },
    { pct: 20, value: 2.66 }, { pct: 25, value: 2.83 }, { pct: 30, value: 3.00 },
    { pct: 35, value: 3.16 }, { pct: 40, value: 3.32 }, { pct: 45, value: 3.47 },
    { pct: 50, value: 3.63 }, { pct: 55, value: 3.78 }, { pct: 60, value: 3.94 },
    { pct: 65, value: 4.11 }, { pct: 70, value: 4.30 }, { pct: 75, value: 4.50 },
    { pct: 80, value: 4.74 }, { pct: 85, value: 5.01 }, { pct: 90, value: 5.36 },
    { pct: 95, value: 6.00 },
  ],
  HR9: [
    { pct: 5, value: 0.32 }, { pct: 10, value: 0.49 }, { pct: 15, value: 0.61 },
    { pct: 20, value: 0.72 }, { pct: 25, value: 0.80 }, { pct: 30, value: 0.88 },
    { pct: 35, value: 0.96 }, { pct: 40, value: 1.03 }, { pct: 45, value: 1.10 },
    { pct: 50, value: 1.17 }, { pct: 55, value: 1.25 }, { pct: 60, value: 1.33 },
    { pct: 65, value: 1.41 }, { pct: 70, value: 1.50 }, { pct: 75, value: 1.60 },
    { pct: 80, value: 1.72 }, { pct: 85, value: 1.87 }, { pct: 90, value: 2.08 },
    { pct: 95, value: 2.41 },
  ],
  // K/9: higher = better
  K9: [
    { pct: 5, value: 11.49 }, { pct: 10, value: 10.69 }, { pct: 15, value: 10.15 },
    { pct: 20, value: 9.82 }, { pct: 25, value: 9.49 }, { pct: 30, value: 9.25 },
    { pct: 35, value: 9.00 }, { pct: 40, value: 8.75 }, { pct: 45, value: 8.53 },
    { pct: 50, value: 8.31 }, { pct: 55, value: 8.10 }, { pct: 60, value: 7.88 },
    { pct: 65, value: 7.63 }, { pct: 70, value: 7.43 }, { pct: 75, value: 7.20 },
    { pct: 80, value: 6.92 }, { pct: 85, value: 6.62 }, { pct: 90, value: 6.23 },
    { pct: 95, value: 5.63 },
  ],
  // WHIP: lower = better. Estimated from benchmarks (no full percentile table in source).
  WHIP: [
    { pct: 5, value: 0.90 }, { pct: 10, value: 1.00 }, { pct: 15, value: 1.05 },
    { pct: 20, value: 1.10 }, { pct: 25, value: 1.15 }, { pct: 30, value: 1.20 },
    { pct: 35, value: 1.25 }, { pct: 40, value: 1.28 }, { pct: 45, value: 1.32 },
    { pct: 50, value: 1.35 }, { pct: 55, value: 1.38 }, { pct: 60, value: 1.42 },
    { pct: 65, value: 1.46 }, { pct: 70, value: 1.50 }, { pct: 75, value: 1.55 },
    { pct: 80, value: 1.62 }, { pct: 85, value: 1.70 }, { pct: 90, value: 1.82 },
    { pct: 95, value: 2.00 },
  ],
};

/** Batting stats score weights (must sum to 1.0). */
export const BATTING_STAT_WEIGHTS: Record<string, number> = {
  OBP: 0.30,
  SLG: 0.30,
  K_PCT: 0.13,
  BB_PCT: 0.13,
  SB_PCT: 0.14,
};

/** Pitching stats score weights (must sum to 1.0). */
export const PITCHING_STAT_WEIGHTS: Record<string, number> = {
  K9: 0.25,
  WHIP: 0.25,
  ERA: 0.20,
  BB9: 0.15,
  HR9: 0.15,
};

// ---------------------------------------------------------------------------
// Composite weights — single source of truth for the four-pillar weighting.
// Used by the engine (evaluator.computeComposite) AND the display breakdown
// (player-detail.WeightedBreakdown) so they can never drift apart.
// Each scenario's weights must sum to 1.0.
// ---------------------------------------------------------------------------

export interface CompositeWeights {
  attr: number;
  stats: number;
  fit: number;
  growth: number;
}

export const COMPOSITE_WEIGHTS: Record<
  PlayerRole,
  { all: CompositeWeights; statsOnly: CompositeWeights; fitOnly: CompositeWeights; neither: CompositeWeights }
> = {
  batter: {
    all: { attr: 0.20, stats: 0.40, fit: 0.20, growth: 0.20 },
    statsOnly: { attr: 0.25, stats: 0.50, fit: 0, growth: 0.25 }, // DH, no fit
    fitOnly: { attr: 0.40, stats: 0, fit: 0.30, growth: 0.30 }, // no game stats
    neither: { attr: 0.50, stats: 0, fit: 0, growth: 0.50 },
  },
  pitcher: {
    all: { attr: 0.25, stats: 0.25, fit: 0.25, growth: 0.25 },
    statsOnly: { attr: 0.40, stats: 0.40, fit: 0, growth: 0.20 },
    fitOnly: { attr: 0.40, stats: 0, fit: 0.30, growth: 0.30 },
    neither: { attr: 0.50, stats: 0, fit: 0, growth: 0.50 },
  },
};

/**
 * Hard cap on the growth ("levels remaining") pillar. The Mulch-o-Meter should
 * never lean more than this on unrealized potential, regardless of which other
 * pillars are present. Any weight above the cap is redistributed proportionally
 * across the other present pillars so the set still sums to 1.0.
 */
export const MAX_GROWTH_WEIGHT = 0.25;

function capGrowthWeight(w: CompositeWeights): CompositeWeights {
  if (w.growth <= MAX_GROWTH_WEIGHT) return w;
  const excess = w.growth - MAX_GROWTH_WEIGHT;
  const otherTotal = w.attr + w.stats + w.fit;
  if (otherTotal <= 0) return w; // nothing to redistribute onto (attr is always > 0 in practice)
  return {
    attr: w.attr + excess * (w.attr / otherTotal),
    stats: w.stats + excess * (w.stats / otherTotal),
    fit: w.fit + excess * (w.fit / otherTotal),
    growth: MAX_GROWTH_WEIGHT,
  };
}

/** Pick the composite weight set for a role given which pillars are present. */
export function getCompositeWeights(
  role: PlayerRole,
  hasStats: boolean,
  hasFit: boolean,
): CompositeWeights {
  const r = COMPOSITE_WEIGHTS[role];
  const base =
    hasStats && hasFit ? r.all :
    hasStats ? r.statsOnly :
    hasFit ? r.fitOnly :
    r.neither;
  return capGrowthWeight(base);
}

/**
 * Per-stat position-defense target — the value a fielder's defense stat is
 * measured against for the Position Fit score.
 *
 * Single source of truth shared by computePositionFitScore (the actual Fit score)
 * AND explainFit (the reasoning display), so the two can't drift. They used to:
 * the reasoning derived a target from the stat weight (weight/0.12*120), which
 * disagreed with the score's fixed 140/80/200. Catcher measures every stat
 * against 200; elsewhere primary stats target 140, others 80.
 */
export function positionFitTarget(
  basePos: string,
  stat: string,
  primaryStats: Set<string>,
): number {
  if (basePos === "C") return 200;
  return primaryStats.has(stat) ? 140 : 80;
}

// ---------------------------------------------------------------------------
// Archetype loaders (client-side, cached)
// ---------------------------------------------------------------------------

type ArchetypeMap = Record<string, Archetype>;

export const loadBatterArchetypes = createJsonCache<ArchetypeMap>(
  "/data/archetypes/batter_archetypes.json",
  (d): d is ArchetypeMap => isNonArrayObject(d),
);

export const loadPitcherArchetypes = createJsonCache<ArchetypeMap>(
  "/data/archetypes/pitcher_archetypes.json",
  (d): d is ArchetypeMap => isNonArrayObject(d),
);

interface PositionDefenseEntry {
  name?: string;
  emoji?: string;
  description?: string;
  stat_weights: Record<string, number>;
  primary_stats: string[];
  secondary_stats: string[];
  /** Optional roster-placement ordering; does not change the player's fit score. */
  assignment_priority?: { stat: string; rank: number };
}
export type PositionDefenseMap = Record<string, PositionDefenseEntry>;

export const loadPositionDefense = createJsonCache<PositionDefenseMap>(
  "/data/archetypes/position_defense_weights.json",
  (d): d is PositionDefenseMap => isNonArrayObject(d),
);

/** Dynamic effect data: deliberately not handled by the cache-forever static loader. */
export async function loadBoons(): Promise<BoonsMerged> {
  const response = await fetch(`${BASE_PATH}/api/modifiers`, {
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Failed to load modifiers: ${response.status}`);
  const data = await response.json() as unknown;
  if (!isNonArrayObject(data) || !Array.isArray(data.lesser_boons)) {
    throw new Error("Invalid response from /api/modifiers");
  }
  return data as unknown as BoonsMerged;
}

export type ModifierSourceStatus = "canonical" | "unavailable";

/** Build a name → effect lookup from a validated merged response. */
export function buildBoonLookup(data: BoonsMerged): Map<string, BoonEntry> {
  const map = new Map<string, BoonEntry>();
  for (const b of data.lesser_boons) map.set(b.name, b);
  if (data.greater_boons) {
    for (const b of data.greater_boons) map.set(b.name, b);
  }
  for (const modifier of data.modifier_effects ?? []) {
    const bonuses: Record<string, number> = {};
    const penalties: Record<string, number> = {};
    const flatBonuses: Record<string, number> = {};
    const flatPenalties: Record<string, number> = {};
    for (const [stat, amount] of Object.entries(modifier.multipliers)) {
      if (amount > 0) bonuses[stat] = amount;
      if (amount < 0) penalties[stat] = Math.abs(amount);
    }
    for (const [stat, amount] of Object.entries(modifier.flats)) {
      if (amount > 0) flatBonuses[stat] = amount;
      if (amount < 0) flatPenalties[stat] = Math.abs(amount);
    }
    map.set(modifier.name, {
      name: modifier.name,
      type: "modifier",
      emoji: "",
      description: "",
      bonuses,
      penalties,
      flatBonuses,
      flatPenalties,
    });
  }
  return map;
}

/** Load both the effect lookup and whether ordinary modifier data is available. */
export async function getModifierLookup(): Promise<{
  lookup: Map<string, BoonEntry>;
  sourceStatus: ModifierSourceStatus;
  boonList: BoonEntry[];
  nextTransition: string | null;
}> {
  const data = await loadBoons();
  return {
    lookup: buildBoonLookup(data),
    sourceStatus: data.modifier_source?.status ?? "unavailable",
    boonList: data.lesser_boons,
    nextTransition: data.modifier_source?.next_transition ?? null,
  };
}

/** Backward-compatible lookup for consumers that only need effect values. */
export async function getBoonLookup(): Promise<Map<string, BoonEntry>> {
  return (await getModifierLookup()).lookup;
}

// ---------------------------------------------------------------------------
// Live percentile tables (from mmoldb via /api/percentiles)
// ---------------------------------------------------------------------------

export interface LivePercentileTables {
  batting: Record<string, PercentileEntry[]>;
  pitching: Record<string, PercentileEntry[]>;
  attributes?: Record<string, PercentileEntry[]>;
}

/**
 * Load live S11 percentile tables from the server.
 * Returns null if no live data is available (falls back to hardcoded S10).
 */
export async function loadLivePercentiles(): Promise<LivePercentileTables | null> {
  try {
    const res = await fetch(`${BASE_PATH}/api/percentiles`, {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.source !== "live") return null;
    if (!data.batting || !data.pitching) return null;
    // Attribute tables are built from the tier rules. A tab opened before a deploy
    // carries the old rules, so tables stamped with other tiers are dropped and the
    // attribute score falls back to /0.85.
    const attributes = data.tiersVersion === STAT_TIERS_VERSION ? data.attributes : undefined;
    return { batting: data.batting, pitching: data.pitching, attributes };
  } catch (err) {
    console.warn(
      "[percentiles] Live percentile fetch failed, using fallback tables:",
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}
