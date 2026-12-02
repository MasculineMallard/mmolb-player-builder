/**
 * Intuition as a runtime supporting stat (S17).
 *
 * For a pitcher with at least INTUITION_MIN_PITCH_TYPES pitch types, Intuition is
 * worth about what an archetype's own supporting stats are worth, so it joins every
 * picked archetype as an extra supporting stat. It is tagged in
 * `runtime_secondary_stats` so target sizing ("on top" of the archetype's own
 * supporting targets) and the fit % can tell it apart from the published shape.
 */

import { INTUITION_MIN_PITCH_TYPES } from "./evaluator-data";
import type { PlayerRole } from "./evaluator-types";
import type { Archetype } from "./types";

const INTUITION = "intuition";

/**
 * Returns a NEW archetype with Intuition added as a supporting stat, weighted like the
 * archetype's lowest supporting stat (0.08 for JSON archetypes, 1.0 for custom builds).
 * Returns the input itself (no copy) for batters, pitchers under the cutoff, an empty
 * archetype, or one that already lists Intuition. Never mutates the input: archetype
 * objects are shared through the JSON cache.
 */
export function withIntuitionSupport(
  archetype: Archetype,
  role: PlayerRole,
  pitchCount: number,
): Archetype {
  if (role !== "pitcher" || pitchCount < INTUITION_MIN_PITCH_TYPES) return archetype;
  const priority = archetype.priority_stats ?? [];
  const secondary = archetype.secondary_stats ?? [];
  if (priority.length === 0 && secondary.length === 0) return archetype;
  if (priority.includes(INTUITION) || secondary.includes(INTUITION)) return archetype;

  const weights = archetype.stat_weights ?? {};
  // A listed stat with no weight entry counts as 1.0 in the advisor, so match that here.
  const basis = secondary.length > 0
    ? secondary.map((s) => weights[s] ?? 1.0)
    : Object.values(weights);
  const weight = basis.length > 0 ? Math.min(...basis) : 1.0;

  return {
    ...archetype,
    secondary_stats: [...secondary, INTUITION],
    stat_weights: { ...weights, [INTUITION]: weight },
    runtime_secondary_stats: [INTUITION],
  };
}

/** Intuition builds (Arsenal Sage) are offered only at or above the pitch-type cutoff. */
export function isArchetypeAvailable(archetype: Archetype, pitchCount: number): boolean {
  return !archetype.intuition_build || pitchCount >= INTUITION_MIN_PITCH_TYPES;
}
