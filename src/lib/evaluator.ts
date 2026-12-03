/**
 * Roster evaluator scoring engine.
 * Pure computation — no AI, no LLM calls. Just math against reference data.
 */

import type { PlayerData, Archetype } from "./types";
import type {
  EvaluatedPlayer,
  EvalFlag,
  GameStats,
  PlayerRole,
  PercentileEntry,
  Recommendation,
} from "./evaluator-types";
import {
  STAT_TIERS,
  ROLE_STATS,
  getStatTiers,
  pitchTypeCount,
  BATTING_PERCENTILES,
  PITCHING_PERCENTILES,
  BATTING_STAT_WEIGHTS,
  PITCHING_STAT_WEIGHTS,
  getCompositeWeights,
  positionFitTarget,
  type PositionDefenseMap,
} from "./evaluator-data";
import { calculatePrimaryPointsAtLevel, TOTAL_PRIMARY_POINTS, S11 } from "./mechanics";
import { computeArchetypeFitPct } from "./optimizer";
import { isArchetypeAvailable } from "./intuition-support";
import { generateStructuredReasoning } from "./evaluator-reasoning";
import { RECOMMENDATION_THRESHOLDS } from "./evaluator-types";
import { PITCHER_POSITIONS, FIELDING_POSITIONS } from "./constants";

// ---------------------------------------------------------------------------
// Role detection
// ---------------------------------------------------------------------------

export function getPlayerRole(position: string | null): PlayerRole {
  if (!position) return "batter";
  const base = position.replace(/\d+$/, "");
  return PITCHER_POSITIONS.has(base) ? "pitcher" : "batter";
}

// ---------------------------------------------------------------------------
// Percentile interpolation
// ---------------------------------------------------------------------------

/**
 * Convert a raw stat value to a 0-100 score using a percentile table.
 * Tables use "Top X%" format: pct=5 means top 5% (elite).
 * Score = 100 - interpolated percentile rank.
 * So top 5% → score 95, top 95% → score 5.
 */
export function percentileToScore(value: number, table: PercentileEntry[]): number {
  // Empty table (e.g. a sparse live percentile table such as early-season SB%)
  // has no data to score against — return a neutral score instead of crashing
  // on table[0]. The stats-score caller also skips empty tables (see below).
  if (table.length === 0) return 50;
  // Tables are sorted pct ascending (5, 10, 15, ..., 95)
  // For "higher is better" stats: value at pct=5 is highest, pct=95 is lowest
  // For "lower is better" stats: value at pct=5 is lowest, pct=95 is highest
  // Either way, table[0] = best, table[last] = worst

  // Better than best in table
  if (
    (table[0].value >= table[table.length - 1].value && value >= table[0].value) ||
    (table[0].value <= table[table.length - 1].value && value <= table[0].value)
  ) {
    return 97; // cap at near-perfect
  }
  // Worse than worst in table
  if (
    (table[0].value >= table[table.length - 1].value && value <= table[table.length - 1].value) ||
    (table[0].value <= table[table.length - 1].value && value >= table[table.length - 1].value)
  ) {
    return 3; // floor
  }

  // Determine if higher value = lower pct (better) or higher pct (worse)
  const higherIsBetter = table[0].value > table[table.length - 1].value;

  for (let i = 0; i < table.length - 1; i++) {
    const a = table[i];
    const b = table[i + 1];

    const inRange = higherIsBetter
      ? value <= a.value && value >= b.value
      : value >= a.value && value <= b.value;

    if (inRange) {
      const range = Math.abs(b.value - a.value);
      if (range === 0) return 100 - a.pct;
      const t = Math.abs(value - a.value) / range;
      const pctRank = a.pct + t * (b.pct - a.pct);
      return 100 - pctRank;
    }
  }

  return 50; // fallback
}

// ---------------------------------------------------------------------------
// Stats Score (0-100)
// ---------------------------------------------------------------------------

