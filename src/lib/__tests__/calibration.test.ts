import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  percentileToScore,
  computeAttributeRatio,
  computeStatsScore,
  computeGrowthScore,
  computePositionFitScore,
  computeComposite,
  getRecommendation,
} from "../evaluator";
import { ROLE_STATS, STAT_TIERS_VERSION, type PositionDefenseMap } from "../evaluator-data";
import type { PercentileEntry, GameStats, PlayerRole } from "../evaluator-types";
import type { PlayerData } from "../types";

// ---------------------------------------------------------------------------
// Threshold calibration (deterministic; reads FROZEN live samples).
//
// Scores frozen live samples through the REAL app engine (live attribute-
// percentile path, NOT the Python /0.85 fallback) under an old and a new tier
// set, and asserts RECOMMENDATION_THRESHOLDS still give the same verdict
// distribution (±2pp) on BOTH a calibration seed and an independent validation seed.
//
// 1. S15 re-tier (history): S10 batter tiers -> S15 tiers on the S15 samples.
//    Pitcher tiers were unchanged S10 -> S15. Both tier sets are frozen below.
// 2. S17 run-value re-tier: the previous version (s17-intuition-4pitch-1,
//    frozen below) -> the live STAT_TIERS on the S18 samples, which carry each
//    pitcher's pitch-type count so the conditional Intuition tier applies on both
//    sides. Checked overall (2pp) AND per role (5pp, churn per role), so a
//    pitcher-only shift can't hide in the total.
//
// The samples are frozen (scripts/fetch-calibration-sample.mjs) so this never
// touches the network and is byte-stable. The S15 pair has no pitch counts.
// ---------------------------------------------------------------------------

interface SamplePlayer {
  role: PlayerRole;
  level: number;
  position: string;
  attrs: Record<string, number>;
  pitchCount?: number;
  statline: Record<string, number> | null;
  qualifies: boolean;
}

function loadSample(file: string): SamplePlayer[] {
  const raw = JSON.parse(readFileSync(join(process.cwd(), "references", file), "utf-8"));
  return raw.players as SamplePlayer[];
}

const posDefense = JSON.parse(
  readFileSync(join(process.cwd(), "public/data/archetypes/position_defense_weights.json"), "utf-8"),
) as PositionDefenseMap;

const PCTS = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95];
function pctTable(values: number[], higherIsBetter: boolean): PercentileEntry[] {
  if (values.length < 10) return [];
  const sorted = [...values].sort((a, b) => (higherIsBetter ? b - a : a - b));
  const n = sorted.length;
  return PCTS.map((pct) => ({ pct, value: sorted[Math.floor((n * pct) / 100)] }));
}

const ORDER = ["STAR", "STRONG", "ROSTER", "FRINGE", "MULCH"] as const;
const ROLES: readonly PlayerRole[] = ["batter", "pitcher"];

type RatioFn = (attrs: Record<string, number>, role: PlayerRole, pitchCount: number) => number;
const liveRatio: RatioFn = (attrs, role, pitchCount) => computeAttributeRatio(attrs, role, pitchCount);
/** The one place the harness turns a sample player into a ratio (pitch count included). */
const ratioOf = (fn: RatioFn, p: SamplePlayer) => fn(p.attrs, p.role, p.pitchCount ?? 0);

// Frozen past tier sets (T3 = every other role stat).
type TierLists = { T1: string[]; T2: string[] };
interface FrozenTiers { batter: TierLists; pitcher: TierLists; intuitionT2From?: number }
const S15_PITCHER: TierLists = {
  T1: ["velocity", "control", "rotation", "stuff", "presence"],
  T2: ["accuracy", "deception", "persuasion", "guts", "stamina"],
};
const S10_TIERS: FrozenTiers = {
  batter: {
    T1: ["contact", "muscle", "intimidation", "aiming", "performance"],
    T2: ["discipline", "lift", "vision", "determination", "insight", "speed", "cunning"],
  },
  pitcher: S15_PITCHER,
};
const S15_TIERS: FrozenTiers = {
  batter: {
    T1: ["contact", "performance", "aiming", "discipline", "insight", "muscle"],
    T2: ["vision", "lift", "speed", "intimidation", "determination"],
  },
  pitcher: S15_PITCHER,
};
/** s17-intuition-4pitch-1: S15 lists, Intuition T2 for pitchers with 4+ pitch types. */
const S17_INTUITION_TIERS: FrozenTiers = { ...S15_TIERS, intuitionT2From: 4 };

function frozenRatio(t: FrozenTiers): RatioFn {
  return (attrs, role, pitchCount) => {
    const { T1 } = t[role];
    const T2 = role === "pitcher" && t.intuitionT2From !== undefined && pitchCount >= t.intuitionT2From
      ? [...t[role].T2, "intuition"]
      : t[role].T2;
    let w = 0, total = 0;
    for (const s of ROLE_STATS[role]) {
      const v = attrs[s] ?? 0;
      total += v;
      if (T1.includes(s)) w += v; else if (T2.includes(s)) w += v * 0.5;
    }
    return total > 0 ? w / total : 0;
  };
}

