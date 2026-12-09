"use client";

import { useState, type SyntheticEvent } from "react";
import Image from "next/image";
import { buildRelicReport, type RelicReportItem } from "@/lib/relics";
import s from "./dirt-diary.module.css";

/** Keep a tooltip inside the viewport (icons near either screen edge on phones). */
function clampTip(event: SyntheticEvent<HTMLElement>) {
  const tip = event.currentTarget.querySelector<HTMLElement>("[data-relic-tip]");
  if (!tip) return;
  tip.style.marginLeft = "0px";
  const r = tip.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  if (r.width === 0) return;
  if (r.left < 8) tip.style.marginLeft = `${8 - r.left}px`;
  else if (r.right > vw - 8) tip.style.marginLeft = `${vw - 8 - r.right}px`;
}

function RelicIcon({ item, open, onToggle }: { item: RelicReportItem; open: boolean; onToggle: () => void }) {
  const countText = item.count > 1 ? ` ×${item.count}` : "";
  const label = `${item.name}${countText}${item.effect ? `: ${item.effect}` : ""}`;
  return (
    <span
      className={`${s["relic-icon"]} ${item.tier === "Greater" ? s["is-greater"] : ""} ${open ? s["is-open"] : ""}`}
      tabIndex={0}
      role="img"
      aria-label={label}
      data-testid="relic-icon"
      data-tier={item.tier}
      data-open={open ? "true" : "false"}
      onMouseEnter={clampTip}
      onFocus={clampTip}
      onClick={(event) => {
        onToggle();
        clampTip(event);
      }}
    >
      <Image src={item.icon} alt="" width={36} height={36} draggable={false} />
      {item.count > 1 && (
        <span className={s["relic-count"]} aria-hidden="true">
          {`×${item.count}`}
        </span>
      )}
      <span className={s["relic-tip"]} aria-hidden="true" data-relic-tip="">
        <strong>
          {item.name}
          {countText}
        </strong>
        {item.effect && <span className={s["relic-tip-effect"]}>{item.effect}</span>}
      </span>
    </span>
  );
}

export type RelicState = { status: "loading" } | { status: "error" } | { status: "ready"; relics: string[] };

/** Equipped relics as an icon row: Lesser (blue, xN) then Greater (gold). */
export function WeatherReport({ state }: { state: RelicState }) {
  const [openId, setOpenId] = useState<string | null>(null);

  if (state.status !== "ready") {
    return (
      <div className={`${s["weather-report"]} ${s["is-empty"]}`}>
        <span className={s["weather-label"]}>Weather report</span>
        <span className={s["weather-empty-line"]}>
          {state.status === "loading" ? "Checking equipped relics..." : "Relics unavailable right now."}
        </span>
      </div>
    );
  }

  const report = buildRelicReport(state.relics);
  if (report.lesser.length === 0 && report.greater.length === 0) {
    return (
      <div className={`${s["weather-report"]} ${s["is-empty"]}`}>
        <span className={s["weather-label"]}>Weather report</span>
        <span className={s["weather-empty-line"]}>No weather relics equipped.</span>
      </div>
    );
  }

  const render = (item: RelicReportItem) => (
    <RelicIcon
      key={item.id}
      item={item}
      open={openId === item.id}
      onToggle={() => setOpenId((cur) => (cur === item.id ? null : item.id))}
    />
  );

  return (
    <div className={s["weather-report"]}>
      <div className={s["weather-label"]}>Weather report</div>
      <div className={s["relic-icons"]}>
        {report.lesser.map(render)}
        {report.lesser.length > 0 && report.greater.length > 0 && (
          <span className={s["relic-divider"]} aria-hidden="true" />
        )}
        {report.greater.map(render)}
      </div>
    </div>
  );
}
