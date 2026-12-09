import { describe, it, expect } from "vitest";
import { PROBABLE_DEFAULT, type ParkConfig } from "../ballpark";
import {
  PARK_PALETTE,
  buildParkDrawing,
  computeLightingColors,
  computeParkGeometry,
  fenceRadiusAt,
  formatLux,
  layoutForStageWidth,
  sampleFence,
} from "../park-geometry";

const PUEBLO: ParkConfig = {
  surface: "Tall Grass",
  leftField: 340,
  centerField: 400,
  rightField: 200,
  wallHeight: 10,
  basepathLength: 100,
  foulTerritoryLine: 60,
  lighting: 50000,
};
const EXTREME: ParkConfig = { ...PROBABLE_DEFAULT, leftField: 270, centerField: 523, rightField: 400, wallHeight: 50 };

const dist = (p: { x: number; y: number }) => Math.hypot(p.x, p.y);

describe("fence geometry", () => {
  it("puts the poles on the foul lines at the LF/RF depths and CF straight up", () => {
    const pts = sampleFence(340, 400, 200, 0, 72);
    expect(pts).toHaveLength(73);
    expect(pts[0].x).toBeCloseTo(-340 * Math.SQRT1_2, 6);
    expect(pts[0].y).toBeCloseTo(-340 * Math.SQRT1_2, 6);
    expect(pts[36].x).toBeCloseTo(0, 6);
    expect(pts[36].y).toBeCloseTo(-400, 6);
    expect(pts[72].x).toBeCloseTo(200 * Math.SQRT1_2, 6);
    expect(pts[72].y).toBeCloseTo(-200 * Math.SQRT1_2, 6);
  });

  it("blends monotonically from CF to each pole", () => {
    const pts = sampleFence(340, 400, 200, 0, 72);
    for (let i = 36; i < 72; i++) expect(dist(pts[i + 1])).toBeLessThanOrEqual(dist(pts[i]) + 1e-9);
    for (let i = 36; i > 0; i--) expect(dist(pts[i - 1])).toBeLessThanOrEqual(dist(pts[i]) + 1e-9);
    expect(fenceRadiusAt(0, 270, 523, 400)).toBe(523);
  });

  it("draws the wall band outside the fence, thicker for taller walls", () => {
    const low = computeParkGeometry({ ...PUEBLO, wallHeight: 1 });
    const high = computeParkGeometry({ ...PUEBLO, wallHeight: 50 });
    expect(low.wallBandFt).toBeCloseTo(2.24, 6);
    expect(high.wallBandFt).toBeCloseTo(14, 6);
    expect(dist(high.wallOuterPts[36]) - dist(high.fencePts[36])).toBeCloseTo(14, 6);
  });
});

describe("framing: fixed scale, per-park crop, nothing clipped", () => {
  const cases: Array<[string, ParkConfig]> = [
    ["Pueblo (RF 200)", PUEBLO],
    ["extreme (CF 523 / LF 270)", EXTREME],
    ["deep everywhere (402/523/400, foul 120)", { ...EXTREME, leftField: 402, foulTerritoryLine: 120 }],
  ];

  for (const width of [1120, 358]) {
    for (const [name, cfg] of cases) {
      it(`${name} at a ${width}px stage`, () => {
        const g = computeParkGeometry(cfg, layoutForStageWidth(width));
        expect(g.viewBox.x).toBe(width < 640 ? -300 : -372);
        expect(g.viewBox.width).toBe(width < 640 ? 600 : 744);
        const top = g.viewBox.y;
        const bottom = g.viewBox.y + g.viewBox.height;
        for (const p of g.wallOuterPts) {
          expect(p.x).toBeGreaterThanOrEqual(g.viewBox.x);
          expect(p.x).toBeLessThanOrEqual(-g.viewBox.x);
          expect(p.y).toBeGreaterThanOrEqual(top);
        }
        expect(bottom).toBe(Math.max(cfg.foulTerritoryLine, 30) + 12);
        for (const chip of [g.chips.lf, g.chips.cf, g.chips.rf]) {
          expect(chip.leftPct).toBeGreaterThanOrEqual(0);
          expect(chip.leftPct).toBeLessThanOrEqual(100);
          expect(chip.topPct).toBeGreaterThan(0);
          expect(chip.topPct).toBeLessThan(100);
        }
      });
    }
  }

  it("crops a short park tighter than a deep one at the same width", () => {
    const short = computeParkGeometry(PUEBLO);
    const deep = computeParkGeometry(EXTREME);
    expect(short.viewBox.width).toBe(deep.viewBox.width);
    expect(short.viewBox.height).toBeLessThan(deep.viewBox.height);
  });

  it("lifts the LF chip above the wall when a deep LF leaves no room on a phone", () => {
    const g = computeParkGeometry({ ...EXTREME, leftField: 402 }, layoutForStageWidth(358));
    expect(g.chips.lf.align).toBe("left-above");
    expect(computeParkGeometry(PUEBLO).chips.lf.align).toBe("right-middle");
  });
});

describe("infield and lighting", () => {
  it("scales the infield with the basepath length", () => {
    expect(buildParkDrawing({ ...PUEBLO, basepathLength: 60 }).moundY).toBeCloseTo(-40.3, 1);
    expect(buildParkDrawing({ ...PUEBLO, basepathLength: 120 }).infieldArcR).toBeCloseTo(126.7, 1);
  });

  it("is exactly the POP palette at 50K lux, darker at 500, glowing at 100K", () => {
    const base = computeLightingColors(50000);
    expect(base.outfield).toBe(PARK_PALETTE.outfield);
    expect(base.gold).toBe(PARK_PALETTE.gold);
    expect(base.glowOpacity).toBe(0);

    const dark = computeLightingColors(500);
    expect(dark.outfield).toBe("#081621");
    expect(dark.hatchScale).toBeCloseTo(0.65, 6);

    const bright = computeLightingColors(100000);
    expect(bright.outfield).toBe("#1d5a80");
    expect(bright.glowOpacity).toBeCloseTo(0.22, 6);
    expect(buildParkDrawing({ ...PUEBLO, lighting: 100000 }).glow).not.toBeNull();
    expect(buildParkDrawing(PUEBLO).glow).toBeNull();
  });

  it("formats lux in K from 1,000 up", () => {
    expect(formatLux(500)).toBe("500");
    expect(formatLux(45447)).toBe("45K");
    expect(formatLux(100000)).toBe("100K");
  });
});
