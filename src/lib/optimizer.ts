/**
 * Stat optimization engine.
 *
 * Ported from stat_optimizer.py. Uses S11 mechanics for target calculations.
 * Operates on plain objects (no class instances).
 */

import { TOTAL_PRIMARY_POINTS, calculateFitTargets } from "./mechanics";
import { INTUITION_MIN_PITCH_TYPES, pitchTypeCount } from "./evaluator-data";
import type { Archetype, PitchTypesMap } from "./types";

/** Max stat value in the display scale (DB stores 0-10, we display 0-1000). */
const STAT_SCALE_MAX = 1000;

/** The archetype's own supporting stats, without any added at runtime (runtime_secondary_stats). */
function ownSecondaryStats(archetype: Archetype): string[] {
  const runtime = new Set(archetype.runtime_secondary_stats ?? []);
  return (archetype.secondary_stats ?? []).filter((s) => !runtime.has(s));
}

/**
 * Compute per-stat point targets using the S11 50/30 distribution model.
 * Single source of truth for target allocation math.
 * No stat cap in S11; targets are bounded only by TOTAL_PRIMARY_POINTS.
 * The 30% pool is split over the archetype's own supporting stats only; a stat
 * added at runtime gets runtimeSupportPer on top instead of shrinking the others.
 * runtimeSupportPer is the normal 3-supporting-stat share (115), or the own share
 * when the build lists more than 3, so a build with 0-2 supporting stats never
 * gives the runtime stat a 172-345 target.
 */
export function calculateStatTargets(archetype: Archetype): {
  corePer: number;
  supportPer: number;
  runtimeSupportPer: number;
} {
  const nCore = Math.max((archetype.priority_stats ?? []).length, 1);
  const nOwnSupport = ownSecondaryStats(archetype).length;
  const nSupport = Math.max(nOwnSupport, 1);

  const corePer = Math.floor((TOTAL_PRIMARY_POINTS * 0.5) / nCore);
  const supportPer = Math.floor((TOTAL_PRIMARY_POINTS * 0.3) / nSupport);
  const runtimeSupportPer = Math.floor((TOTAL_PRIMARY_POINTS * 0.3) / Math.max(nOwnSupport, 3));

  return { corePer, supportPer, runtimeSupportPer };
}

/**
 * Level-normalized fit % of a player's stats against an archetype.
 * Single source of truth — used by the evaluator (detectArchetype),
 * ArchetypeSelect, and PlayerContent.
 * Stats added at runtime are ignored, so the % matches the published archetype.
 */
export function computeArchetypeFitPct(
  stats: Record<string, number>,
  archetype: Archetype,
  level: number,
): number {
  const prioritySet = new Set(archetype.priority_stats ?? []);
  const runtime = new Set(archetype.runtime_secondary_stats ?? []);
  const nCore = (archetype.priority_stats ?? []).length;
  const nSupport = ownSecondaryStats(archetype).length;
  const { coreTarget, supportTarget } = calculateFitTargets(level, nCore, nSupport);

  let matchScore = 0;
  let maxPossible = 0;
  for (const [stat, weight] of Object.entries(archetype.stat_weights)) {
    if (runtime.has(stat)) continue;
    const value = stats[stat] ?? 0;
    const target = prioritySet.has(stat) ? coreTarget : supportTarget;
    matchScore += Math.min(value, target) * weight;
    maxPossible += target * weight;
  }
  return maxPossible > 0 ? Math.round((matchScore / maxPossible) * 100) : 0;
}

/** Tier weight for pitch fit calculation. Elite pitches matter more. */
function tierWeight(tier: number | undefined): number {
  if (tier === 1) return 1.5;
  if (tier === 3) return 0.75;
  return 1.0; // T2 or unknown
}

/** Most pitch types a pitcher carries in S17 (live probe and mmoldb sweep, 2026-12-02). */
const MAX_PITCH_TYPES = 6;

/**
 * Compute how well a player's current pitches match an archetype's recommendations.
 * Returns 0-100 percentage, or null if the archetype has no recommended pitches.
 */
export function computePitchFitPct(
  playerPitchNames: string[],
  archetype: Archetype,
  pitchTypesData: PitchTypesMap
): number | null {
  const recommended = archetype.recommended_pitches;
  if (!recommended || recommended.length === 0) return null;

  const playerSet = new Set(playerPitchNames);
  // Intuition builds (Arsenal Sage) reward arsenal size, not particular pitches (owner,
  // 2026-12-02): fit = pitch types known out of the most a pitcher can carry (4 = 67%, 6 = 100%).
  if (archetype.intuition_build) {
    const known = pitchTypeCount(playerPitchNames.map((name) => ({ name })));
    return Math.round(Math.min(1, known / MAX_PITCH_TYPES) * 100);
  }
  let matched = 0;
  let total = 0;

  for (const pitch of recommended) {
    const w = tierWeight(pitchTypesData[pitch]?.tier);
    total += w;
    if (playerSet.has(pitch)) matched += w;
  }

  return total > 0 ? Math.round((matched / total) * 100) : null;
}

