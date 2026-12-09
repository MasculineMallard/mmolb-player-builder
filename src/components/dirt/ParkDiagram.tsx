"use client";

import { useEffect, useRef, useState } from "react";
import type { ParkConfig } from "@/lib/ballpark";
import {
  PARK_PALETTE,
  STAGE_MAX_WIDTH,
  buildParkDrawing,
  fmtAlpha,
  formatLux,
  layoutForStageWidth,
  type DistanceChip,
} from "@/lib/park-geometry";
import { HatchPattern, useSvgId } from "./SurfaceHatch";
import s from "./dirt-diary.module.css";

const NS = "non-scaling-stroke" as const;

export interface ParkDiagramProps {
  /** The park to draw (the probable default when `isDefault`). */
  config: ParkConfig;
  /** True when the team never customized its park. */
  isDefault: boolean;
}

function Chip({ chip }: { chip: DistanceChip }) {
  return (
    <div
      className={`${s["park-chip"]} ${s["park-chip-dist"]} ${s[`is-${chip.align}`]}`}
      style={{ left: `${chip.leftPct}%`, top: `${chip.topPct}%` }}
      aria-hidden="true"
      data-chip={chip.label}
    >
      <span className={s["park-chip-label"]}>{chip.label}</span>
      <span className={s["park-chip-val"]}>{chip.value}</span>
    </div>
  );
}

