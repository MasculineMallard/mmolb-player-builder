import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withIntuitionSupport, isArchetypeAvailable } from "../intuition-support";
import { recommendStatPriorities } from "../advisor";
import { analyzeStatNeeds } from "../item-advisor";
import { detectArchetype } from "../evaluator";
import { EMPTY_ARCHETYPE } from "../constants";
import type { Archetype, PlayerData } from "../types";

// Intuition as a runtime supporting stat for pitchers with 4+ pitch types (S17),
// and the Arsenal Sage gate. Cutoff is INTUITION_MIN_PITCH_TYPES (4).

const jsonStyle: Archetype = {
  name: "Power Pitcher",
  description: "",
  priority_stats: ["velocity", "rotation", "presence"],
  secondary_stats: ["control", "stuff", "stamina"],
  stat_weights: { velocity: 0.12, rotation: 0.12, presence: 0.12, control: 0.08, stuff: 0.08, stamina: 0.08 },
};

const customStyle: Archetype = {
  name: "Custom Build",
  description: "",
  priority_stats: ["velocity", "control"],
  secondary_stats: ["stuff", "guts"],
  stat_weights: { velocity: 2.0, control: 2.0, stuff: 1.0, guts: 1.0 },
};

const pitchers = JSON.parse(
  readFileSync(join(process.cwd(), "public/data/archetypes/pitcher_archetypes.json"), "utf-8"),
) as Record<string, Archetype>;

const pitches = (n: number) => ["sl", "fs", "ch", "cu", "kc", "st"].slice(0, n).map((name) => ({ name, frequency: 0.2 }));

function makePitcher(stats: Record<string, number>, pitchCount: number, level = 30): PlayerData {
  return {
    name: "Test Pitcher", firstName: "Test", lastName: "Pitcher", level,
    teamName: null, teamEmoji: null, position: "SP", durability: 5,
    stats, lesserBoons: [], greaterBoons: [], mmolbPlayerId: "p-test",
    pitches: pitches(pitchCount),
  };
}

describe("withIntuitionSupport", () => {
  it("adds Intuition as a supporting stat at 4 pitch types, not at 3", () => {
    expect(withIntuitionSupport(jsonStyle, "pitcher", 3)).toBe(jsonStyle);
    const injected = withIntuitionSupport(jsonStyle, "pitcher", 4);
    expect(injected).not.toBe(jsonStyle);
    expect(injected.secondary_stats).toEqual(["control", "stuff", "stamina", "intuition"]);
    expect(injected.priority_stats).toEqual(jsonStyle.priority_stats);
    expect(injected.runtime_secondary_stats).toEqual(["intuition"]);
  });

  it("is a no-op for batters, whatever the pitch count", () => {
    expect(withIntuitionSupport(jsonStyle, "batter", 6)).toBe(jsonStyle);
  });

  it("is a no-op for the empty (nothing picked) archetype", () => {
    expect(withIntuitionSupport(EMPTY_ARCHETYPE, "pitcher", 6)).toBe(EMPTY_ARCHETYPE);
  });

  it("does not duplicate Intuition already listed as priority or secondary", () => {
    const asPriority: Archetype = { ...jsonStyle, priority_stats: ["intuition", "presence", "control"],
      stat_weights: { intuition: 0.12, presence: 0.12, control: 0.12, stuff: 0.08, rotation: 0.08, velocity: 0.08 },
      secondary_stats: ["stuff", "rotation", "velocity"] };
    const asSecondary: Archetype = { ...jsonStyle, secondary_stats: ["control", "intuition", "stamina"],
      stat_weights: { velocity: 0.12, rotation: 0.12, presence: 0.12, control: 0.08, intuition: 0.08, stamina: 0.08 } };
    expect(withIntuitionSupport(asPriority, "pitcher", 6)).toBe(asPriority);
    expect(withIntuitionSupport(asSecondary, "pitcher", 6)).toBe(asSecondary);
    expect(withIntuitionSupport(pitchers.arsenal_sage, "pitcher", 6)).toBe(pitchers.arsenal_sage);
  });

  it("never mutates the input archetype", () => {
    const before = structuredClone(jsonStyle);
    withIntuitionSupport(jsonStyle, "pitcher", 5);
    expect(jsonStyle).toEqual(before);
    expect(jsonStyle.secondary_stats).toHaveLength(3);
    expect("intuition" in jsonStyle.stat_weights).toBe(false);
    expect(jsonStyle.runtime_secondary_stats).toBeUndefined();
  });

  it("weights Intuition like the archetype's lowest supporting stat (0.08 JSON, 1.0 custom)", () => {
    expect(withIntuitionSupport(jsonStyle, "pitcher", 4).stat_weights.intuition).toBe(0.08);
    expect(withIntuitionSupport(customStyle, "pitcher", 4).stat_weights.intuition).toBe(1.0);
    // No supporting stats: the scale's normal supporting weight, never a core weight
    const coreOnlyCustom: Archetype = { ...customStyle, secondary_stats: [], stat_weights: { velocity: 2.0, control: 2.0 } };
    expect(withIntuitionSupport(coreOnlyCustom, "pitcher", 4).stat_weights.intuition).toBe(1.0);
    const coreOnlyJson: Archetype = { ...jsonStyle, secondary_stats: [],
      stat_weights: { velocity: 0.12, rotation: 0.12, presence: 0.12 } };
    expect(withIntuitionSupport(coreOnlyJson, "pitcher", 4).stat_weights.intuition).toBe(0.08);
  });
});

