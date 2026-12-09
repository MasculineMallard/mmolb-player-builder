/**
 * Debonair DIRT Diary: ballpark drawing geometry (port of the approved round-5 park.js).
 *
 * 1 SVG unit = 1 ft, home plate at (0, 0), straight-away CF is up (negative y).
 * Fixed horizontal scale: viewBox x = -372..+372, or -300..+300 on stages under 640 px.
 * Per-park vertical crop: top = highest drawn point (outer wall or a distance chip) - 6 ft,
 * bottom = max(foul territory, 30) + 12 ft below home.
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

export function sampleFence(lf: number, cf: number, rf: number, extraFt: number, steps = 72): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = -1 + (2 * i) / steps;
    const r = Math.max(40, fenceRadiusAt(u, lf, cf, rf) + extraFt);
    pts.push(polarPoint(r, u * (Math.PI / 4)));
  }
  return pts;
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
  /** 300 on narrow stages, otherwise 372. */
  halfWidth?: number;
  /** CSS px per foot at the current stage width. */
  pxPerFt?: number;
}

/** Stage width -> the framing the mockup used for it. */
export function layoutForStageWidth(stageWidth: number): { halfWidth: number; pxPerFt: number } {
  const halfWidth = stageWidth < 640 ? 300 : 372;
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

  const halfWidth = opts.halfWidth === 300 ? 300 : 372;
  const viewW = halfWidth * 2;
  const pxPerFt =
    typeof opts.pxPerFt === "number" && opts.pxPerFt > 0.1 ? opts.pxPerFt : halfWidth <= 300 ? 340 / 600 : 1120 / 744;

  const wallBandFt = 2 + 0.24 * wallHeight;
  const fencePts = sampleFence(lf, cf, rf, 0, 72);
  const wallOuterPts = sampleFence(lf, cf, rf, wallBandFt, 72);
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

  // LF chip sits left of the LF pole; on narrow stages with a deep LF it lifts above the wall.
  let lfAnchor: Anchor;
  const lfIdealRightX = lfWallOuter.x - 14;
  if (lfIdealRightX - chipW >= -halfWidth + 6) {
    lfAnchor = { x: lfIdealRightX, y: lfPole.y, align: "right-middle", topY: lfPole.y - chipH * 0.5 };
  } else {
    const lfBoxLeft = -halfWidth + 8;
    const lfClearY = minWallYInXRange(lfBoxLeft - 4, lfBoxLeft + chipW + 6) - 8;
    lfAnchor = { x: lfBoxLeft, y: lfClearY, align: "left-above", topY: lfClearY - chipH };
  }

  let rfAnchor: Anchor;
  const rfIdealLeftX = rfWallOuter.x + 14;
  if (rfIdealLeftX + chipW <= halfWidth - 6) {
    rfAnchor = { x: rfIdealLeftX, y: rfPole.y, align: "left-middle", topY: rfPole.y - chipH * 0.5 };
  } else {
    const rfBoxRight = halfWidth - 8;
    const rfClearY = minWallYInXRange(rfBoxRight - chipW - 6, rfBoxRight + 4) - 8;
    rfAnchor = { x: rfBoxRight, y: rfClearY, align: "right-above", topY: rfClearY - chipH };
  }

  const highestY = Math.min(minWallOuterY, cfAnchor.topY, lfAnchor.topY, rfAnchor.topY);
  const topY = Math.floor(highestY - 6);
  const bottomY = Math.ceil(Math.max(foulFt, 30) + 12);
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
  crossPath: string;
}