// Score every player's composite through the REAL app pillars. The attribute
// pillar uses the live-percentile path (percentileToScore of the tier-weighted
// ratio against the sample's own ratio distribution) exactly like evaluator.ts.
function scoreSample(players: SamplePlayer[], ratioFn: RatioFn): number[] {
  const ratios = (role: PlayerRole) => players.filter((p) => p.role === role).map((p) => ratioOf(ratioFn, p)).filter((r) => r > 0);
  const attrTable = { batter: pctTable(ratios("batter"), true), pitcher: pctTable(ratios("pitcher"), true) };

  const qB = players.filter((p) => p.role === "batter" && p.qualifies && p.statline);
  const qP = players.filter((p) => p.role === "pitcher" && p.qualifies && p.statline);
  const col = (rows: SamplePlayer[], k: string) => rows.map((p) => p.statline![k]).filter((v) => v != null) as number[];
  const batting = {
    OBP: pctTable(col(qB, "OBP"), true), SLG: pctTable(col(qB, "SLG"), true),
    K_PCT: pctTable(col(qB, "K_PCT"), false), BB_PCT: pctTable(col(qB, "BB_PCT"), true),
    SB_PCT: pctTable(col(qB, "SB_PCT"), true),
  };
  const pitching = {
    ERA: pctTable(col(qP, "ERA"), false), WHIP: pctTable(col(qP, "WHIP"), false),
    K9: pctTable(col(qP, "K9"), true), BB9: pctTable(col(qP, "BB9"), false), HR9: pctTable(col(qP, "HR9"), false),
  };

  return players.map((p) => {
    const player = { stats: p.attrs, level: p.level, position: p.position, lesserBoons: [], greaterBoons: [] } as unknown as PlayerData;
    const table = attrTable[p.role];
    const ratio = ratioOf(ratioFn, p);
    const attr = ratio > 0 && table.length >= 10 ? Math.round(percentileToScore(ratio, table)) : Math.min(100, Math.round((ratio / 0.85) * 100));
    const stats = p.statline ? computeStatsScore(p.role, p.statline as GameStats, { batting, pitching }) : null;
    const growth = computeGrowthScore(player);
    const fit = computePositionFitScore(player, p.role, posDefense);
    return computeComposite(attr, stats, growth, fit, p.role);
  });
}

function dist(composites: number[]): Record<string, number> {
  const c: Record<string, number> = { STAR: 0, STRONG: 0, ROSTER: 0, FRINGE: 0, MULCH: 0 };
  for (const comp of composites) c[getRecommendation(comp)]++;
  return c;
}

function pctOf(sortedAsc: number[], p: number): number {
  return sortedAsc[Math.min(sortedAsc.length - 1, Math.floor((sortedAsc.length * p) / 100))];
}

interface Shift { N: number; dOld: Record<string, number>; dNew: Record<string, number>; churnPct: number }

function shift(oldC: number[], newC: number[]): Shift {
  const N = newC.length;
  const churn = newC.filter((c, i) => getRecommendation(c) !== getRecommendation(oldC[i])).length;
  return { N, dOld: dist(oldC), dNew: dist(newC), churnPct: (churn / N) * 100 };
}

function shiftByRole(players: SamplePlayer[], oldC: number[], newC: number[]): Record<PlayerRole, Shift> {
  const of = (role: PlayerRole) => {
    const idx = players.flatMap((p, i) => (p.role === role ? [i] : []));
    return shift(idx.map((i) => oldC[i]), idx.map((i) => newC[i]));
  };
  return { batter: of("batter"), pitcher: of("pitcher") };
}

function report(label: string, s: Shift): string {
  const line = (name: string, d: Record<string, number>) => `    ${name}: ` + ORDER.map((t) => `${t} ${d[t]} (${(d[t] / s.N * 100).toFixed(1)}%)`).join("  ");
  return `  ${label} N=${s.N}, verdict churn ${s.churnPct.toFixed(1)}%\n${line("OLD", s.dOld)}\n${line("NEW", s.dNew)}`;
}

/** Every verdict's share moves <= maxPP. Overall at 2pp: the thresholds (65/55/42/35) still hold, no retune. */
function expectNeutral(s: Shift, label: string, maxPP = 2.0) {
  for (const t of ORDER) {
    const deltaPP = Math.abs(s.dNew[t] - s.dOld[t]) / s.N * 100;
    expect(deltaPP, `${label}: ${t} share moved ${deltaPP.toFixed(1)}pp`).toBeLessThanOrEqual(maxPP);
  }
}

