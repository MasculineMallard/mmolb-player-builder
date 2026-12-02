import { describe, it, expect } from "vitest";
import {
  STAT_TIERS,
  STAT_TIERS_VERSION,
  INTUITION_MIN_PITCH_TYPES,
  getStatTiers,
  pitchTypeCount,
} from "../evaluator-data";
import { computeAttributeRatio, computeAttributeScore } from "../evaluator";
import { generateStructuredReasoning } from "../evaluator-reasoning";
import type { PlayerData, PitchData } from "../types";

// S17 owner rule (2026-12-02): Intuition is T2 for pitchers with 4+ pitch types,
// T3 below 4. Batters have no Intuition; nothing changes for them.

const sorted = (xs: string[]) => [...xs].sort();
const pitches = (n: number): PitchData[] =>
  ["ff", "sl", "ch", "cu", "si", "fc", "kc", "fs", "st"].slice(0, n).map((name) => ({ name, frequency: 0.25 }));

// Same stats as the parity fixture's pitcher_3pitch / pitcher_4pitch pair.
// T1 sum 830, T2 sum 500, intuition 300, defiance 70, total 1700.
const PITCHER_STATS: Record<string, number> = {
  velocity: 200, control: 180, rotation: 160, stuff: 150, presence: 140,
  accuracy: 120, deception: 100, persuasion: 90, guts: 80, stamina: 110,
  intuition: 300, defiance: 70,
};

function pitcher(pitchList: PitchData[] | undefined): PlayerData {
  return {
    stats: PITCHER_STATS, level: 22, position: "SP", lesserBoons: [], greaterBoons: [],
    ...(pitchList ? { pitches: pitchList } : {}),
  } as unknown as PlayerData;
}

describe("stat-tiers.json conditional rule", () => {
  it("exposes the version stamp and the shared 4-pitch cutoff", () => {
    expect(STAT_TIERS_VERSION).toBe("s17-intuition-4pitch-1");
    expect(INTUITION_MIN_PITCH_TYPES).toBe(4);
  });

  it("keeps Intuition in the pitcher base T3 list", () => {
    expect(STAT_TIERS.pitcher.T3).toContain("intuition");
    expect(STAT_TIERS.pitcher.T2).not.toContain("intuition");
  });
});

describe("getStatTiers", () => {
  it.each([0, 3])("pitcher at %i pitch types: Intuition stays T3", (n) => {
    const t = getStatTiers("pitcher", n);
    expect(t.T3).toContain("intuition");
    expect(t.T2).not.toContain("intuition");
    expect(t.T1).not.toContain("intuition");
    expect(sorted(t.T1)).toEqual(sorted(STAT_TIERS.pitcher.T1));
    expect(sorted(t.T2)).toEqual(sorted(STAT_TIERS.pitcher.T2));
    expect(sorted(t.T3)).toEqual(sorted(STAT_TIERS.pitcher.T3));
  });

  it.each([4, 6])("pitcher at %i pitch types: Intuition moves to T2, nothing else moves", (n) => {
    const t = getStatTiers("pitcher", n);
    expect(t.T2).toContain("intuition");
    expect(t.T3).not.toContain("intuition");
    expect(t.T1).not.toContain("intuition");
    expect(sorted(t.T1)).toEqual(sorted(STAT_TIERS.pitcher.T1));
    expect(sorted(t.T2)).toEqual(sorted([...STAT_TIERS.pitcher.T2, "intuition"]));
    expect(t.T3).toEqual(["defiance"]);
  });

  it("keeps Defiance in T3 at every pitch count", () => {
    for (const n of [0, 3, 4, 6]) expect(getStatTiers("pitcher", n).T3).toContain("defiance");
  });

  it("defaults to 0 pitch types", () => {
    expect(getStatTiers("pitcher")).toEqual(getStatTiers("pitcher", 0));
  });

  it("returns fresh arrays and never mutates STAT_TIERS", () => {
    const before = JSON.stringify(STAT_TIERS);
    for (const role of ["pitcher", "batter"] as const) {
      const t = getStatTiers(role, 6);
      expect(t.T1).not.toBe(STAT_TIERS[role].T1);
      expect(t.T2).not.toBe(STAT_TIERS[role].T2);
      expect(t.T3).not.toBe(STAT_TIERS[role].T3);
      t.T1.push("mutated");
    }
    expect(JSON.stringify(STAT_TIERS)).toBe(before);
  });

  it.each([0, 3, 4, 6])("batter at %i pitch types is the base batter tiers", (n) => {
    expect(getStatTiers("batter", n)).toEqual(STAT_TIERS.batter);
  });
});

