import type { ParkConfig, Range, SettingKey } from "@/lib/ballpark";
import { formatLux } from "@/lib/park-geometry";
import s from "./dirt-diary.module.css";

export const DIRT_SETTINGS: Array<{ key: SettingKey; label: string; unit: "ft" | "lux" }> = [
  { key: "leftField", label: "Left field", unit: "ft" },
  { key: "centerField", label: "Center field", unit: "ft" },
  { key: "rightField", label: "Right field", unit: "ft" },
  { key: "wallHeight", label: "Wall height", unit: "ft" },
  { key: "basepathLength", label: "Basepaths", unit: "ft" },
  { key: "foulTerritoryLine", label: "Foul territory", unit: "ft" },
  { key: "lighting", label: "Lighting", unit: "lux" },
];

/** Whole numbers everywhere; lighting in K from 1,000 up. */
export function formatSetting(val: number, key: SettingKey): string {
  return key === "lighting" ? formatLux(val) : Math.round(Number(val)).toLocaleString("en-US");
}

function pct(val: number, min: number, max: number): number {
  if (max <= min) return 50;
  const p = ((val - min) / (max - min)) * 100;
  return p < 0 ? 0 : p > 100 ? 100 : p;
}

/**
 * Every mark sits on one scale inset by half the park square (4 px) at each end, so the square
 * stays inside the track at the game min or max and still lines up with the average ticks.
 */
export function trackPos(p: number): string {
  return `calc(4px + (100% - 8px) * ${(p / 100).toFixed(4)})`;
}

function trackLen(p: number): string {
  return `calc((100% - 8px) * ${(p / 100).toFixed(4)})`;
}

export interface LeagueRangesProps {
  game: Record<SettingKey, Range> | null;
  league: Record<SettingKey, Range> | null;
  park: ParkConfig;
  isDefault: boolean;
  teamLabel: string;
}

/** The seven settings on a fixed game-wide scale: league span, league avg, game avg, selected park. */
export function LeagueRanges({ game, league, park, isDefault, teamLabel }: LeagueRangesProps) {
  if (!game || !league) {
    return <p className={s["status-line"]}>No customized parks in this league yet.</p>;
  }

  return (
    <div>
      <div className={s["dr-legend"]} aria-label="Range bar legend">
        <span className={s["dr-leg-item"]}><i className={s["dr-leg-span"]} />League min-max</span>
        <span className={s["dr-leg-item"]}><i className={s["dr-leg-lavg"]} />League avg</span>
        <span className={s["dr-leg-item"]}><i className={s["dr-leg-gavg"]} />All-game avg</span>
        <span className={s["dr-leg-item"]}>
          <i className={`${s["dr-leg-team"]} ${isDefault ? s["is-default"] : ""}`} />
          {isDefault ? "Probable default" : teamLabel}
        </span>
      </div>
      <div className={s["dr-list"]}>
        {DIRT_SETTINGS.map(({ key, label, unit }) => {
          const g = game[key];
          const l = league[key];
          const leftPct = pct(l.min, g.min, g.max);
          const rightPct = pct(l.max, g.min, g.max);
          const isPoint = l.min === l.max;
          const teamVal = park[key];
          const hasTeamVal = typeof teamVal === "number" && !Number.isNaN(teamVal);
          const minStr = formatSetting(l.min, key);
          const avgStr = formatSetting(l.avg, key);
          const maxStr = formatSetting(l.max, key);
          const gMinStr = formatSetting(g.min, key);
          const gMaxStr = formatSetting(g.max, key);
          const teamValStr = hasTeamVal ? `${formatSetting(teamVal, key)} ${unit}` : "";
          return (
            <div key={key} className={s["dr-row"]} data-testid={`range-${key}`}>
              <div className={s["dr-meta"]}>
                <span className={s["dr-name"]}>{label}</span>
                <span className={s["dr-unit"]}>{unit}</span>
              </div>
              <div className={s["dr-track-wrap"]}>
                <span className={`${s["dr-bound"]} ${s["dr-bound-min"]}`} title="Game-wide min">{gMinStr}</span>
                <div
                  className={s["dr-track"]}
                  role="img"
                  aria-label={
                    `${label}: league ${minStr} to ${maxStr}, average ${avgStr}` +
                    (hasTeamVal ? `, ${teamLabel} ${teamValStr}` : "") +
                    ` on game-wide scale ${gMinStr} to ${gMaxStr}`
                  }
                >
                  <div
                    className={`${s["dr-span"]} ${isPoint ? s["is-point"] : ""}`}
                    style={{ left: trackPos(leftPct), width: isPoint ? 0 : trackLen(rightPct - leftPct) }}
                    title={`League range: ${minStr} to ${maxStr} ${unit}`}
                  />
                  <div
                    className={s["dr-gavg"]}
                    style={{ left: trackPos(pct(g.avg, g.min, g.max)) }}
                    title={`Game-wide avg: ${formatSetting(g.avg, key)} ${unit}`}
                  />
                  <div
                    className={s["dr-lavg"]}
                    style={{ left: trackPos(pct(l.avg, g.min, g.max)) }}
                    title={`League avg: ${avgStr} ${unit}`}
                  />
                  {hasTeamVal && (
                    <div
                      className={`${s["dr-marker"]} ${isDefault ? s["is-default"] : ""}`}
                      style={{ left: trackPos(pct(teamVal, g.min, g.max)) }}
                      title={`${teamLabel}: ${teamValStr}`}
                      data-testid="park-marker"
                    />
                  )}
                </div>
                <span className={`${s["dr-bound"]} ${s["dr-bound-max"]}`} title="Game-wide max">{gMaxStr}</span>
              </div>
              <div className={s["dr-nums"]}>
                <span
                  className={`${s["dr-num-park"]} ${isDefault ? s["is-default"] : ""}`}
                  title={`${teamLabel}: ${teamValStr}`}
                  data-testid="park-value"
                >
                  {hasTeamVal ? formatSetting(teamVal, key) : ""}
                </span>
                <span title="League min / avg / max">
                  <span>{minStr}</span>
                  <span className={s["dr-sep"]}>/</span>
                  <span className={s["dr-num-avg"]}>{avgStr}</span>
                  <span className={s["dr-sep"]}>/</span>
                  <span>{maxStr}</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
