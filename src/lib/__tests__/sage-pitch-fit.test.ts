import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { computePitchFitPct } from "../optimizer";
import type { Archetype, PitchTypesMap } from "../types";

// Arsenal Sage's pitch fit counts arsenal size (owner, 2026-12-02: "more is better"),
// out of a 6-pitch maximum; every other archetype keeps the share-of-recommended rule.
const archetypes = JSON.parse(
  readFileSync(join(process.cwd(), "public/data/archetypes/pitcher_archetypes.json"), "utf-8"),
) as Record<string, Archetype>;
const pitchTypes = JSON.parse(
  readFileSync(join(process.cwd(), "public/data/pitch_types.json"), "utf-8"),
) as PitchTypesMap;
const sage = archetypes.arsenal_sage;

describe("Arsenal Sage pitch fit (count-based)", () => {
  it("scores pitch types known out of 6", () => {
    expect(computePitchFitPct(["st", "kc", "fs"], sage, pitchTypes)).toBe(50);
    expect(computePitchFitPct(["st", "kc", "fs", "cu"], sage, pitchTypes)).toBe(67);
    expect(computePitchFitPct(["ff", "si", "ch", "sl", "fc"], sage, pitchTypes)).toBe(83);
    expect(computePitchFitPct(["st", "kc", "fs", "cu", "fc", "sl"], sage, pitchTypes)).toBe(100);
  });

  it("does not care which pitches, and counts duplicates once", () => {
    expect(computePitchFitPct(["ff", "si", "ch", "sl"], sage, pitchTypes))
      .toBe(computePitchFitPct(["st", "kc", "fs", "cu"], sage, pitchTypes));
    expect(computePitchFitPct(["st", "st", "kc", "fs", "cu"], sage, pitchTypes)).toBe(67);
  });

  it("leaves other archetypes on the share-of-recommended rule", () => {
    const bbs = archetypes.breaking_ball_specialist;
    const all = bbs.recommended_pitches ?? [];
    expect(computePitchFitPct(all, bbs, pitchTypes)).toBe(100);
    expect(computePitchFitPct(["ff", "si"], bbs, pitchTypes)).toBe(0);
  });
});