describe("core-only and 1-supporting custom builds (bug check round 1, #1)", () => {
  const coreOnly: Archetype = {
    name: "Custom Build", description: "",
    priority_stats: ["velocity", "control", "stuff"], secondary_stats: [],
    stat_weights: { velocity: 2.0, control: 2.0, stuff: 2.0 },
  };
  const oneSupport: Archetype = {
    ...coreOnly, secondary_stats: ["guts"],
    stat_weights: { velocity: 2.0, control: 2.0, stuff: 2.0, guts: 1.0 },
  };
  const stats = { velocity: 150, control: 150, stuff: 150, guts: 50, intuition: 100 };

  it("gives Intuition target 115 at weight 1.0 and keeps it below the core rows", () => {
    const recs = recommendStatPriorities(stats, withIntuitionSupport(coreOnly, "pitcher", 4), 10);
    const intuition = recs.find((r) => r.statName === "intuition")!;
    expect(intuition.target).toBe(115);
    expect(intuition.weight).toBe(1.0);
    expect(recs[0].statName).not.toBe("intuition");
    for (const s of ["velocity", "control", "stuff"]) {
      expect(recs.find((r) => r.statName === s)!.target).toBe(191);
    }
  });

  it("with one own supporting stat, that stat keeps 345 and Intuition gets 115", () => {
    const recs = recommendStatPriorities(stats, withIntuitionSupport(oneSupport, "pitcher", 4), 10);
    expect(recs.find((r) => r.statName === "guts")!.target).toBe(345);
    expect(recs.find((r) => r.statName === "intuition")!.target).toBe(115);
    const total = recs.reduce((sum, r) => sum + r.target, 0);
    expect(total).toBeLessThanOrEqual(1150);
  });

  it("shop: Intuition need is sized at 115 and does not outrank the core stats", () => {
    const player = makePitcher(stats, 4);
    const needs = analyzeStatNeeds(player, withIntuitionSupport(coreOnly, "pitcher", 4), {}, {});
    const intuition = needs.find((n) => n.stat === "intuition")!;
    expect(intuition.archetypeGap).toBe(115 - 100);
    const core = needs.find((n) => n.stat === "velocity")!;
    expect(intuition.combinedScore).toBeLessThan(core.combinedScore);
  });
});

describe("isArchetypeAvailable", () => {
  it("offers an Intuition build only at or above 4 pitch types", () => {
    expect(isArchetypeAvailable(pitchers.arsenal_sage, 3)).toBe(false);
    expect(isArchetypeAvailable(pitchers.arsenal_sage, 4)).toBe(true);
    expect(isArchetypeAvailable(pitchers.arsenal_sage, 6)).toBe(true);
  });

  it("always offers every other archetype", () => {
    expect(isArchetypeAvailable(pitchers.power_pitcher, 0)).toBe(true);
    expect(isArchetypeAvailable(jsonStyle, 3)).toBe(true);
  });
});