/** Everything the SVG needs, as numbers and path strings (same maths as the mockup's drawPark). */
export function buildParkDrawing(config: Partial<ParkConfig> | null | undefined, opts: ParkLayoutOptions = {}) {
  const g = computeParkGeometry(config, opts);
  const colors = computeLightingColors(g.lighting);
  const { halfWidth, topY, bottomY, viewH, cf, lf, rf, foulFt, basepath, fencePts, wallOuterPts } = g;
  const { lfPole, rfPole, lfWallOuter, rfWallOuter } = g;
  const lastIdx = fencePts.length - 1;

  const fairPath = `M0 0L${fmt(lfPole.x)} ${fmt(lfPole.y)}${ptsToLinePath(fencePts).replace(/^M[^L]+/, "")}L0 0Z`;

  let wallPoly = `${ptsToLinePath(fencePts)}L${fmt(wallOuterPts[lastIdx].x)} ${fmt(wallOuterPts[lastIdx].y)}`;
  for (let i = lastIdx - 1; i >= 0; i--) wallPoly += `L${fmt(wallOuterPts[i].x)} ${fmt(wallOuterPts[i].y)}`;
  wallPoly += "Z";
  const fenceLinePath = ptsToLinePath(fencePts);
  const wallOuterLinePath = ptsToLinePath(wallOuterPts);

  // Foul ground: foulFt out from both foul lines, joined behind home by an arc of radius foulFt.
  const d = foulFt * SQRT1_2;
  const standsCore =
    `M${fmt(lfPole.x)} ${fmt(lfPole.y)}` +
    `L${fmt(lfPole.x - d)} ${fmt(lfPole.y + d)}` +
    `L${fmt(-d)} ${fmt(d)}` +
    `A${fmt(foulFt)} ${fmt(foulFt)} 0 0 0 ${fmt(d)} ${fmt(d)}` +
    `L${fmt(rfPole.x + d)} ${fmt(rfPole.y + d)}` +
    `L${fmt(rfPole.x)} ${fmt(rfPole.y)}`;
  const foulBandPath = `${standsCore}L0 0Z`;
  const foulStandsPath = standsCore;

  const guideFt = foulFt + 10;
  const gd = guideFt * SQRT1_2;
  const foulGuidePath =
    `M${fmt(lfPole.x - gd)} ${fmt(lfPole.y + gd)}` +
    `L${fmt(-gd)} ${fmt(gd)}` +
    `A${fmt(guideFt)} ${fmt(guideFt)} 0 0 0 ${fmt(gd)} ${fmt(gd)}` +
    `L${fmt(rfPole.x + gd)} ${fmt(rfPole.y + gd)}`;

  // Infield scales with the basepath length.
  const step = basepath * SQRT1_2;
  const b1 = { x: step, y: -step };
  const b2 = { x: 0, y: -2 * step };
  const b3 = { x: -step, y: -step };
  const moundY = -0.672 * basepath;
  const moundR = 9;
  const infieldArcR = 1.056 * basepath;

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
  const foulLinesPath = `M0 0L${fmt(lfPole.x)} ${fmt(lfPole.y)}M0 0L${fmt(rfPole.x)} ${fmt(rfPole.y)}`;

  // POP outfield position circles at -28/0/+28 deg, 72% of fence radius.
  const outfieldCircles: OutfieldCircle[] = [-28, 0, 28].map((deg) => {
    const ctr = polarPoint(0.72 * fenceRadiusAt(deg / 45, lf, cf, rf), deg * DEG_TO_RAD);
    const cx = fmt(ctr.x);
    const cy = fmt(ctr.y);
    const r = 26;
    const cross = 3.8;
    const tick = 4.5;
    const crossPath =
      `M${fmt(ctr.x - cross)} ${cy}H${fmt(ctr.x + cross)}` +
      `M${cx} ${fmt(ctr.y - cross)}V${fmt(ctr.y + cross)}` +
      `M${cx} ${fmt(ctr.y - r)}V${fmt(ctr.y - r - tick)}` +
      `M${fmt(ctr.x + r)} ${cy}H${fmt(ctr.x + r + tick)}` +
      `M${cx} ${fmt(ctr.y + r)}V${fmt(ctr.y + r + tick)}` +
      `M${fmt(ctr.x - r)} ${cy}H${fmt(ctr.x - r - tick)}`;
    return { cx, cy, r, crossPath };
  });

  const arcPts: Point[] = [];
  for (let i = 0; i <= 48; i++) {
    const deg = -40 + (80 * i) / 48;
    arcPts.push(polarPoint(0.8 * fenceRadiusAt(deg / 45, lf, cf, rf), deg * DEG_TO_RAD));
  }
  const outfieldArcPath = ptsToLinePath(arcPts);
  let outfieldArcTicks = "";
  for (const deg of [-40, 40]) {
    const base = 0.8 * fenceRadiusAt(deg / 45, lf, cf, rf);
    const p1 = polarPoint(base - 3.5, deg * DEG_TO_RAD);
    const p2 = polarPoint(base + 3.5, deg * DEG_TO_RAD);
    outfieldArcTicks += `M${fmt(p1.x)} ${fmt(p1.y)}L${fmt(p2.x)} ${fmt(p2.y)}`;
  }

  // Faint frame decor (rulers + bottom corner arcs), kept clear of fair and foul ground.
  const decorPaths: string[] = [];
  const rulerInset = 18;
  const safeDiag = (foulFt + 18) * SQRT2;
  const leftRulerX = -halfWidth + rulerInset;
  const rightRulerX = halfWidth - rulerInset;
  const rulerTop = Math.max(topY + viewH * 0.52, leftRulerX + safeDiag);
  const rulerBot = bottomY - 10;
  if (rulerBot - rulerTop >= 48) {
    const span = rulerBot - rulerTop;
    const ticks = [rulerTop + span * 0.18, rulerTop + span * 0.5, rulerTop + span * 0.84];
    const tk = 5;
    let ruler = "";
    for (const x of [leftRulerX, rightRulerX]) {
      ruler += `M${fmt(x)} ${fmt(rulerTop)}V${fmt(rulerBot)}`;
      for (const t of ticks) ruler += `M${fmt(x - tk)} ${fmt(t)}H${fmt(x + tk)}`;
    }
    decorPaths.push(ruler);

    const arcCxL = -halfWidth - 6;
    const arcCy = bottomY + 16;
    const distToSafe = (arcCy - arcCxL - safeDiag) / SQRT2;
    const maxCornerR = Math.min(halfWidth <= 300 ? 116 : 148, distToSafe - 14, arcCy - (rulerTop + 14));
    const arcStartXOffset = leftRulerX + 5 - arcCxL;
    if (maxCornerR >= 55 && maxCornerR > arcStartXOffset + 12) {
      const arcStartY = arcCy - Math.sqrt(maxCornerR * maxCornerR - arcStartXOffset * arcStartXOffset);
      const dyBottom = arcCy - bottomY;
      const arcEndXOff = Math.sqrt(maxCornerR * maxCornerR - dyBottom * dyBottom);
      const lxStart = leftRulerX + 5;
      const lxEnd = arcCxL + arcEndXOff;
      const tickY = bottomY - Math.min(34, (bottomY - arcStartY) * 0.28);
      const dyTick = arcCy - tickY;
      const lTickX = arcCxL + Math.sqrt(Math.max(0, maxCornerR * maxCornerR - dyTick * dyTick));
      decorPaths.push(
        `M${fmt(lxStart)} ${fmt(arcStartY)}A${fmt(maxCornerR)} ${fmt(maxCornerR)} 0 0 1 ${fmt(lxEnd)} ${fmt(bottomY)}` +
          `M${fmt(lTickX - 4.5)} ${fmt(tickY)}H${fmt(lTickX + 4.5)}` +
          `M${fmt(-lxStart)} ${fmt(arcStartY)}A${fmt(maxCornerR)} ${fmt(maxCornerR)} 0 0 0 ${fmt(-lxEnd)} ${fmt(bottomY)}` +
          `M${fmt(-lTickX - 4.5)} ${fmt(tickY)}H${fmt(-lTickX + 4.5)}`,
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
    moundY: fmt(moundY),
    moundR,
    infieldArcR: fmt(infieldArcR),
    outfieldCircles,
    outfieldArcPath,
    outfieldArcTicks,
    decorPaths,
    glow,
    ofHatchOpacity: fmtAlpha((g.isDefault ? 0.28 : 0.4) * colors.hatchScale),
    ifHatchOpacity: fmtAlpha((g.isDefault ? 0.14 : 0.2) * colors.hatchScale),
  };
}

export type ParkDrawing = ReturnType<typeof buildParkDrawing>;