export function computeStatsScore(
  role: PlayerRole,
  gameStats: GameStats | null,
  overrideTables?: { batting: Record<string, PercentileEntry[]>; pitching: Record<string, PercentileEntry[]> },
): number | null {
  if (!gameStats) return null;

  const weights = role === "batter" ? BATTING_STAT_WEIGHTS : PITCHING_STAT_WEIGHTS;
  const tables = overrideTables
    ? (role === "batter" ? overrideTables.batting : overrideTables.pitching)
    : (role === "batter" ? BATTING_PERCENTILES : PITCHING_PERCENTILES);

  let totalWeight = 0;
  let weightedSum = 0;

  for (const [statKey, weight] of Object.entries(weights)) {
    const value = gameStats[statKey as keyof GameStats] as number | undefined;
    if (value == null) continue;

    const table = tables[statKey];
    if (!table || table.length === 0) continue;

    const score = percentileToScore(value, table);
    weightedSum += score * weight;
    totalWeight += weight;
  }

  if (totalWeight === 0) return null;
  return Math.round(weightedSum / totalWeight);
}

// ---------------------------------------------------------------------------
// Attribute Quality Score (0-100)
// ---------------------------------------------------------------------------

/** Compute raw attribute quality ratio: T1=1.0, T2=0.5, T3=0 (tiers for this pitch count) */
export function computeAttributeRatio(
  stats: Record<string, number>,
  role: PlayerRole,
  pitchCount = 0,
): number {
  const tiers = getStatTiers(role, pitchCount);
  const t1Stats = new Set(tiers.T1);
  const t2Stats = new Set(tiers.T2);
  const allRoleStats = ROLE_STATS[role];

  let weightedSum = 0;
  let totalPoints = 0;

  for (const stat of allRoleStats) {
    const val = stats[stat] ?? 0;
    totalPoints += val;
    if (t1Stats.has(stat)) {
      weightedSum += val * 1.0;
    } else if (t2Stats.has(stat)) {
      weightedSum += val * 0.5;
    }
  }

  return totalPoints > 0 ? weightedSum / totalPoints : 0;
}

export function computeAttributeScore(
  player: PlayerData,
  role: PlayerRole,
  attrPercentiles?: Record<string, PercentileEntry[]>,
): number {
  const ratio = computeAttributeRatio(player.stats, role, pitchTypeCount(player.pitches));
  if (ratio === 0) return 0;

  // Use live percentile table if available
  const tableKey = role === "pitcher" ? "PITCHER_ATTR" : "BATTER_ATTR";
  const table = attrPercentiles?.[tableKey];
  if (table && table.length >= 10) {
    return Math.round(percentileToScore(ratio, table));
  }

  // Fallback: scale 0.85 → 100
  return Math.min(100, Math.round((ratio / 0.85) * 100));
}

// ---------------------------------------------------------------------------
// Growth Score (0-100) — pure remaining budget
// ---------------------------------------------------------------------------

export function computeGrowthScore(
  player: PlayerData,
): number {
  const level = player.level ?? 1;

  // Players at or above max level have no growth
  if (level >= S11.maxLevel) return 0;

  // Remaining primary stat points
  const pointsAtLevel = calculatePrimaryPointsAtLevel(level);
  const pointsRemaining = Math.max(0, TOTAL_PRIMARY_POINTS - pointsAtLevel);
  const pointGrowth = TOTAL_PRIMARY_POINTS > 0
    ? (pointsRemaining / TOTAL_PRIMARY_POINTS) * 75
    : 0;

  // Remaining boon slots
  const boonLevels = [10, 20, 30];
  const boonsRemaining = boonLevels.filter((l) => l > level).length;
  const boonGrowth = boonsRemaining * (25 / 3); // 3 boons total, 25 points max

  return Math.round(Math.min(100, pointGrowth + boonGrowth));
}

// ---------------------------------------------------------------------------
// Position Fit Score (0-100)
// ---------------------------------------------------------------------------