describe("recommendStatPriorities with Intuition support", () => {
  const stats = { velocity: 50, rotation: 40, presence: 30, control: 20, stuff: 25, stamina: 15, intuition: 10 };

  it("adds an Intuition row on top: target 115, weight 0.08; other targets unchanged", () => {
    const recs = recommendStatPriorities(stats, withIntuitionSupport(jsonStyle, "pitcher", 4), 10);
    const intuition = recs.find((r) => r.statName === "intuition");
    expect(intuition).toBeDefined();
    expect(intuition!.target).toBe(115);
    expect(intuition!.weight).toBe(0.08);
    expect(intuition!.reasoning).toContain("supporting stat");
    for (const s of ["control", "stuff", "stamina"]) {
      expect(recs.find((r) => r.statName === s)!.target).toBe(115);
    }
    for (const s of ["velocity", "rotation", "presence"]) {
      expect(recs.find((r) => r.statName === s)!.target).toBe(191);
    }
  });

  it("has no Intuition row at 3 pitch types", () => {
    const recs = recommendStatPriorities(stats, withIntuitionSupport(jsonStyle, "pitcher", 3), 10);
    expect(recs.find((r) => r.statName === "intuition")).toBeUndefined();
    expect(recs).toHaveLength(6);
  });

  it("applies a saved Intuition target at 4 pitch types and ignores it at 3", () => {
    // Mirrors PlayerContent: helper first, then saved overrides merged into stat_targets.
    const withOverride = (a: Archetype): Archetype => ({ ...a, stat_targets: { ...(a.stat_targets ?? {}), intuition: 300 } });
    const at4 = recommendStatPriorities(stats, withOverride(withIntuitionSupport(jsonStyle, "pitcher", 4)), 10);
    expect(at4.find((r) => r.statName === "intuition")!.target).toBe(300);
    const at3 = recommendStatPriorities(stats, withOverride(withIntuitionSupport(jsonStyle, "pitcher", 3)), 10);
    expect(at3.find((r) => r.statName === "intuition")).toBeUndefined();
  });
});

describe("analyzeStatNeeds (shop) with Intuition support", () => {
  const stats = { velocity: 100, rotation: 100, presence: 100, control: 100, stuff: 100, stamina: 100, intuition: 40 };

  it("scores an Intuition need with target 115 and the supporting weight for a 4-pitch pitcher", () => {
    const player = makePitcher(stats, 4);
    const needs = analyzeStatNeeds(player, withIntuitionSupport(jsonStyle, "pitcher", 4), {}, {});
    const intuition = needs.find((n) => n.stat === "intuition");
    expect(intuition).toBeDefined();
    expect(intuition!.archetypeGap).toBe(115 - 40);
    expect(intuition!.archetypeWeight).toBe(0.08);
    expect(intuition!.reason).toContain("Support stat");
    // the archetype's own supporting stats keep their 115 target
    expect(needs.find((n) => n.stat === "stuff")!.archetypeGap).toBe(15);
  });

  it("has no Intuition need at 3 pitch types", () => {
    const player = makePitcher(stats, 3);
    const needs = analyzeStatNeeds(player, withIntuitionSupport(jsonStyle, "pitcher", 3), {}, {});
    expect(needs.find((n) => n.stat === "intuition")).toBeUndefined();
  });
});

describe("detectArchetype and the Arsenal Sage gate", () => {
  // A stat line built for Arsenal Sage: its core and supporting stats at level-30 fit targets.
  const sageStats = { intuition: 300, presence: 300, control: 300, stuff: 200, rotation: 200, velocity: 200 };

  it("matches Arsenal Sage at 4 pitch types", () => {
    expect(detectArchetype(makePitcher(sageStats, 4), "pitcher", pitchers).key).toBe("arsenal_sage");
  });

  it("never returns Arsenal Sage below 4 pitch types", () => {
    for (const n of [0, 1, 2, 3]) {
      expect(detectArchetype(makePitcher(sageStats, n), "pitcher", pitchers).key).not.toBe("arsenal_sage");
    }
  });
});