describe("pitchTypeCount", () => {
  it("counts a missing list as 0", () => {
    expect(pitchTypeCount(undefined)).toBe(0);
    expect(pitchTypeCount(null)).toBe(0);
    expect(pitchTypeCount([])).toBe(0);
  });

  it("counts distinct names, case-insensitively", () => {
    expect(pitchTypeCount([{ name: "ff" }, { name: "sl" }, { name: "ff" }])).toBe(2);
    expect(pitchTypeCount([{ name: "FF" }, { name: "ff" }, { name: "Sl" }, { name: "ch" }])).toBe(3);
    expect(pitchTypeCount(pitches(4))).toBe(4);
  });
});

describe("computeAttributeRatio at the 3/4 pitch-type boundary", () => {
  it("counts Intuition at zero with 3 pitch types", () => {
    // (830 + 0.5 * 500) / 1700
    expect(computeAttributeRatio(PITCHER_STATS, "pitcher", 3)).toBeCloseTo(1080 / 1700, 12);
  });

  it("counts Intuition at half with 4 pitch types", () => {
    // (830 + 0.5 * (500 + 300)) / 1700
    expect(computeAttributeRatio(PITCHER_STATS, "pitcher", 4)).toBeCloseTo(1230 / 1700, 12);
  });

  it("defaults to the old behaviour (0 pitch types)", () => {
    expect(computeAttributeRatio(PITCHER_STATS, "pitcher")).toBe(computeAttributeRatio(PITCHER_STATS, "pitcher", 3));
  });
});

describe("computeAttributeScore reads player.pitches", () => {
  it("treats undefined pitches as 0 pitch types", () => {
    const noPitches = computeAttributeScore(pitcher(undefined), "pitcher");
    expect(noPitches).toBe(computeAttributeScore(pitcher([]), "pitcher"));
    expect(noPitches).toBe(75); // round(1080 / 1700 / 0.85 * 100)
  });

  it("scores the same stats higher with 4 pitch types than with 3", () => {
    expect(computeAttributeScore(pitcher(pitches(3)), "pitcher")).toBe(75);
    expect(computeAttributeScore(pitcher(pitches(4)), "pitcher")).toBe(85); // round(1230 / 1700 / 0.85 * 100)
  });
});

describe("attribute reasoning Distribution line", () => {
  function distribution(pitchList: PitchData[]) {
    const r = generateStructuredReasoning(pitcher(pitchList), "pitcher", 0, null, 0, 0, [], new Map(), {});
    return r.attributes.lines.find((l) => l.startsWith("Distribution:"));
  }

  it("counts Intuition as T3 with 3 pitch types", () => {
    // T1 830/1700 = 49%, T2 500/1700 = 29%, T3 370/1700 = 22%
    expect(distribution(pitches(3))).toBe("Distribution: 49% T1, 29% T2, 22% T3");
  });

  it("counts Intuition as T2 with 4 pitch types", () => {
    // T1 830/1700 = 49%, T2 800/1700 = 47%, T3 70/1700 = 4%
    expect(distribution(pitches(4))).toBe("Distribution: 49% T1, 47% T2, 4% T3");
  });
});