export function computePositionFitScore(
  player: PlayerData,
  role: PlayerRole,
  positionDefense: PositionDefenseMap,
): number | null {
  const pos = player.position;
  if (!pos) return null;

  // DH and pitchers have no defense requirements — exclude from scoring
  const basePos = pos.replace(/\d+$/, "");
  if (basePos === "DH" || basePos === "Bench" || role === "pitcher") return null;

  const entry = positionDefense[basePos] ?? positionDefense[pos];
  if (!entry || !entry.stat_weights || Object.keys(entry.stat_weights).length === 0) return 100;

  const weights = entry.stat_weights;
  const primaryStats = new Set(entry.primary_stats ?? []);
  const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0);
  if (totalWeight === 0) return 100;

  // Fixed targets: primary 140, secondary 80. Catcher special case: 200.
  // Shared with explainFit's reasoning display via positionFitTarget.
  let weightedScore = 0;

  for (const [stat, weight] of Object.entries(weights)) {
    const value = player.stats[stat.toLowerCase()] ?? 0;
    const target = positionFitTarget(basePos, stat, primaryStats);
    const statScore = Math.min(1, value / target);
    weightedScore += statScore * weight;
  }

  return Math.round((weightedScore / totalWeight) * 100);
}

// ---------------------------------------------------------------------------
// Best Position Fit (for bench batters)
// ---------------------------------------------------------------------------

export function findBestFitPosition(
  player: PlayerData,
  positionDefense: PositionDefenseMap,
): string {
  let bestPos = player.position ?? "DH";
  let bestScore = -1;

  for (const pos of FIELDING_POSITIONS) {
    const modified = { ...player, position: pos };
    const score = computePositionFitScore(modified, "batter", positionDefense);
    if (score != null && score > bestScore) {
      bestScore = score;
      bestPos = pos;
    }
  }

  return bestPos;
}

// ---------------------------------------------------------------------------
// Archetype Detection
// ---------------------------------------------------------------------------

export function detectArchetype(
  player: PlayerData,
  role: PlayerRole,
  archetypes: Record<string, Archetype>,
): { key: string; name: string; emoji: string; fitPct: number } {
  let bestKey = "";
  let bestFitPct = -1;
  let bestArch: Archetype | null = null;

  const level = player.level ?? 1;
  const pitchCount = pitchTypeCount(player.pitches);

  for (const [key, arch] of Object.entries(archetypes)) {
    // Intuition builds only match pitchers at or above the pitch-type cutoff
    if (!isArchetypeAvailable(arch, pitchCount)) continue;
    const fitPct = computeArchetypeFitPct(player.stats, arch, level);

    if (fitPct > bestFitPct) {
      bestFitPct = fitPct;
      bestKey = key;
      bestArch = arch;
    }
  }

  return {
    key: bestKey,
    name: bestArch?.name ?? "Unknown",
    emoji: bestArch?.emoji ?? "",
    fitPct: bestFitPct,
  };
}

// ---------------------------------------------------------------------------
// Override Flags
// ---------------------------------------------------------------------------