/** The ballpark at one fixed game-wide scale, in POP's Plotter field style. */
export function ParkDiagram({ config, isDefault }: ParkDiagramProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageWidth, setStageWidth] = useState(0);
  const prefix = useSvgId("dirt-park");

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      if (w > 0) setStageWidth((prev) => (Math.abs(w - prev) >= 8 ? w : prev));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { halfWidth, pxPerFt } = layoutForStageWidth(stageWidth > 0 ? stageWidth : STAGE_MAX_WIDTH);
  const d = buildParkDrawing(config, { isDefault, halfWidth, pxPerFt });
  const g = d.geometry;
  const c = d.colors;
  const { viewBox: vb } = g;

  const fairClip = `${prefix}-fair`;
  const stadiumClip = `${prefix}-stadium`;
  const patId = `${prefix}-hatch`;
  const glowId = `${prefix}-glow`;
  const goldDash = isDefault ? { strokeDasharray: "7 5", opacity: 0.58 } : {};
  const goldMinor = isDefault ? { strokeDasharray: "5 4", opacity: 0.58 } : {};

  const label =
    `Ballpark diagram: ${g.surface}, LF ${g.lf} ft, CF ${g.cf} ft, RF ${g.rf} ft, wall ${g.wallHeight} ft, ` +
    `basepaths ${g.basepath} ft, foul territory ${g.foulFt} ft, lighting ${formatLux(g.lighting)} lux`;

  return (
    <div className={s["park-stage-shell"]}>
      <div ref={stageRef} className={s["park-stage"]} data-testid="park-stage" data-default={isDefault ? "true" : "false"}>
        <div className={s["park-canvas"]}>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox={`${vb.x} ${vb.y} ${vb.width} ${vb.height}`}
            role="img"
            aria-label={label}
          >
            <defs>
              <clipPath id={fairClip}>
                <path d={d.fairPath} />
              </clipPath>
              <clipPath id={stadiumClip}>
                <path d={d.fairPath} />
                <path d={d.foulBandPath} />
                <path d={d.wallPoly} />
              </clipPath>
              <HatchPattern surface={g.surface} id={patId} />
              {d.glow && (
                <radialGradient id={glowId} gradientUnits="userSpaceOnUse" cx="0" cy={d.glow.cy} r={d.glow.r}>
                  <stop offset="0%" stopColor="#d8f0ff" stopOpacity={fmtAlpha(c.glowOpacity)} />
                  <stop offset="55%" stopColor="#7ec8ff" stopOpacity={fmtAlpha(c.glowOpacity * 0.45)} />
                  <stop offset="100%" stopColor="#7ec8ff" stopOpacity="0" />
                </radialGradient>
              )}
            </defs>

            {/* Ground outside the stadium (constant regardless of lux) */}
            <rect x={vb.x} y={vb.y} width={vb.width} height={vb.height} fill={PARK_PALETTE.ground} />

            {/* Faint blueprint frame decor */}
            {d.decorPaths.length > 0 && (
              <g opacity="0.45">
                {d.decorPaths.map((p, i) => (
                  <path key={i} d={p} fill="none" stroke={PARK_PALETTE.blue} strokeWidth="1.1" vectorEffect={NS} />
                ))}
              </g>
            )}

            <path d={d.foulBandPath} fill={c.foul} />

            <g clipPath={`url(#${fairClip})`}>
              <path d={d.fairPath} fill={c.outfield} />
              <rect x={vb.x} y={vb.y} width={vb.width} height={vb.height} fill={`url(#${patId})`} opacity={d.ofHatchOpacity} />
              <circle cx="0" cy={d.moundY} r={d.infieldArcR} fill={c.infield} />
              <circle cx="0" cy={d.moundY} r={d.infieldArcR} fill={`url(#${patId})`} opacity={d.ifHatchOpacity} />
            </g>

            <path d={d.wallPoly} fill={c.wallFill} />

            {d.glow && (
              <g clipPath={`url(#${stadiumClip})`} pointerEvents="none">
                <rect x={vb.x} y={vb.y} width={vb.width} height={vb.height} fill={`url(#${glowId})`} />
              </g>
            )}

            <path d={d.foulGuidePath} fill="none" stroke={c.blue} strokeWidth="1" strokeDasharray="4 5" opacity="0.38" vectorEffect={NS} />
            <path
              d={d.foulStandsPath}
              fill="none"
              stroke={c.blue}
              strokeWidth="1.2"
              opacity={isDefault ? 0.52 : 0.8}
              strokeDasharray={isDefault ? "5 4" : undefined}
              vectorEffect={NS}
            />
            <path d={d.foulExtPath} fill="none" stroke={c.blue} strokeWidth="1.2" opacity="0.82" vectorEffect={NS} />
            <path d={d.wallEdgePath} fill="none" stroke={c.blue} strokeWidth="1.2" opacity={isDefault ? 0.48 : 0.82} vectorEffect={NS} />

            <g clipPath={`url(#${fairClip})`}>
              <line x1="0" y1="0" x2="0" y2={-g.cf} stroke={c.blue} strokeWidth="1" strokeDasharray="4 5" opacity="0.38" vectorEffect={NS} />
              <path d={d.outfieldArcPath} fill="none" stroke={c.blue} strokeWidth="1" strokeDasharray="4 5" opacity="0.58" vectorEffect={NS} />
              <path d={d.outfieldArcTicks} fill="none" stroke={c.blue} strokeWidth="1.1" opacity="0.65" vectorEffect={NS} />
              {d.outfieldCircles.map((oc, i) => (
                <g key={i}>
                  <circle cx={oc.cx} cy={oc.cy} r={oc.r} fill="none" stroke={c.blue} strokeWidth="1.15" opacity="0.72" vectorEffect={NS} />
                  <path d={oc.crossPath} fill="none" stroke={c.blue} strokeWidth="1.1" opacity="0.72" vectorEffect={NS} />
                </g>
              ))}
              <circle cx="0" cy={d.moundY} r={d.infieldArcR} fill="none" stroke={c.gold} strokeWidth="1.5" {...goldDash} vectorEffect={NS} />
            </g>

            <path d={d.basepathPath} fill="none" stroke={c.blue} strokeWidth="1.2" opacity={isDefault ? 0.58 : 0.9} vectorEffect={NS} />

            <circle cx="0" cy="0" r="13" fill={c.infield} stroke={c.gold} strokeWidth="1.3" {...goldMinor} vectorEffect={NS} />
            <path d="M-10.6 0A10.6 10.6 0 0 1 10.6 0" fill="none" stroke={c.blue} strokeWidth="1" opacity="0.55" vectorEffect={NS} />
            <path d="M-16 0A16 16 0 0 1 16 0" fill="none" stroke={c.blue} strokeWidth="1" strokeDasharray="3.5 3.5" opacity="0.7" vectorEffect={NS} />
            <g fill={PARK_PALETTE.ground} fillOpacity="0.7" stroke={c.blue} strokeWidth="1.1" vectorEffect={NS}>
              <rect x="-8.2" y="-3" width="4" height="6" />
              <rect x="4.2" y="-3" width="4" height="6" />
            </g>

            <path d={d.foulLinesPath} fill="none" stroke={c.gold} strokeWidth="1.9" strokeLinecap="round" {...goldDash} vectorEffect={NS} data-testid="foul-lines" />
            <path d={d.fenceLinePath} fill="none" stroke={c.gold} strokeWidth="1.9" strokeLinecap="round" {...goldDash} vectorEffect={NS} data-testid="fence-line" />

            <circle cx="0" cy={d.moundY} r={d.moundR} fill={c.infield} stroke={c.gold} strokeWidth="1.4" {...goldMinor} vectorEffect={NS} />
            <rect x="-2.6" y={Math.round((d.moundY - 0.9) * 10) / 10} width="5.2" height="1.8" rx="0.6" fill={c.cream} />

            <path d={d.basesPath} fill={c.cream} stroke={c.gold} strokeWidth="1" vectorEffect={NS} />
            <path d={d.homePlatePath} fill={c.cream} stroke={c.gold} strokeWidth="1" vectorEffect={NS} />
          </svg>
          <Chip chip={g.chips.lf} />
          <Chip chip={g.chips.cf} />
          <Chip chip={g.chips.rf} />
        </div>
        {isDefault ? (
          <div className={`${s["park-chip"]} ${s["park-chip-surface"]} ${s["is-default"]}`}>
            <span className={s["park-surface-name"]}>Probable default park</span>
          </div>
        ) : (
          <div className={`${s["park-chip"]} ${s["park-chip-surface"]}`}>
            <span className={s["park-surface-kicker"]}>Surface</span>
            <span className={s["park-surface-name"]}>{g.surface}</span>
          </div>
        )}
      </div>
    </div>
  );
}
