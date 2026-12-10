/**
 * Debonair DIRT Diary: ballpark drawing geometry (port of the approved round-5 park.js).
 *
 * 1 SVG unit = 1 ft, home plate at (0, 0), straight-away CF is up (negative y).
 * Fixed horizontal scale: viewBox x = -382..+382 (room for the widest stands the game allows,
 * RF 410 + foul territory 120), or -300..+300 on stages under 640 px.
 * Per-park vertical crop: top = highest drawn point (outer wall or a distance chip) - 6 ft,
 * bottom = the dashed foul guide behind home (foul territory + 10 ft, at least 40) + 14 px.
 */
import type { ParkConfig } from "./ballpark";

export interface Point {
  x: number;
  y: number;
}

/** POP Plotter field colours (baseline at 50K lux). */
export const PARK_PALETTE = {
  ground: "#09131c",
  outfield: "#143e59",
  infield: "#0c2232",
  foul: "#0d1a26",
  wallFill: "#0f2a3d",
  gold: "#ffdc69",
  blue: "#4297e5",
  cream: "#feeab2",
} as const;

const LUX_LOW = {
  outfield: "#081621",
  infield: "#050e15",
  foul: "#060d14",
  wallFill: "#06111a",
  gold: "#c2a64e",
  blue: "#3173b0",
  cream: "#cbb98b",
} as const;

const LUX_HIGH = {
  outfield: "#1d5a80",
  infield: "#143852",
  foul: "#132739",
  wallFill: "#163d58",
} as const;

const SQRT1_2 = Math.SQRT1_2;
const SQRT2 = Math.SQRT2;
const DEG_TO_RAD = Math.PI / 180;

export const STAGE_MAX_WIDTH = 1120;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** One decimal, as the mockup writes path coordinates. */
export function fmt(n: number): number {
  return Math.round(n * 10) / 10;
}

export function fmtAlpha(n: number): number {
  return Math.round(clamp(n, 0, 1) * 1000) / 1000;
}

/** Whole numbers; 1,000 and up as K (50000 -> "50K"). */
export function formatLux(val: number): string {
  const n = Math.round(Number(val));
  if (Math.abs(n) < 1000) return n.toLocaleString("en-US");
  return `${Math.round(n / 1000)}K`;
}

export function surfaceSlug(name: string | null | undefined): string {
  return String(name || "grass").trim().toLowerCase().replace(/\s+/g, "-");
}

