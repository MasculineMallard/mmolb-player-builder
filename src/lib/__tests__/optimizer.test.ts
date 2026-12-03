import { describe, it, expect } from "vitest";
import { calculateStatTargets, computeArchetypeFitPct } from "../optimizer";
import { withIntuitionSupport } from "../intuition-support";
import type { Archetype } from "../types";

const pitcherArch: Archetype = {
  name: "Power Pitcher",
  description: "",
  priority_stats: ["velocity", "rotation", "presence"],
  secondary_stats: ["control", "stuff", "stamina"],
  stat_weights: { velocity: 0.12, rotation: 0.12, presence: 0.12, control: 0.08, stuff: 0.08, stamina: 0.08 },
};

describe("calculateStatTargets", () => {
  it("returns correct targets for 3 priority / 3 secondary", () => {
    const arch: Archetype = {
      name: "Test",
      description: "",
      priority_stats: ["a", "b", "c"],
      secondary_stats: ["d", "e", "f"],
      stat_weights: {},
    };
    const { corePer, supportPer } = calculateStatTargets(arch);
    // corePer = floor(1150 * 0.5 / 3) = 191
    expect(corePer).toBe(191);
    // supportPer = floor(1150 * 0.3 / 3) = 115
    expect(supportPer).toBe(115);
  });

  it("returns correct targets for 4 priority stats", () => {
    const arch: Archetype = {
      name: "Test",
      description: "",
      priority_stats: ["a", "b", "c", "d"],
      secondary_stats: ["e", "f"],
      stat_weights: {},
    };
    const { corePer, supportPer } = calculateStatTargets(arch);
    // corePer = floor(1150 * 0.5 / 4) = 143
    expect(corePer).toBe(143);
    // supportPer = floor(1150 * 0.3 / 2) = 172
    expect(supportPer).toBe(172);
  });

  it("does not cap corePer (no stat cap in S11)", () => {
    const arch: Archetype = {
      name: "Test",
      description: "",
      priority_stats: ["a"],
      secondary_stats: ["b"],
      stat_weights: {},
    };
    const { corePer } = calculateStatTargets(arch);
    // floor(1150 * 0.5 / 1) = 575, no cap in S11
    expect(corePer).toBe(575);
  });

  it("computes supportPer without overflow redistribution", () => {
    const arch: Archetype = {
      name: "Test",
      description: "",
      priority_stats: ["a"],
      secondary_stats: ["b"],
      stat_weights: {},
    };
    const { supportPer } = calculateStatTargets(arch);
    // floor(1150 * 0.3 / 1) = 345
    expect(supportPer).toBe(345);
  });

  it("sizes a runtime-added supporting stat on top of the archetype's own (4+ pitch Intuition)", () => {
    const injected = withIntuitionSupport(pitcherArch, "pitcher", 4);
    expect(injected.secondary_stats).toHaveLength(4);
    // 3 own supporting stats: floor(1150 * 0.3 / 3) = 115, not floor(345 / 4) = 86
    expect(calculateStatTargets(injected)).toEqual({ corePer: 191, supportPer: 115, runtimeSupportPer: 115 });
    expect(calculateStatTargets(pitcherArch)).toEqual({ corePer: 191, supportPer: 115, runtimeSupportPer: 115 });
  });

  it("still splits the pool over 4 supporting stats when the archetype itself lists 4", () => {
    const fourOwn: Archetype = { ...pitcherArch, secondary_stats: ["control", "stuff", "stamina", "intuition"] };
    expect(calculateStatTargets(fourOwn).supportPer).toBe(86);
  });

  it("sizes a runtime stat at 115 when the build lists 0-2 supporting stats, the own share above 3", () => {
    const core = { ...pitcherArch, stat_weights: { velocity: 2, rotation: 2, presence: 2 } };
    expect(calculateStatTargets({ ...core, secondary_stats: [] }).runtimeSupportPer).toBe(115);
    expect(calculateStatTargets({ ...core, secondary_stats: ["guts"] }).runtimeSupportPer).toBe(115);
    expect(calculateStatTargets({ ...core, secondary_stats: ["guts", "stuff"] }).runtimeSupportPer).toBe(115);
    expect(calculateStatTargets({ ...core, secondary_stats: ["guts", "stuff", "control", "stamina"] }).runtimeSupportPer).toBe(86);
  });
});

describe("computeArchetypeFitPct ignores runtime-added stats", () => {
  const statLines: Record<string, number>[] = [
    {},
    { velocity: 300, rotation: 250, presence: 200, control: 150, stuff: 120, stamina: 90, intuition: 400 },
    { velocity: 80, control: 300, intuition: 0 },
    { intuition: 900 },
  ];

  it("gives the same % for an archetype and its Intuition-supported version", () => {
    const injected = withIntuitionSupport(pitcherArch, "pitcher", 6);
    expect(injected.stat_weights.intuition).toBe(0.08);
    for (const stats of statLines) {
      for (const level of [1, 12, 30]) {
        expect(computeArchetypeFitPct(stats, injected, level)).toBe(computeArchetypeFitPct(stats, pitcherArch, level));
      }
    }
  });
});