/** ...but individuals DO move toward the newly valued stats (intended): not a no-op, not a wholesale reshuffle. */
function expectReshuffles(s: Shift, label: string, maxPct = 30) {
  expect(s.churnPct, `${label}: churn`).toBeGreaterThan(3);
  expect(s.churnPct, `${label}: churn`).toBeLessThan(maxPct);
}

describe("S15 re-tier calibration (history: S10 -> S15 tiers, frozen S15 samples)", () => {
  const seeds = [
    { name: "seed999 (calibration)", file: "s15-calibration-sample.json" },
    { name: "seed12345 (validation)", file: "s15-calibration-sample-seed2.json" },
  ];

  for (const s of seeds) {
    it(`${s.name}: S15 tier change is distribution-neutral (<=2pp) yet reshuffles individuals`, () => {
      const players = loadSample(s.file);
      const newC = scoreSample(players, frozenRatio(S15_TIERS));
      const oldC = scoreSample(players, frozenRatio(S10_TIERS));
      const all = shift(oldC, newC);
      const byRole = shiftByRole(players, oldC, newC);
      const asc = [...newC].sort((a, b) => a - b);
      console.log(`\n[S15${s.name}]\n${report("all", all)}\n${report("batters", byRole.batter)}\n${report("pitchers", byRole.pitcher)}` +
        `\n  NEW composite pctiles: p16=${pctOf(asc, 16)} p41=${pctOf(asc, 41)} p50=${pctOf(asc, 50)} p81=${pctOf(asc, 81)} p98=${pctOf(asc, 98)} max=${asc[all.N - 1]}`);

      expectNeutral(all, "all");
      expectReshuffles(all, "all");
      expect(newC.every((c) => c >= 0 && c <= 100)).toBe(true);
    });
  }
});

describe("S17 run-value re-tier calibration (s17-intuition-4pitch-1 -> live tiers, frozen S18 samples)", () => {
  const seeds = [
    { name: "seed999 (calibration)", file: "s18-calibration-sample.json" },
    { name: "seed12345 (validation)", file: "s18-calibration-sample-seed2.json" },
  ];
  const oldRatio = frozenRatio(S17_INTUITION_TIERS);

  it("measures the live tiers against the version before them (re-freeze the old arm when the tiers change)", () => {
    expect(STAT_TIERS_VERSION).toBe("s17-run-values-1");
  });

  it("feeds each pitcher's pitch count to both arms (the 3 vs 4 pitch parity pair score differently)", () => {
    const fixture = JSON.parse(readFileSync(join(process.cwd(), "references", "parity-fixture.json"), "utf-8"));
    const asSample = (fx: { stats: Record<string, number>; pitch_count: number }): SamplePlayer =>
      ({ role: "pitcher", level: 1, position: "SP", attrs: fx.stats, pitchCount: fx.pitch_count, statline: null, qualifies: false });
    const three = asSample(fixture.pitcher_3pitch), four = asSample(fixture.pitcher_4pitch);
    expect(ratioOf(liveRatio, four)).toBeGreaterThan(ratioOf(liveRatio, three));
    expect(ratioOf(oldRatio, four)).toBeGreaterThan(ratioOf(oldRatio, three));
  });

  for (const s of seeds) {
    it(`${s.name}: neutral overall (<=2pp), no role moves > 5pp, and both roles reshuffle`, () => {
      const players = loadSample(s.file);
      const counts = players.filter((p) => p.role === "pitcher").map((p) => p.pitchCount ?? 0);
      expect(counts.some((n) => n >= 4) && counts.some((n) => n < 4), "sample spans the 4-pitch line").toBe(true);

      const newC = scoreSample(players, liveRatio);
      const oldC = scoreSample(players, oldRatio);
      const all = shift(oldC, newC);
      const byRole = shiftByRole(players, oldC, newC);
      console.log(`\n[S17${s.name}]\n${report("all", all)}\n${report("batters", byRole.batter)}\n${report("pitchers", byRole.pitcher)}`);

      // Overall: the established gate (measured 2026-12-16: max 1.8pp seed999, 1.3pp seed12345).
      expectNeutral(all, "all");
      // Per role, so one role's shift can't net out in the total. The S15 re-tier the
      // owner accepted moved batter shares up to 2.3pp; this one moves batter FRINGE
      // +4.3 / +3.9pp (from ROSTER and MULCH alike) and pitcher shares <= 2.0pp.
      // Churn: batters 31.7 / 27.7% (S15 was 27.7 / 28.9%), pitchers 41.5 / 40.6%
      // (Velocity leaves T1). A random reshuffle at these shares would churn ~61-72%.
      for (const role of ROLES) {
        expectNeutral(byRole[role], role, 5.0);
        expectReshuffles(byRole[role], role, 50);
      }
      expect(newC.every((c) => c >= 0 && c <= 100)).toBe(true);
    });
  }
});