function parseHex(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function toHex(r: number, g: number, b: number): string {
  const part = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

export function mixHex(hexA: string, hexB: string, t: number): string {
  const k = clamp(t, 0, 1);
  if (k <= 0) return hexA;
  if (k >= 1) return hexB;
  const a = parseHex(hexA);
  const b = parseHex(hexB);
  return toHex(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
}

/** angleRad = 0 is straight-away CF. */
export function polarPoint(radiusFt: number, angleRad: number): Point {
  return { x: radiusFt * Math.sin(angleRad), y: -radiusFt * Math.cos(angleRad) };
}

/** u in [-1, 1]: -1 = LF line (-45 deg), 0 = CF, +1 = RF line (+45 deg). */
export function fenceRadiusAt(u: number, lf: number, cf: number, rf: number): number {
  const blend = 1 - Math.cos(u * Math.PI * 0.5);
  const target = u < 0 ? lf : rf;
  return cf + (target - cf) * blend;
}

/** Curved: one smooth wall. Straight: four straight sections (LF pole, left-center, CF, right-center, RF pole). */
export type FenceStyle = "curved" | "straight";

/** The five points both wall styles pass through: the poles, left-center, CF and right-center. */
export function fenceCorners(lf: number, cf: number, rf: number, extraFt: number): Point[] {
  return [-1, -0.5, 0, 0.5, 1].map((u) => polarPoint(Math.max(40, fenceRadiusAt(u, lf, cf, rf) + extraFt), u * (Math.PI / 4)));
}

export function sampleFence(lf: number, cf: number, rf: number, extraFt: number, steps = 72, style: FenceStyle = "curved"): Point[] {
  const pts: Point[] = [];
  if (style === "straight") {
    // Densely sampled so every consumer (fill, wall band, clearance checks) treats it like the curve.
    const corners = fenceCorners(lf, cf, rf, extraFt);
    const per = Math.max(1, Math.round(steps / 4));
    pts.push(corners[0]);
    for (let k = 0; k < 4; k++) for (let j = 1; j <= per; j++) pts.push(lerpPoint(corners[k], corners[k + 1], j / per));
    return pts;
  }
  for (let i = 0; i <= steps; i++) {
    const u = -1 + (2 * i) / steps;
    const r = Math.max(40, fenceRadiusAt(u, lf, cf, rf) + extraFt);
    pts.push(polarPoint(r, u * (Math.PI / 4)));
  }
  return pts;
}

/** Distance from home along angle `ang` (0 = straight-away CF) to the fence in the given style. */
export function fenceReachAt(ang: number, lf: number, cf: number, rf: number, style: FenceStyle = "curved"): number {
  const u = ang / (Math.PI / 4);
  if (style !== "straight") return fenceRadiusAt(u, lf, cf, rf);
  const c = fenceCorners(lf, cf, rf, 0);
  const k = clamp(Math.floor((u + 1) * 2), 0, 3);
  const a = c[k];
  const ex = c[k + 1].x - a.x;
  const ey = c[k + 1].y - a.y;
  const dx = Math.sin(ang);
  const dy = -Math.cos(ang);
  // Ray t * (dx, dy) meets the section a + s * (ex, ey): t = (a x e) / (d x e).
  return (a.x * ey - a.y * ex) / (dx * ey - dy * ex);
}

function ptsToLinePath(pts: Point[]): string {
  let out = "";
  for (let i = 0; i < pts.length; i++) out += `${i === 0 ? "M" : "L"}${fmt(pts[i].x)} ${fmt(pts[i].y)}`;
  return out;
}

export interface LightingColors {
  outfield: string;
  infield: string;
  foul: string;
  wallFill: string;
  gold: string;
  blue: string;
  cream: string;
  hatchScale: number;
  glowOpacity: number;
}

/** Exact POP colours at 50K lux; darker toward 500, brighter with a glow toward 100K. */
export function computeLightingColors(lighting: number): LightingColors {
  const tLow = lighting < 50000 ? clamp((50000 - lighting) / 49500, 0, 1) : 0;
  const tHigh = lighting > 50000 ? clamp((lighting - 50000) / 50000, 0, 1) : 0;
  const kLow = tLow > 0 ? Math.pow(tLow, 0.78) : 0;
  const kLineLow = tLow > 0 ? Math.pow(tLow, 0.85) : 0;
  const kHigh = tHigh > 0 ? Math.pow(tHigh, 0.88) : 0;
  const P = PARK_PALETTE;

  const fill = (key: keyof typeof LUX_HIGH) =>
    tLow > 0 ? mixHex(P[key], LUX_LOW[key], kLow) : tHigh > 0 ? mixHex(P[key], LUX_HIGH[key], kHigh) : P[key];

  return {
    outfield: fill("outfield"),
    infield: fill("infield"),
    foul: fill("foul"),
    wallFill: fill("wallFill"),
    gold: tLow > 0 ? mixHex(P.gold, LUX_LOW.gold, kLineLow) : P.gold,
    blue: tLow > 0 ? mixHex(P.blue, LUX_LOW.blue, kLineLow) : P.blue,
    cream: tLow > 0 ? mixHex(P.cream, LUX_LOW.cream, kLineLow) : P.cream,
    hatchScale: tLow > 0 ? 1 - 0.35 * kLow : 1,
    glowOpacity: tHigh > 0 ? 0.22 * kHigh : 0,
  };
}

export type ChipAlign = "center-above" | "right-middle" | "left-middle" | "left-above" | "right-above";

export interface DistanceChip {
  x: number;
  y: number;
  leftPct: number;
  topPct: number;
  align: ChipAlign;
  label: "LF" | "CF" | "RF";
  value: number;
}

export interface ParkLayoutOptions {
  isDefault?: boolean;
  /** 300 on narrow stages, otherwise 382. */
  halfWidth?: number;
  /** CSS px per foot at the current stage width. */
  pxPerFt?: number;
  /** Curved (default) or straight outfield wall. */
  fenceStyle?: FenceStyle;
}

/** Stage width -> the framing for it. */
export function layoutForStageWidth(stageWidth: number): { halfWidth: number; pxPerFt: number } {
  const halfWidth = stageWidth < 640 ? 300 : 382;
  return { halfWidth, pxPerFt: stageWidth / (halfWidth * 2) };
}

export function computeParkGeometry(config: Partial<ParkConfig> | null | undefined, opts: ParkLayoutOptions = {}) {
  const cfg = config ?? {};
  const surface = cfg.surface || "Grass";
  const lf = clamp(Math.round(Number(cfg.leftField) || 330), 150, 550);
  const cf = clamp(Math.round(Number(cfg.centerField) || 400), 150, 560);
  const rf = clamp(Math.round(Number(cfg.rightField) || 330), 150, 550);
  const wallHeight = clamp(Math.round(Number(cfg.wallHeight) || 8), 1, 50);
  const basepath = clamp(Math.round(Number(cfg.basepathLength) || 90), 60, 120);
  const foulFt = clamp(Math.round(Number(cfg.foulTerritoryLine) || 60), 20, 120);
  const lighting = clamp(Math.round(Number(cfg.lighting) || 50000), 500, 100000);
  const isDefault = Boolean(opts.isDefault);
  const fenceStyle: FenceStyle = opts.fenceStyle === "straight" ? "straight" : "curved";

  const halfWidth = opts.halfWidth === 300 ? 300 : 382;
  const viewW = halfWidth * 2;
  const pxPerFt =
    typeof opts.pxPerFt === "number" && opts.pxPerFt > 0.1 ? opts.pxPerFt : halfWidth <= 300 ? 340 / 600 : 1120 / 764;

  const wallBandFt = 2 + 0.24 * wallHeight;
  const fencePts = sampleFence(lf, cf, rf, 0, 144, fenceStyle);
  const wallOuterPts = sampleFence(lf, cf, rf, wallBandFt, 144, fenceStyle);
  const lastIdx = fencePts.length - 1;
  const lfPole = fencePts[0];
  const rfPole = fencePts[lastIdx];
  const lfWallOuter = wallOuterPts[0];
  const rfWallOuter = wallOuterPts[lastIdx];

  let minWallOuterY = wallOuterPts[0].y;
  for (const pt of wallOuterPts) if (pt.y < minWallOuterY) minWallOuterY = pt.y;

  // Distance chips keep a constant CSS size, so their footprint in feet depends on pxPerFt.
  const chipW = Math.min(130, 74 / pxPerFt);
  const chipH = Math.min(58, 30 / pxPerFt);

  type Anchor = { x: number; y: number; align: ChipAlign; topY: number };

  const cfAnchor: Anchor = {
    x: 0,
    y: -(cf + wallBandFt) - 6,
    align: "center-above",
    topY: -(cf + wallBandFt) - 6 - chipH,
  };

  function minWallYInXRange(xMin: number, xMax: number): number {
    let best = 0;
    let found = false;
    for (const pt of wallOuterPts) {
      if (pt.x >= xMin && pt.x <= xMax && (!found || pt.y < best)) {
        best = pt.y;
        found = true;
      }
    }
    return found ? best : -cf - wallBandFt;
  }

  // LF chip sits left of the LF pole, inside the wedge between the foul-line extension and the
  // stands edge (so neither line touches it); on narrow stages with a deep LF it lifts above the wall.
  const chipGap = Math.max(14, chipH / 2 + 6 / pxPerFt);
  let lfAnchor: Anchor;
  const lfIdealRightX = lfWallOuter.x - chipGap;
  if (lfIdealRightX - chipW >= -halfWidth + 6) {
    lfAnchor = { x: lfIdealRightX, y: lfPole.y, align: "right-middle", topY: lfPole.y - chipH * 0.5 };
  } else {
    const lfBoxLeft = -halfWidth + 8;
    const lfClearY = minWallYInXRange(lfBoxLeft - 4, lfBoxLeft + chipW + 6) - 8;
    lfAnchor = { x: lfBoxLeft, y: lfClearY, align: "left-above", topY: lfClearY - chipH };
  }

  let rfAnchor: Anchor;
  const rfIdealLeftX = rfWallOuter.x + chipGap;
  if (rfIdealLeftX + chipW <= halfWidth - 6) {
    rfAnchor = { x: rfIdealLeftX, y: rfPole.y, align: "left-middle", topY: rfPole.y - chipH * 0.5 };
  } else {
    const rfBoxRight = halfWidth - 8;
    const rfClearY = minWallYInXRange(rfBoxRight - chipW - 6, rfBoxRight + 4) - 8;
    rfAnchor = { x: rfBoxRight, y: rfClearY, align: "right-above", topY: rfClearY - chipH };
  }

  const highestY = Math.min(minWallOuterY, cfAnchor.topY, lfAnchor.topY, rfAnchor.topY);
  const topY = Math.floor(highestY - 6);
  const bottomY = Math.ceil(Math.max(foulFt + 10, 40) + 14 / pxPerFt);
  const viewH = bottomY - topY;

  const toChip = (a: Anchor, label: DistanceChip["label"], value: number): DistanceChip => ({
    x: fmt(a.x),
    y: fmt(a.y),
    leftPct: Number((((a.x + halfWidth) / viewW) * 100).toFixed(3)),
    topPct: Number((((a.y - topY) / viewH) * 100).toFixed(3)),
    align: a.align,
    label,
    value,
  });

  return {
    surface,
    slug: surfaceSlug(surface),
    lf,
    cf,
    rf,
    wallHeight,
    wallBandFt,
    basepath,
    foulFt,
    lighting,
    isDefault,
    fenceStyle,
    halfWidth,
    viewW,
    pxPerFt,
    topY,
    bottomY,
    viewH,
    fencePts,
    wallOuterPts,
    lfPole,
    rfPole,
    lfWallOuter,
    rfWallOuter,
    viewBox: { x: -halfWidth, y: topY, width: viewW, height: viewH },
    chips: { lf: toChip(lfAnchor, "LF", lf), cf: toChip(cfAnchor, "CF", cf), rf: toChip(rfAnchor, "RF", rf) },
  };
}

export type ParkGeometry = ReturnType<typeof computeParkGeometry>;

export interface OutfieldCircle {
  cx: number;
  cy: number;
  r: number;
  /** Half-length of the four edge ticks (0 on phones, where the circles are plain). */
  tick: number;
  /** Centre cross plus four ticks (top, right, bottom, left), each centred on the circle and square to it. */
  crossPath: string;
}

function lerpPoint(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** Points on a circle; angles in SVG terms (0 = +x, increasing clockwise on screen). */
export function arcPoints(cx: number, cy: number, r: number, fromRad: number, toRad: number, steps: number): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = fromRad + ((toRad - fromRad) * i) / steps;
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return pts;
}

/**
 * A dashed polyline drawn as separate solid subpaths. The dash and gap are stretched a little so
 * the line always starts and ends on a dash, so a dashed line never stops short of what it meets.
 */
export function dashPolyline(pts: Point[], dash: number, gap: number, closed = false): string {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const total = cum[cum.length - 1];
  if (!(total > 0)) return "";
  // A closed loop gets n equal dash+gap periods all the way round, so there is no seam.
  const n = Math.max(1, Math.round(closed ? total / (dash + gap) : (total + gap) / (dash + gap)));
  const scale = total / (n * dash + (closed ? n : n - 1) * gap);
  const d = dash * scale;
  const g = gap * scale;

  const pointAt = (s: number): Point => {
    for (let i = 1; i < pts.length; i++) {
      if (s <= cum[i] || i === pts.length - 1) {
        const len = cum[i] - cum[i - 1];
        return len > 0 ? lerpPoint(pts[i - 1], pts[i], clamp((s - cum[i - 1]) / len, 0, 1)) : pts[i];
      }
    }
    return pts[pts.length - 1];
  };

  let out = "";
  for (let j = 0; j < n; j++) {
    const s0 = j * (d + g);
    const s1 = j === n - 1 && !closed ? total : s0 + d;
    const p0 = pointAt(s0);
    out += `M${fmt(p0.x)} ${fmt(p0.y)}`;
    for (let i = 1; i < pts.length - 1; i++) if (cum[i] > s0 && cum[i] < s1) out += `L${fmt(pts[i].x)} ${fmt(pts[i].y)}`;
    const p1 = pointAt(s1);
    out += `L${fmt(p1.x)} ${fmt(p1.y)}`;
  }
  return out;
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  const t = len2 > 0 ? clamp(((p.x - a.x) * vx + (p.y - a.y) * vy) / len2, 0, 1) : 0;
  return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
}

export function distToPolyline(p: Point, pts: Point[]): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) best = Math.min(best, distToSegment(p, pts[i - 1], pts[i]));
  return best;
}

/** Distance from home, along angle `ang` (0 = straight-away CF), to a circle centred at (0, cy) with cy < 0. */
export function reachToCircle(ang: number, cy: number, r: number): number {
  const s = Math.sin(ang) * cy;
  return Math.cos(ang) * -cy + Math.sqrt(Math.max(0, r * r - s * s));
}

/** Dash patterns in CSS px (converted to feet at the stage's scale). */
const DASH = { guide: [4, 5], gold: [7, 5], minor: [5, 4] } as const;

/** Everything the SVG needs, as numbers and path strings. */
export function buildParkDrawing(config: Partial<ParkConfig> | null | undefined, opts: ParkLayoutOptions = {}) {
  const g = computeParkGeometry(config, opts);
  const colors = computeLightingColors(g.lighting);
  const { halfWidth, topY, bottomY, viewH, cf, lf, rf, foulFt, basepath, fencePts, wallOuterPts, isDefault } = g;
  const { lfPole, rfPole, lfWallOuter, rfWallOuter } = g;
  const lastIdx = fencePts.length - 1;
  const px = (n: number) => n / g.pxPerFt;
  const dashed = (pts: Point[], pattern: readonly [number, number]) => dashPolyline(pts, px(pattern[0]), px(pattern[1]));
  const line = (pts: Point[], pattern: readonly [number, number]) => (isDefault ? dashed(pts, pattern) : ptsToLinePath(pts));
  const tickHalf = px(5);

  const fairPath = `M0 0L${fmt(lfPole.x)} ${fmt(lfPole.y)}${ptsToLinePath(fencePts).replace(/^M[^L]+/, "")}L0 0Z`;

  let wallPoly = `${ptsToLinePath(fencePts)}L${fmt(wallOuterPts[lastIdx].x)} ${fmt(wallOuterPts[lastIdx].y)}`;
  for (let i = lastIdx - 1; i >= 0; i--) wallPoly += `L${fmt(wallOuterPts[i].x)} ${fmt(wallOuterPts[i].y)}`;
  wallPoly += "Z";
  const fenceLinePath = line(fencePts, DASH.gold);
  const wallOuterLinePath = ptsToLinePath(wallOuterPts);

  // Foul ground: foulFt out from both foul lines, joined behind home by an arc of radius foulFt.
  const d = foulFt * SQRT1_2;
  const foulBandPath =
    `M${fmt(lfPole.x)} ${fmt(lfPole.y)}` +
    `L${fmt(lfPole.x - d)} ${fmt(lfPole.y + d)}` +
    `L${fmt(-d)} ${fmt(d)}` +
    `A${fmt(foulFt)} ${fmt(foulFt)} 0 0 0 ${fmt(d)} ${fmt(d)}` +
    `L${fmt(rfPole.x + d)} ${fmt(rfPole.y + d)}` +
    `L${fmt(rfPole.x)} ${fmt(rfPole.y)}L0 0Z`;
  const standsPts: Point[] = [
    lfPole,
    { x: lfPole.x - d, y: lfPole.y + d },
    ...arcPoints(0, 0, foulFt, (3 * Math.PI) / 4, Math.PI / 4, 32),
    { x: rfPole.x + d, y: rfPole.y + d },
    rfPole,
  ];
  const foulStandsPath = line(standsPts, DASH.minor);

  // Dashed guide 10 ft outside the stands. Each end meets a short solid connector running out
  // from the stands corner, so the guide ends on a line and keeps clear of the distance chips.
  const guideFt = foulFt + 10;
  const gd = guideFt * SQRT1_2;
  const lfGuideEnd = { x: lfPole.x - gd, y: lfPole.y + gd };
  const rfGuideEnd = { x: rfPole.x + gd, y: rfPole.y + gd };
  const guidePts: Point[] = [lfGuideEnd, ...arcPoints(0, 0, guideFt, (3 * Math.PI) / 4, Math.PI / 4, 32), rfGuideEnd];
  const foulGuidePath =
    dashed(guidePts, DASH.guide) +
    `M${fmt(lfPole.x - d)} ${fmt(lfPole.y + d)}L${fmt(lfGuideEnd.x)} ${fmt(lfGuideEnd.y)}` +
    `M${fmt(rfPole.x + d)} ${fmt(rfPole.y + d)}L${fmt(rfGuideEnd.x)} ${fmt(rfGuideEnd.y)}`;

  // Infield scales with the basepath length.
  const step = basepath * SQRT1_2;
  const b1 = { x: step, y: -step };
  const b2 = { x: 0, y: -2 * step };
  const b3 = { x: -step, y: -step };
  const moundY = -0.672 * basepath;
  const moundR = 9;
  const infieldArcR = 1.056 * basepath;
  const infieldReach = (ang: number) => reachToCircle(ang, moundY, infieldArcR);

  // The infield grass line runs from foul line to foul line.
  const ifLf = polarPoint(infieldReach(-Math.PI / 4), -Math.PI / 4);
  const ifRf = polarPoint(infieldReach(Math.PI / 4), Math.PI / 4);
  const infieldArcPath = line(
    arcPoints(0, moundY, infieldArcR, Math.atan2(ifLf.y - moundY, ifLf.x), Math.atan2(ifRf.y - moundY, ifRf.x), 64),
    DASH.gold,
  );

  const baseHalfDiag = clamp(Math.max(3.5, 4 / g.pxPerFt), 3.5, 8);
  const diamondBag = (pt: Point) =>
    `M${fmt(pt.x)} ${fmt(pt.y - baseHalfDiag)}L${fmt(pt.x + baseHalfDiag)} ${fmt(pt.y)}` +
    `L${fmt(pt.x)} ${fmt(pt.y + baseHalfDiag)}L${fmt(pt.x - baseHalfDiag)} ${fmt(pt.y)}Z`;
  const basesPath = diamondBag(b1) + diamondBag(b2) + diamondBag(b3);
  const basepathPath = `M${fmt(b3.x)} ${fmt(b3.y)}L${fmt(b2.x)} ${fmt(b2.y)}L${fmt(b1.x)} ${fmt(b1.y)}`;

  const hp = clamp(Math.max(3.4, 3.8 / g.pxPerFt), 3.4, 6.2);
  const homePlatePath =
    `M0 ${fmt(hp * 0.96)}L${fmt(hp * 0.84)} ${fmt(hp * 0.1)}L${fmt(hp * 0.84)} ${fmt(-hp * 0.78)}` +
    `L${fmt(-hp * 0.84)} ${fmt(-hp * 0.78)}L${fmt(-hp * 0.84)} ${fmt(hp * 0.1)}Z`;
  const homeR = 13;
  const circleLine = (cy: number, r: number) =>
    isDefault ? dashPolyline(arcPoints(0, cy, r, -Math.PI / 2, 1.5 * Math.PI, 96), px(DASH.minor[0]), px(DASH.minor[1]), true) : "";
  // Batter's boxes sit over the foul lines (the chalk stops at the box); too small to read on phones.
  const batterBoxes = g.pxPerFt >= 1 ? [{ x: -8.2, y: -5, w: 4, h: 6 }, { x: 4.2, y: -5, w: 4, h: 6 }] : [];

  // Foul-line extensions past the fence to the frame edge.
  const extRadius = (Math.max(halfWidth, -topY) + 20) / SQRT1_2;
  const lfExtEnd = polarPoint(extRadius, -Math.PI / 4);
  const rfExtEnd = polarPoint(extRadius, Math.PI / 4);
  const foulExtPath =
    `M${fmt(lfPole.x)} ${fmt(lfPole.y)}L${fmt(lfExtEnd.x)} ${fmt(lfExtEnd.y)}` +
    `M${fmt(rfPole.x)} ${fmt(rfPole.y)}L${fmt(rfExtEnd.x)} ${fmt(rfExtEnd.y)}`;
  const wallEdgePath =
    wallOuterLinePath +
    `M${fmt(lfPole.x)} ${fmt(lfPole.y)}L${fmt(lfWallOuter.x)} ${fmt(lfWallOuter.y)}` +
    `M${fmt(rfPole.x)} ${fmt(rfPole.y)}L${fmt(rfWallOuter.x)} ${fmt(rfWallOuter.y)}`;
  const plateExit = hp * 0.78 * SQRT2;
  const foulLinesPath =
    line([polarPoint(plateExit, -Math.PI / 4), lfPole], DASH.gold) + line([polarPoint(plateExit, Math.PI / 4), rfPole], DASH.gold);

  // Outfield: a dashed arc from foul line to foul line, 68% of the way from the infield grass line
  // to the fence (whichever wall style is drawn), and the three outfielder circles between the grass line and that arc.
  const fenceAt = (ang: number) => fenceReachAt(ang, lf, cf, rf, g.fenceStyle);
  const arcRadiusAt = (ang: number) => {
    const inner = infieldReach(ang);
    return inner + 0.68 * (fenceAt(ang) - inner);
  };
  const arcPts: Point[] = [];
  for (let i = 0; i <= 72; i++) {
    const ang = -Math.PI / 4 + (Math.PI / 2) * (i / 72);
    arcPts.push(polarPoint(arcRadiusAt(ang), ang));
  }
  const outfieldArcPath = dashed(arcPts, DASH.guide);

  // Circles keep 12 px (8 on phones) between their ticks and any other line, so nothing reads as
  // a near miss; phones drop the edge ticks.
  const circTick = g.pxPerFt >= 1 ? px(4) : 0;
  const clearFt = px(g.pxPerFt >= 1 ? 12 : 8) + circTick;
  const minCircleR = Math.max(12, px(8));
  const outfieldCircles: OutfieldCircle[] = [];
  for (const deg of [-28, 0, 28]) {
    const ang = deg * DEG_TO_RAD;
    const inner = infieldReach(ang);
    const arcR = arcRadiusAt(ang);
    const r = Math.min(26, (arcR - inner - 2 * clearFt) / 2);
    if (r < minCircleR) continue;
    const dist = clamp(inner + 0.55 * (fenceAt(ang) - inner), inner + clearFt + r, arcR - clearFt - r);
    const ctr = polarPoint(dist, ang);
    // Keep the circle and its ticks clear of every line around it, not just along its own angle.
    const room = Math.min(
      distToPolyline(ctr, arcPts),
      distToPolyline(ctr, fencePts),
      Math.abs(Math.hypot(ctr.x, ctr.y - moundY) - infieldArcR),
      Math.abs(ctr.x - ctr.y) * SQRT1_2,
      Math.abs(ctr.x + ctr.y) * SQRT1_2,
    );
    const rr = Math.min(r, room - clearFt);
    if (rr < minCircleR) continue;
    const cross = px(4);
    const tick = Math.min(circTick, rr * 0.4);
    const h = (x: number, y: number, half: number) => `M${fmt(x - half)} ${fmt(y)}H${fmt(x + half)}`;
    const v = (x: number, y: number, half: number) => `M${fmt(x)} ${fmt(y - half)}V${fmt(y + half)}`;
    let crossPath = h(ctr.x, ctr.y, cross) + v(ctr.x, ctr.y, cross);
    if (tick > 0) {
      crossPath += v(ctr.x, ctr.y - rr, tick) + h(ctr.x + rr, ctr.y, tick) + v(ctr.x, ctr.y + rr, tick) + h(ctr.x - rr, ctr.y, tick);
    }
    outfieldCircles.push({ cx: fmt(ctr.x), cy: fmt(ctr.y), r: fmt(rr), tick, crossPath });
  }

  // Centre line: home circle to mound, mound to the CF circle's inner tick, its outer tick to the fence.
  const cfCircle = outfieldCircles.find((c) => c.cx === 0);
  const centreStops: Array<[number, number]> = [[homeR, -moundY - moundR]];
  if (cfCircle) {
    const dist = -cfCircle.cy;
    centreStops.push([-moundY + moundR, dist - cfCircle.r - cfCircle.tick], [dist + cfCircle.r + cfCircle.tick, cf]);
  } else {
    centreStops.push([-moundY + moundR, cf]);
  }
  const centreLinePath = centreStops
    .filter(([a, b]) => b - a > 1)
    .map(([a, b]) => dashed([{ x: 0, y: -a }, { x: 0, y: -b }], DASH.guide))
    .join("");

  // Faint frame decor: two rulers with end caps and a quarter arc leaving each ruler exactly at a
  // tick (radial tick on the arc). The ruler stops above the bottom-left chip; everything keeps
  // clear of the foul guide. If no arc fits the frame, no decor is drawn at all.
  const decorPaths: string[] = [];
  const rulerX = -halfWidth + 18;
  const decorClear = px(24);
  const guideRise = guideFt * SQRT2;
  // The surface chip overlays the bottom-left corner once the stage is wide (phones show it below).
  const chipOverlays = g.pxPerFt * g.viewW > 520;
  const rulerTop = Math.max(topY + viewH * 0.52, rulerX + guideRise + decorClear * SQRT2);
  let rulerBot = bottomY - (chipOverlays ? px(64) : px(16));
  const cx = -halfWidth - 6;
  const cy = bottomY + 16;
  const dx = rulerX - cx;
  const guideDist = (cy - cx - guideRise) / SQRT2;
  const maxR = Math.min(halfWidth <= 300 ? 116 : 160, guideDist - decorClear);
  const minR = 6 + (chipOverlays ? px(isDefault ? 190 : 130) : px(20));
  const minGap = px(28);
  if (rulerBot - rulerTop >= 2 * minGap && maxR >= minR) {
    const targetYs = rulerTop + (rulerBot - rulerTop) * 0.68;
    const R = clamp(Math.hypot(dx, cy - targetYs), minR, maxR);
    const ys = cy - Math.sqrt(R * R - dx * dx);
    if (ys >= rulerTop + minGap && ys <= rulerBot) {
      if (ys > rulerBot - px(12)) rulerBot = ys;
      const marks = [rulerTop, ys];
      if (ys - rulerTop >= 2 * minGap) marks.push((rulerTop + ys) / 2);
      if (rulerBot > ys) marks.push(rulerBot);
      let ruler = "";
      for (const x of [rulerX, -rulerX]) {
        ruler += `M${fmt(x)} ${fmt(rulerTop)}V${fmt(rulerBot)}`;
        for (const y of marks) ruler += `M${fmt(x - tickHalf)} ${fmt(y)}H${fmt(x + tickHalf)}`;
      }
      decorPaths.push(ruler);

      const exitY = bottomY + 2;
      const endX = cx + Math.sqrt(R * R - (cy - exitY) * (cy - exitY));
      const a0 = Math.atan2(ys - cy, dx);
      const a1 = Math.atan2(exitY - cy, endX - cx);
      const am = a0 + (a1 - a0) * 0.6;
      const u = { x: Math.cos(am), y: Math.sin(am) };
      const t = { x: cx + R * u.x, y: cy + R * u.y };
      const tick = (sx: number) =>
        `M${fmt(sx * (t.x - u.x * tickHalf))} ${fmt(t.y - u.y * tickHalf)}L${fmt(sx * (t.x + u.x * tickHalf))} ${fmt(t.y + u.y * tickHalf)}`;
      decorPaths.push(
        `M${fmt(rulerX)} ${fmt(ys)}A${fmt(R)} ${fmt(R)} 0 0 1 ${fmt(endX)} ${fmt(exitY)}` +
          tick(1) +
          `M${fmt(-rulerX)} ${fmt(ys)}A${fmt(R)} ${fmt(R)} 0 0 0 ${fmt(-endX)} ${fmt(exitY)}` +
          tick(-1),
      );
    }
  }

  const glow =
    colors.glowOpacity > 0.005 ? { cy: fmt(-cf * 0.45), r: fmt(Math.max(cf, lf, rf) * 0.86) } : null;

  return {
    geometry: g,
    colors,
    fairPath,
    wallPoly,
    fenceLinePath,
    foulBandPath,
    foulStandsPath,
    foulGuidePath,
    foulExtPath,
    wallEdgePath,
    foulLinesPath,
    basepathPath,
    basesPath,
    homePlatePath,
    homeR,
    /** Dashed outlines for a default park's home and mound circles (empty when the circles are solid). */
    homeCircleDash: circleLine(0, homeR),
    moundCircleDash: circleLine(fmt(moundY), moundR),
    batterBoxes,
    moundY: fmt(moundY),
    moundR,
    infieldArcR: fmt(infieldArcR),
    infieldArcPath,
    outfieldCircles,
    outfieldArcPath,
    centreLinePath,
    decorPaths,
    glow,
    ofHatchOpacity: fmtAlpha((g.isDefault ? 0.28 : 0.4) * colors.hatchScale),
    ifHatchOpacity: fmtAlpha((g.isDefault ? 0.14 : 0.2) * colors.hatchScale),
  };
}

export type ParkDrawing = ReturnType<typeof buildParkDrawing>;