function detectFlags(
  player: PlayerData,
  role: PlayerRole,
  statsScore: number | null,
  archetype: { key: string; name: string },
  archetypes: Record<string, Archetype>,
  boonLookup: Map<string, { bonuses: Record<string, number>; penalties: Record<string, number> }>,
  positionDefense: PositionDefenseMap,
): EvalFlag[] {
  const flags: EvalFlag[] = [];
  const level = player.level ?? 1;
  const t1Stats = STAT_TIERS[role].T1;

  // MAXED_BOTTOM_QUARTILE: Level 30 + game stats in bottom 25%
  if (level >= 30 && statsScore != null && statsScore < 25) {
    flags.push("MAXED_BOTTOM_QUARTILE");
  }

  // T1_VOID_LATE: Level 20+ with any T1 stat at 0
  if (level >= 20) {
    for (const stat of t1Stats) {
      if ((player.stats[stat] ?? 0) === 0) {
        flags.push("T1_VOID_LATE");
        break;
      }
    }
  }

  // CUNNING_OBP_TRAP: high Cunning, low Discipline + Contact (batters only)
  if (role === "batter") {
    const cunning = player.stats.cunning ?? 0;
    const discipline = player.stats.discipline ?? 0;
    const contact = player.stats.contact ?? 0;
    if (cunning > 200 && discipline < 100 && contact < 100) {
      flags.push("CUNNING_OBP_TRAP");
    }
  }

  // DEFENSE_LOCKED: position-critical defense stat at 0, level > 15
  if (level > 15 && role === "batter") {
    const pos = player.position?.replace(/\d+$/, "");
    if (pos && pos !== "DH" && pos !== "Bench") {
      const defEntry = positionDefense[pos];
      if (defEntry?.stat_weights) {
        for (const stat of Object.keys(defEntry.stat_weights)) {
          if ((player.stats[stat.toLowerCase()] ?? 0) === 0) {
            flags.push("DEFENSE_LOCKED");
            break;
          }
        }
      }
    }
  }

  // BOON_CONFLICT: boon penalizes an archetype priority stat
  const arch = archetypes[archetype.key];
  if (arch) {
    const priorityStats = new Set(arch.priority_stats);
    for (const boonName of [...player.lesserBoons, ...player.greaterBoons]) {
      const boon = boonLookup.get(boonName);
      if (!boon) continue;
      for (const stat of Object.keys(boon.penalties)) {
        if (priorityStats.has(stat.toLowerCase())) {
          flags.push("BOON_CONFLICT");
          break;
        }
      }
      if (flags.includes("BOON_CONFLICT")) break;
    }
  }

  return [...new Set(flags)]; // dedupe
}

// ---------------------------------------------------------------------------
// Composite & Recommendation
// ---------------------------------------------------------------------------

export function computeComposite(
  attributeScore: number,
  statsScore: number | null,
  growthScore: number,
  positionFitScore: number | null,
  role: PlayerRole,
): number {
  const hasFit = positionFitScore != null;
  const hasStats = statsScore != null;

  // Weights live in evaluator-data.COMPOSITE_WEIGHTS (single source of truth,
  // shared with the WeightedBreakdown display). Absent pillars carry weight 0.
  const w = getCompositeWeights(role, hasStats, hasFit);
  return Math.round(
    attributeScore * w.attr +
      (statsScore ?? 0) * w.stats +
      (positionFitScore ?? 0) * w.fit +
      growthScore * w.growth,
  );
}

export function getRecommendation(
  composite: number,
): Recommendation {
  for (const { min, verdict } of RECOMMENDATION_THRESHOLDS) {
    if (composite >= min) return verdict;
  }
  return "MULCH";
}

// ---------------------------------------------------------------------------
// Main evaluation function
// ---------------------------------------------------------------------------

export function evaluatePlayer(
  player: PlayerData,
  gameStats: GameStats | null,
  archetypes: Record<string, Archetype>,
  positionDefense: PositionDefenseMap,
  boonLookup: Map<string, { bonuses: Record<string, number>; penalties: Record<string, number> }>,
  percentileTables?: { batting: Record<string, PercentileEntry[]>; pitching: Record<string, PercentileEntry[]>; attributes?: Record<string, PercentileEntry[]> },
): EvaluatedPlayer {
  const role = getPlayerRole(player.position);
  const attributeScore = computeAttributeScore(player, role, percentileTables?.attributes);
  const statsScore = computeStatsScore(role, gameStats, percentileTables);
  const growthScore = computeGrowthScore(player);
  const positionFitScore = computePositionFitScore(player, role, positionDefense);
  const detectedArchetype = detectArchetype(player, role, archetypes);
  const compositeScore = computeComposite(attributeScore, statsScore, growthScore, positionFitScore, role);
  const flags = detectFlags(
    player, role, statsScore, detectedArchetype, archetypes, boonLookup, positionDefense,
  );
  const recommendation = getRecommendation(compositeScore);
  const reasoning = generateStructuredReasoning(
    player, role, attributeScore, statsScore, growthScore, positionFitScore ?? 0,
    flags, boonLookup, positionDefense,
  );

  return {
    player,
    recommendation,
    compositeScore,
    attributeScore,
    statsScore,
    growthScore,
    positionFitScore,
    detectedArchetype,
    reasoning,
    flags,
  };
}
