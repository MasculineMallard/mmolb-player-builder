import { describe, it, expect } from "vitest";
import { PROBABLE_DEFAULT, type ParkConfig } from "../ballpark";
import {
  PARK_PALETTE,
  buildParkDrawing,
  computeLightingColors,
  computeParkGeometry,
  dashPolyline,
  distToPolyline,
  fenceRadiusAt,
  fenceReachAt,
  formatLux,
  layoutForStageWidth,
  reachToCircle,
  sampleFence,
  type FenceStyle,
} from "../park-geometry";

const STYLES: FenceStyle[] = ["curved", "straight"];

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
    expect(dist(high.wallOuterPts[72]) - dist(high.fencePts[72])).toBeCloseTo(14, 6);
    const straight = computeParkGeometry({ ...PUEBLO, wallHeight: 50 }, { fenceStyle: "straight" });
    expect(dist(straight.wallOuterPts[72]) - dist(straight.fencePts[72])).toBeCloseTo(14, 6);
  });
});

describe("straight wall", () => {
  it("runs four straight sections through the curve's pole, left-center, CF and right-center points", () => {
    const curved = sampleFence(340, 400, 200, 0, 144);
    const straight = sampleFence(340, 400, 200, 0, 144, "straight");
    expect(straight).toHaveLength(145);
    for (const i of [0, 36, 72, 108, 144]) {
      expect(straight[i].x).toBeCloseTo(curved[i].x, 6);
      expect(straight[i].y).toBeCloseTo(curved[i].y, 6);
    }
    for (let k = 0; k < 4; k++) {
      const a = straight[k * 36];
      const b = straight[(k + 1) * 36];
      for (let i = k * 36 + 1; i < (k + 1) * 36; i++) {
        const p = straight[i];
        const offLine = Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);
        expect(offLine).toBeLessThan(1e-6);
      }
    }
    // Between the corners a straight wall cuts inside the curve.
    expect(dist(straight[18])).toBeLessThan(dist(curved[18]) - 1);
    expect(dist(straight[90])).toBeLessThan(dist(curved[90]) - 1);
  });

  it("measures the reach along any angle to the wall that is drawn", () => {
    for (const [lf, cf, rf] of [[340, 400, 200], [270, 523, 400], [300, 250, 300]]) {
      expect(fenceReachAt(0, lf, cf, rf, "straight")).toBeCloseTo(cf, 6);
      expect(fenceReachAt(-Math.PI / 4, lf, cf, rf, "straight")).toBeCloseTo(lf, 6);
      expect(fenceReachAt(Math.PI / 4, lf, cf, rf, "straight")).toBeCloseTo(rf, 6);
      const wall = sampleFence(lf, cf, rf, 0, 144, "straight");
      for (const deg of [-44, -33, -22.5, -11, 0.5, 7, 19, 33, 44]) {
        const ang = (deg * Math.PI) / 180;
        const r = fenceReachAt(ang, lf, cf, rf, "straight");
        expect(distToPolyline({ x: r * Math.sin(ang), y: -r * Math.cos(ang) }, wall)).toBeLessThan(1e-6);
      }
      expect(fenceReachAt(0.3, lf, cf, rf)).toBe(fenceRadiusAt(0.3 / (Math.PI / 4), lf, cf, rf));
    }
  });

  it("keeps the curved wall as the default", () => {
    expect(computeParkGeometry(PUEBLO).fenceStyle).toBe("curved");
    expect(buildParkDrawing(PUEBLO).fenceLinePath).toBe(buildParkDrawing(PUEBLO, { fenceStyle: "curved" }).fenceLinePath);
    expect(buildParkDrawing(PUEBLO, { fenceStyle: "straight" }).fenceLinePath).not.toBe(buildParkDrawing(PUEBLO).fenceLinePath);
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
      for (const fenceStyle of STYLES) it(`${name}, ${fenceStyle} wall, at a ${width}px stage`, () => {
        const g = computeParkGeometry(cfg, { ...layoutForStageWidth(width), fenceStyle });
        expect(g.viewBox.x).toBe(width < 640 ? -300 : -382);
        expect(g.viewBox.width).toBe(width < 640 ? 600 : 764);
        const top = g.viewBox.y;
        const bottom = g.viewBox.y + g.viewBox.height;
        for (const p of g.wallOuterPts) {
          expect(p.x).toBeGreaterThanOrEqual(g.viewBox.x);
          expect(p.x).toBeLessThanOrEqual(-g.viewBox.x);
          expect(p.y).toBeGreaterThanOrEqual(top);
        }
        // 14 px of room below the dashed foul guide behind home.
        expect(bottom - (cfg.foulTerritoryLine + 10)).toBeGreaterThanOrEqual(14 / g.pxPerFt - 1e-9);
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

/** Subpaths of an "M x y L x y ..." path as point lists. */
function subpaths(d: string): Array<Array<{ x: number; y: number }>> {
  return d
    .split("M")
    .filter(Boolean)
    .map((part) =>
      part
        .split("L")
        .map((xy) => xy.trim().split(/\s+/).map(Number))
        .map(([x, y]) => ({ x, y })),
    );
}

const D = PROBABLE_DEFAULT;
const MATRIX: Array<[string, ParkConfig]> = [
  ["Pueblo", PUEBLO],
  ["default", D],
  ["Rollersville 402/523/331", { ...D, leftField: 402, centerField: 523, rightField: 331 }],
  ["CF shorter than lines", { ...D, leftField: 300, centerField: 250, rightField: 300 }],
  ["cramped, bases 120, foul 120", { ...D, leftField: 270, centerField: 250, rightField: 270, basepathLength: 120, foulTerritoryLine: 120 }],
  ["all max", { ...D, leftField: 402, centerField: 523, rightField: 410, wallHeight: 50, basepathLength: 120, foulTerritoryLine: 120 }],
  ["all min", { ...D, leftField: 270, centerField: 250, rightField: 200, wallHeight: 1, basepathLength: 60, foulTerritoryLine: 20 }],
  ["bases 60", { ...D, basepathLength: 60 }],
  ["bases 120", { ...D, basepathLength: 120 }],
  ["foul 20", { ...D, foulTerritoryLine: 20 }],
  ["foul 120", { ...D, foulTerritoryLine: 120 }],
];

describe("dashPolyline", () => {
  it("starts and ends on a dash, with every dash the same length", () => {
    const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 37 }];
    const dashes = subpaths(dashPolyline(pts, 4, 5));
    expect(dashes[0][0]).toEqual({ x: 0, y: 0 });
    expect(dashes[dashes.length - 1].at(-1)).toEqual({ x: 100, y: 37 });
    const lengths = dashes.map((ds) => ds.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - ds[i].x, p.y - ds[i].y), 0));
    for (const len of lengths) expect(len).toBeCloseTo(lengths[0], 0);
    expect(dashes.length).toBe(Math.round((137 + 5) / 9));
  });

  it("draws a line too short to dash as one solid piece", () => {
    expect(subpaths(dashPolyline([{ x: 0, y: 0 }, { x: 3, y: 0 }], 4, 5))).toHaveLength(1);
  });
});

describe("every line ends on something (full settings matrix, desktop and phone, customized and default)", () => {
  for (const width of [1120, 358]) {
    for (const [name, cfg] of MATRIX) {
      for (const isDefault of [false, true]) for (const fenceStyle of STYLES) it(`${name}${isDefault ? " (default)" : ""}, ${fenceStyle} wall, at a ${width}px stage`, () => {
        const opts = { ...layoutForStageWidth(width), isDefault, fenceStyle };
        const d = buildParkDrawing(cfg, opts);
        const g = d.geometry;
        const onLf = (p: { x: number; y: number }) => expect(Math.abs(p.x - p.y)).toBeLessThan(0.3);
        const onRf = (p: { x: number; y: number }) => expect(Math.abs(p.x + p.y)).toBeLessThan(0.3);

        // Outfield arc and infield grass line run from foul line to foul line.
        const arc = subpaths(d.outfieldArcPath);
        onLf(arc[0][0]);
        onRf(arc[arc.length - 1].at(-1)!);
        const infield = subpaths(d.infieldArcPath);
        onLf(infield[0][0]);
        onRf(infield[infield.length - 1].at(-1)!);

        // The outfield arc stays inside the wall that is drawn.
        for (const p of arc.flat()) {
          expect(Math.hypot(p.x, p.y)).toBeLessThan(fenceReachAt(Math.atan2(p.x, -p.y), g.lf, g.cf, g.rf, fenceStyle) - 1);
        }

        // Centre line starts at the home circle and finishes on the fence.
        const centre = subpaths(d.centreLinePath);
        expect(centre[0][0]).toEqual({ x: 0, y: -d.homeR });
        expect(centre[centre.length - 1].at(-1)!.y).toBeCloseTo(-g.cf, 1);

        // The foul guide ends on the connectors that run out from the stands corners at each pole.
        const guide = subpaths(d.foulGuidePath);
        const [lfConn, rfConn] = guide.slice(-2);
        const dashes = guide.slice(0, -2);
        expect(dashes[0][0]).toEqual(lfConn[1]);
        expect(dashes[dashes.length - 1].at(-1)).toEqual(rfConn[1]);
        expect(Math.abs(lfConn[1].x - lfConn[1].y) * Math.SQRT1_2).toBeCloseTo(cfg.foulTerritoryLine + 10, 0);
        expect(Math.abs(lfConn[0].x - lfConn[0].y) * Math.SQRT1_2).toBeCloseTo(cfg.foulTerritoryLine, 0);
        expect(-(lfConn[1].x + lfConn[1].y) * Math.SQRT1_2).toBeCloseTo(g.lf, 0);
        expect((rfConn[1].x - rfConn[1].y) * Math.SQRT1_2).toBeCloseTo(g.rf, 0);

        // Stands corners fit inside the frame (the widest stands the game allows fit at desktop width).
        if (width === 1120) expect(Math.abs(lfConn[0].x)).toBeLessThan(-g.viewBox.x);

        // Outfielder circles stay clear of every other line by their tick plus a gap.
        const arcPts = arc.flat();
        for (const c of d.outfieldCircles) {
          const ctr = { x: c.cx, y: c.cy };
          const need = c.r + c.tick;
          expect(distToPolyline(ctr, arcPts)).toBeGreaterThan(need);
          expect(distToPolyline(ctr, g.fencePts)).toBeGreaterThan(need);
          expect(Math.abs(Math.hypot(ctr.x, ctr.y - d.moundY) - d.infieldArcR)).toBeGreaterThan(need);
          expect(Math.abs(ctr.x - ctr.y) * Math.SQRT1_2).toBeGreaterThan(need);
          expect(Math.abs(ctr.x + ctr.y) * Math.SQRT1_2).toBeGreaterThan(need);
        }
      });
    }
  }
});

describe("frame decor", () => {
  it("draws a ruler only with its arc, and most parks get both", () => {
    let drawn = 0;
    for (const [, cfg] of MATRIX) {
      for (const width of [1120, 358]) {
        const n = buildParkDrawing(cfg, layoutForStageWidth(width)).decorPaths.length;
        expect([0, 2]).toContain(n);
        if (n === 2) drawn++;
      }
    }
    expect(drawn).toBeGreaterThanOrEqual(MATRIX.length);
  });

  it("leaves each ruler exactly at one of its ticks, with the arc's tick square to the arc", () => {
    for (const [, cfg] of MATRIX) {
      for (const width of [1120, 358]) {
      const d = buildParkDrawing(cfg, layoutForStageWidth(width));
      const g = d.geometry;
      if (d.decorPaths.length < 2) continue;
      const tickYs = [...d.decorPaths[0].matchAll(/M(-?[\d.]+) (-?[\d.]+)H/g)].map((m) => Number(m[2]));
      const arcStart = d.decorPaths[1].match(/^M(-?[\d.]+) (-?[\d.]+)A([\d.]+)/)!;
      const rulerX = -g.halfWidth + 18;
      expect(Number(arcStart[1])).toBeCloseTo(rulerX, 1);
      expect(tickYs).toContain(Number(arcStart[2]));

      // The tick on the left arc points at the arc's centre (radial = square to the curve).
      const tick = d.decorPaths[1].match(/A[^M]+M(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)/)!.slice(1).map(Number);
      const centre = { x: -g.halfWidth - 6, y: g.bottomY + 16 };
      const mid = { x: (tick[0] + tick[2]) / 2, y: (tick[1] + tick[3]) / 2 };
      const along = { x: tick[2] - tick[0], y: tick[3] - tick[1] };
      const radial = { x: mid.x - centre.x, y: mid.y - centre.y };
      const cross = (along.x * radial.y - along.y * radial.x) / (Math.hypot(along.x, along.y) * Math.hypot(radial.x, radial.y));
      expect(Math.abs(cross)).toBeLessThan(0.02);
      expect(Math.hypot(radial.x, radial.y)).toBeCloseTo(Number(arcStart[3]), 0);

      // The arc keeps 24 px clear of the dashed foul guide's line.
      const guideRise = (cfg.foulTerritoryLine + 10) * Math.SQRT2;
      const guideDist = (centre.y - centre.x - guideRise) * Math.SQRT1_2;
      expect(guideDist - Number(arcStart[3])).toBeGreaterThanOrEqual(24 / g.pxPerFt - 0.2);
      }
    }
  });
});

describe("each setting changes the drawing", () => {
  it("moves the bases and the infield grass line with the basepath length", () => {
    const short = buildParkDrawing({ ...D, basepathLength: 60 });
    const long = buildParkDrawing({ ...D, basepathLength: 120 });
    expect(short.basepathPath).toContain(`L0 ${-(Math.round(60 * Math.SQRT2 * 10) / 10)}`);
    expect(long.basepathPath).toContain(`L0 ${-(Math.round(120 * Math.SQRT2 * 10) / 10)}`);
    const reach = (b: number) => reachToCircle(Math.PI / 4, -0.672 * b, 1.056 * b);
    expect(subpaths(long.infieldArcPath)[0][0].x).toBeCloseTo(-reach(120) * Math.SQRT1_2, 0);
    expect(reach(120)).toBeGreaterThan(reach(60));
  });

  it("puts the stands foul-territory feet off each foul line", () => {
    for (const foul of [20, 60, 120]) {
      const d = buildParkDrawing({ ...D, foulTerritoryLine: foul });
      const stands = subpaths(d.foulStandsPath)[0];
      const corner = stands[1];
      expect(Math.abs(corner.x - corner.y) * Math.SQRT1_2).toBeCloseTo(foul, 0);
    }
  });

  it("dashes a default park's gold lines and keeps a customized park's solid", () => {
    expect(subpaths(buildParkDrawing(D, { isDefault: true }).fenceLinePath).length).toBeGreaterThan(10);
    expect(subpaths(buildParkDrawing(D).fenceLinePath)).toHaveLength(1);
  });
});