/**
 * Map every recognized thrown pitch to a chip on its primary non-velocity stat.
 * Velocity is universal and therefore not useful for distinguishing pitch strengths.
 * Pitches that share a stat intentionally share that stat's chip row, so every pitch
 * remains visible.
 */
export function computePitchChips(
  playerPitches: string[],
  pitchTypesData: PitchTypesMap,
): Record<string, string[]> {
  const thrown = playerPitches.filter((p) => pitchTypesData[p]?.priority_stats?.length);
  if (thrown.length === 0) return {};
  const map: Record<string, string[]> = {};
  for (const p of thrown) {
    const data = pitchTypesData[p];
    const stat = data?.priority_stats?.find((candidate) => candidate !== "velocity");
    if (!data || !stat) continue;
    const name = data.name ?? p.toUpperCase();
    (map[stat] ??= []).push(name);
  }
  return map;
}

export interface PitchEffectiveness {
  pitchType: string;
  effectiveness: number;
}

/**
 * Calculate pitch effectiveness based on pitcher stats.
 * Returns 0-100 score.
 */
export function calculatePitchEffectiveness(
  stats: Record<string, number>,
  pitchData: {
    priority_stats?: string[];
    secondary_stats?: string[];
  }
): number {
  const primaryStats = pitchData.priority_stats ?? [];
  const secondaryStatsList = pitchData.secondary_stats ?? [];

  let primaryScore = 0;
  for (const stat of primaryStats) {
    primaryScore += stats[stat] ?? 0;
  }
  if (primaryStats.length) primaryScore /= primaryStats.length;

  let secondaryScore = 0;
  for (const stat of secondaryStatsList) {
    secondaryScore += stats[stat] ?? 0;
  }
  if (secondaryStatsList.length) secondaryScore /= secondaryStatsList.length;

  const raw = primaryScore * 0.7 + secondaryScore * 0.3;
  return Math.min(100, (raw / STAT_SCALE_MAX) * 100);
}

export interface PitchArsenalAdvice {
  keep: string[];
  add: { pitchType: string; name: string; effectiveness: number }[];
  remove: string[];
}

/**
 * Analyze pitch arsenal and recommend changes.
 * At or above the Intuition pitch-type cutoff, removals never take the arsenal
 * below the cutoff: at most `count - cutoff` are suggested, weakest first.
 */
export function optimizePitchArsenal(
  stats: Record<string, number>,
  currentPitches: string[],
  archetype: Archetype,
  pitchTypesData: PitchTypesMap
): PitchArsenalAdvice {
  const recommended = archetype.recommended_pitches ?? [];

  const effectiveness: Record<string, number> = {};
  for (const [key, data] of Object.entries(pitchTypesData)) {
    effectiveness[key] = calculatePitchEffectiveness(stats, data);
  }

  const keep: string[] = [];
  const remove: string[] = [];
  const add: PitchArsenalAdvice["add"] = [];

  for (const pitch of currentPitches) {
    if (recommended.includes(pitch)) {
      keep.push(pitch);
    } else if ((effectiveness[pitch] ?? 0) < 50) {
      remove.push(pitch);
    } else {
      keep.push(pitch);
    }
  }

  for (const pitch of recommended) {
    if (!currentPitches.includes(pitch) && pitchTypesData[pitch]) {
      add.push({
        pitchType: pitch,
        name: pitchTypesData[pitch].name,
        effectiveness: effectiveness[pitch] ?? 0,
      });
    }
  }

  add.sort((a, b) => b.effectiveness - a.effectiveness);

  const pitchCount = pitchTypeCount(currentPitches.map((name) => ({ name })));
  if (pitchCount >= INTUITION_MIN_PITCH_TYPES) {
    const capped = [...remove]
      .sort((a, b) => (effectiveness[a] ?? 0) - (effectiveness[b] ?? 0))
      .slice(0, pitchCount - INTUITION_MIN_PITCH_TYPES);
    const removeSet = new Set(capped);
    return { keep: currentPitches.filter((p) => !removeSet.has(p)), add: add.slice(0, 3), remove: capped };
  }

  return { keep, add: add.slice(0, 3), remove };
}
