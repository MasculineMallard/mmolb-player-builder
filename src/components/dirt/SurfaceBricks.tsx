import type { RankedSurface } from "@/lib/ballpark";
import { PARK_PALETTE } from "@/lib/park-geometry";
import { HatchPattern, useSvgId } from "./SurfaceHatch";
import s from "./dirt-diary.module.css";

const BRICK_W = 40;
const BRICK_H = 24;
/** Hatch drawn at 1.25 px per pattern unit, close to the field's own scale, so sparse textures still read. */
const VB_W = BRICK_W / 1.25;
const VB_H = BRICK_H / 1.25;

/** One park as a small tile drawn in its surface's blueprint hatch. */
function Brick({ surface }: { surface: string }) {
  const patId = useSvgId("dirt-brick");
  return (
    <svg className={s.brick} viewBox={`0 0 ${VB_W} ${VB_H}`} width={BRICK_W} height={BRICK_H} aria-hidden="true">
      <defs>
        <HatchPattern surface={surface} id={patId} />
      </defs>
      <rect width={VB_W} height={VB_H} rx="2.4" fill={PARK_PALETTE.outfield} />
      <rect width={VB_W} height={VB_H} rx="2.4" fill={`url(#${patId})`} opacity="0.82" />
      <rect
        x="0.4"
        y="0.4"
        width={VB_W - 0.8}
        height={VB_H - 0.8}
        rx="2"
        fill="none"
        stroke={PARK_PALETTE.blue}
        strokeOpacity="0.6"
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** The league's customized parks by surface: one brick per park, most common surface first. */
export function SurfaceBricks({ surfaces, leagueName }: { surfaces: RankedSurface[]; leagueName: string }) {
  if (surfaces.length === 0) return null;
  return (
    <div className={s["surface-bricks"]} data-testid="surface-bricks">
      <span className={s["weather-label"]}>{leagueName} surfaces</span>
      <ul className={s["brick-rows"]}>
        {surfaces.map((x) => (
          <li key={x.name} className={s["brick-row"]}>
            <span className={s["brick-label"]} aria-hidden="true" data-surface-name="">
              {x.name}
            </span>
            <span className={s["brick-set"]} aria-hidden="true">
              {Array.from({ length: x.count }, (_, i) => (
                <Brick key={i} surface={x.name} />
              ))}
            </span>
            <span className="sr-only">{`${x.name}: ${x.count} ${x.count === 1 ? "park" : "parks"}`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
