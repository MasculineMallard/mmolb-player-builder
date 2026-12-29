"use client";

import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { BASE_PATH } from "@/lib/constants";
import { minGames, testCutoff, glowCutoff, type Split, type TeamSample, type WinLoss } from "@/lib/team-splits";
import s from "./team-ranges.module.css";

// Season 19 cut the effect of lighting and rebalanced playing surfaces, so earlier seasons are history, not the default.
const REBALANCE_SEASON = 19;
const defaultYears = (team: TeamSample) => [team.currentSeason - 1, team.currentSeason].filter(y => y >= REBALANCE_SEASON);

// Keep the page responsive during the 49,999 within-season shuffles.
// A switch terminates the previous job before it can publish another team's numbers.
function useComparison(team: TeamSample | null | undefined, years: number[], expanded: boolean) {
  const [done, setDone] = useState<{
    team: TeamSample; years: number[]; expanded: boolean; value: Split | null | "error";
    layout: Split | null;
  } | null>(null);

  useEffect(() => {
    if (!team) return;
    const worker = new Worker(new URL("./team-splits.worker.ts", import.meta.url));
    const finish = (value: Split | null | "error") => {
      setDone(last => ({
        team, years, expanded, value,
        layout: value && value !== "error" ? value : last?.team === team ? last.layout : null,
      }));
      worker.terminate();
    };
    worker.onmessage = (event: MessageEvent<Split | null>) => finish(event.data);
    worker.onerror = () => finish("error");
    worker.postMessage({ team, years, expanded });
    return () => worker.terminate();
  }, [team, years, expanded]);

  // Keep this park's tables in the layout while the worker recalculates.
  // Collapsing them to a single loading line clamps scrollY near the page bottom.
  const previous = done?.team === team ? done : null;
  const current = previous?.years === years && previous.expanded === expanded;
  return { layout: previous?.layout, value: current ? previous.value : undefined };
}

const pct = (split: Split, i: number) => split.expanded || i % 5 >= 2;
const favorable = (split: Split, i: number) => {
  const lowerHelps = split.expanded ? [0, 6, 7, 8, 9].includes(i) : [4, 5, 6, 7, 8].includes(i);
  const delta = split.values[i].delta ?? 0;
  return lowerHelps ? delta < 0 : delta > 0;
};
const count = (n: number) => n.toLocaleString("en-US");
const sideName = (i: number) => i < 5 ? "Batting" : "Pitching";

function number(split: Split, i: number, value: number | null, diff = false, extra = 0) {
  if (value === null) return "–";
  const places = (pct(split, i) ? 1 : i % 5 === 0 ? 2 : 3) + extra;
  const digits = (Math.abs(value) * (pct(split, i) ? 100 : 1)).toFixed(places);
  const sign = diff && Number(digits) !== 0 ? (value < 0 ? "−" : "+") : "";
  return sign + (!split.expanded && i % 5 === 1 ? digits.replace(/^0\./, ".") : digits) + (pct(split, i) && !diff ? "%" : "");
}

function SeasonPicker({ team, years, onChange }: {
  team: TeamSample;
  years: number[];
  onChange: (selection: number[]) => void;
}) {
  const picker = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function dismiss(event: Event) {
      const menu = picker.current;
      if (!menu?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        menu.querySelector("summary")?.focus({ preventScroll: true });
      } else if (event.target instanceof Node && menu.contains(event.target)) return;
      menu.open = false;
    }
    const events = ["pointerdown", "focusin", "keydown"];
    events.forEach(type => document.addEventListener(type, dismiss));
    return () => events.forEach(type => document.removeEventListener(type, dismiss));
  }, []);
  return (
    <details className={s.picker} ref={picker}>
      <summary aria-label={(years.length === 1 ? "Season " : "Seasons ") + years.join(" and ")}>{years.map(y => "S" + y).join(" + ")}</summary>
      <div className={s.menu}>
        {[team.currentSeason, team.currentSeason - 1].map(year => (
          <label key={year}>
            <input type="checkbox" checked={years.includes(year)}
              disabled={years.length === 1 && years.includes(year)}
              aria-describedby={year < REBALANCE_SEASON && years.includes(year) ? "split-historical" : undefined}
              onChange={e => onChange(e.target.checked ? [...years, year].sort((a, b) => a - b) : years.filter(y => y !== year))} />
            Season {year} <small>{year < REBALANCE_SEASON && "historical · "}{team.seasons[year].games.length} games</small>
          </label>
        ))}
      </div>
    </details>
  );
}

// Home and away won-lost over the selected seasons, from every final MMOLDB has.
function RecordLine({ team, years }: { team: TeamSample; years: number[] }) {
  const total = (side: "home" | "away"): WinLoss => years.reduce(
    (sum, year) => ({ w: sum.w + team.seasons[year].record[side].w, l: sum.l + team.seasons[year].record[side].l }),
    { w: 0, l: 0 },
  );
  const part = (label: string, { w, l }: WinLoss) => (
    <span>
      {label} <b aria-hidden="true">{w}–{l}</b><span className="sr-only">{w} wins, {l} losses</span>
      {w + l > 0 && <small> {(w / (w + l)).toFixed(3).replace(/^0/, "")}</small>}
    </span>
  );
  return (
    <p className={s.record}>
      <strong>Record</strong>
      {part("Home", total("home"))}
      {part("Away", total("away"))}
      <span className={s.source}>{years.map(y => "S" + y).join(" + ")} · completed games in MMOLDB</span>
    </p>
  );
}

type ResultProps = { split: Split; visitors: boolean };
const plotPadding = 1.16;

function RangesTable({ first, split, visitors, extent }: ResultProps & { first: number; extent: number }) {
  const title = sideName(first);
  const [home, away] = first ? split.bf : split.pa;
  const radius = 50 / extent;
  return (
    <div className={s.side}>
      <div className={s.sideTitle}>
        <h4>{title}</h4>
        <span>{count(home)} home · {count(away)} away {first ? "BF" : "PA"}</span>
      </div>
      <table aria-label={title + " home and away"}>
        <colgroup>
          <col className={s.stat} /><col className={s.value} /><col className={s.value} />
          {visitors && <col className={s.value} />}
          <col className={s.plot} /><col className={s.diff} />
        </colgroup>
        <thead><tr>
          <th scope="col">Stat</th><th scope="col">Home</th><th scope="col">Away</th>
          {visitors && <th scope="col">Visitors</th>}
          <th className={s.plot} aria-hidden="true"><span className={s.axis}><span>−</span>0<span>+</span></span></th>
          <th scope="col" title="Home minus away">Diff</th>
        </tr></thead>
        <tbody>{split.values.slice(first, first + 5).map((v, offset) => {
          const i = first + offset;
          const h = number(split, i, v.h), a = number(split, i, v.a);
          const tie = v.delta === null || h === a;
          const homeBetter = favorable(split, i);
          const strong = v.p !== null && v.p <= glowCutoff;
          const delta = v.delta ?? 0;
          const direction = delta < 0 ? s.under : delta > 0 ? s.over : "";
          const style = [direction, v.flag && s.significant, strong && s.glow].filter(Boolean).join(" ");
          // A discrete shuffle can have a zero 95th percentile even when the observed gap is nonzero.
          const inset = v.limit === 0 ? 50 : 50 - radius;
          const x = 50 + (v.limit ? radius * delta / v.limit : Math.sign(delta) * 50 / plotPadding);
          return (
            <tr key={i} data-stat={i} className={style}>
              <th scope="row">
                <StatLabel split={split} index={i} />
              </th>
              <td className={tie ? s.tie : homeBetter ? s.best : s.other}>{h}</td>
              <td className={tie ? s.tie : homeBetter ? s.other : s.best}>{a}</td>
              {visitors && <td className={s.other}>{number(split, i, v.vis)}</td>}
              <td className={s.plot} aria-hidden="true">
                {v.p === null ? <span className={s.untested} /> :
                  <span className={s.track} style={{ "--x": x + "%", "--inset": inset + "%" } as CSSProperties}>
                    <i className={s.band} /><i className={s.dot} />
                  </span>}
              </td>
              <td className={s.delta}>
                {v.flag && <span aria-hidden="true" className={s.mark}>{strong ? "★★" : "★"}</span>}
                {number(split, i, v.delta, true)}{v.delta !== null && pct(split, i) && <small> pp</small>}
                <span className="sr-only">
                  {v.delta === null ? " No opportunities on one side." : tie ? " Equal at displayed precision." : homeBetter ? " Better at home." : " Better away."}
                  {strong ? " p ≤ .01." : v.flag ? " p ≤ .05." : v.p === null ? " Insufficient sample." : " Inconclusive."}
                </span>
              </td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

function StatLabel({ split, index }: { split: Split; index: number }) {
  const v = split.values[index];
  const approx = split.method === "sampled";
  const precision = v.limit !== null && number(split, index, Math.abs(v.delta ?? 0), true, 1) === number(split, index, v.limit, true, 1) ? 2 : 1;
  const [abbreviation, name, definition] = split.stats[index];
  const unit = pct(split, index) ? " pp" : "";
  const tipId = "split-definition-" + index;
  return (
    <Tooltip>
      <TooltipTrigger render={<span tabIndex={0} />} className={s.statName}
        aria-label={sideName(index) + ", " + name} aria-describedby={tipId} closeOnClick={false}>
        {abbreviation}
      </TooltipTrigger>
      <TooltipContent id={tipId} role="tooltip" align="start" className={s.info}>
        <strong>{sideName(index)} · {name}</strong>
        <span>{definition}</span>
        {split.expanded && (
          <div className="mt-1 font-medium">Home {count(v.hn)} of {count(v.hd)} · Away {count(v.an)} of {count(v.ad)}</div>
        )}
        {v.p !== null && (
          <div className={s.test}>
            <span>Home minus away</span><b>{number(split, index, v.delta, true, precision)}{unit}</b>
            <span>95% chance range</span><b>±{number(split, index, v.limit, true, precision).replace(/^\+/, "")}{unit}</b>
            <span>{v.flag ? (favorable(split, index) ? "Better at home" : "Better away") : "Inconclusive"}</span>
            <b>{v.p < .0001 ? "p < .0001" : "p " + (approx ? "≈ " : "= ") + Number(v.p.toPrecision(4)).toString().replace(/^0/, "")}</b>
          </div>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

function Results({ split, visitors }: ResultProps) {
  const tested = split.method !== "short";
  const extent = Math.max(1.65, ...split.values.map(v => v.limit ? plotPadding * Math.abs(v.delta ?? 0) / v.limit : 0));
  const hits = split.values.flatMap((v, i) => v.flag ? [i] : []);
  const better = hits.filter(i => favorable(split, i)).length;
  let message = "No significant differences in " + (split.home + split.away) + " games.";
  if (!tested) message = Math.min(split.home, split.away) < minGames
    ? "At least " + minGames + " home and " + minGames + " away games are needed to test differences."
    : "Testing requires at least one season with both home and away games.";
  else if (hits.length === 1) {
    const i = hits[0];
    message = sideName(i) + " " + split.stats[i][0] + " is significantly " + ((split.values[i].delta ?? 0) > 0 ? "higher" : "lower") + " at home.";
  } else if (hits.length) {
    const parts = [better && better + " better at home", hits.length > better && (hits.length - better) + " better away"].filter(Boolean);
    message = hits.length + " significant differences · " + parts.join(" · ");
  }
  return (
    <>
      <div className={s.key}>
        <strong>White = better</strong>
        {tested && <>
          <span className={s.bandKey}>95% chance range</span>
          <span className={s.under}>Lower at home</span>
          <span className={s.over}>Higher at home</span>
        </>}
      </div>
      <div className={visitors ? s.withVisitors : s.tables}>
        {[0, 5].map(first => <RangesTable key={first} {...{ first, split, visitors, extent }} />)}
      </div>
      <div className={s.foot}>
        <span role="status">{message}</span>
        {tested && <div className={s.thresholds}>
          <span><b>★</b> p ≤ {String(testCutoff).slice(1)}</span>
          <span><b>★★</b> p ≤ {String(glowCutoff).slice(1)}</span>
        </div>}
      </div>
    </>
  );
}

export function TeamRanges({ teamId }: { teamId: string | null }) {
  const [result, setResult] = useState<{ id: string | null; data?: TeamSample | null }>({ id: teamId });
  // Retain the chosen filters across parks, but never show a previous request's sample.
  if (result.id !== teamId) setResult({ id: teamId });
  const [selection, setSelection] = useState<number[] | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [visitors, showVisitors] = useState(false);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    if (!teamId) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      abort.abort();
      setResult({ id: teamId, data: null });
    }, 30000);
    fetch(BASE_PATH + "/api/teams/" + encodeURIComponent(teamId) + "/splits", {
      cache: "no-store",
      signal: abort.signal,
    })
      .then(async response => {
        if (!response.ok) throw new Error("Splits unavailable");
        const data: TeamSample = await response.json();
        if (data.id !== teamId) throw new Error("Wrong team");
        if (!abort.signal.aborted) setResult({ id: teamId, data });
      })
      .catch(() => { if (!abort.signal.aborted) setResult({ id: teamId, data: null }); })
      .finally(() => window.clearTimeout(timer));
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [teamId]);

  const team = result.id === teamId ? result.data : undefined;
  const years = useMemo(() => {
    if (!team) return [];
    if (selection && selection.every(y => team.seasons[y])) return selection;
    return defaultYears(team);
  }, [team, selection]);
  const { layout, value: comparison } = useComparison(team, years, expanded);
  if (!teamId) return null;
  const showResults = !!comparison && comparison !== "error";
  const games = (sample: TeamSample, side: "home" | "away") => years.reduce((sum, year) => sum + sample.seasons[year][side], 0);
  let status = "No complete home and away sample for the selected seasons.";
  if (team === undefined) status = "Loading team splits…";
  else if (!team || comparison === "error") status = "Team splits unavailable. Try reloading in a moment.";
  else if (comparison === undefined) status = "Comparing home and away…";
  return (
    <section id="team-ranges" className={s.root} aria-label="Home vs. away">
      <div className={s.header}>
        <div className={s.title}>
          <h3>Home vs. away</h3>
          {team && <span>{games(team, "home")} home · {games(team, "away")} away</span>}
          <div className={s.profiles} role="group" aria-label="Stat selection">
            <button type="button" aria-pressed={!expanded} onClick={() => setExpanded(false)}>Standard</button>
            <button type="button" aria-pressed={expanded} onClick={() => setExpanded(true)}>Expanded</button>
          </div>
        </div>
        <div className={s.controls}>
          <label><input type="checkbox" checked={visitors} onChange={e => showVisitors(e.target.checked)} /> Show visitors</label>
          <button type="button" aria-expanded={help} aria-controls="split-help" onClick={() => setHelp(!help)}>How it works</button>
          {team && <SeasonPicker team={team} years={years}
            // Back on the default, follow it again so a new season is picked up.
            onChange={next => setSelection(next.join() === defaultYears(team).join() ? null : next)} />}
        </div>
      </div>
      {team && <RecordLine team={team} years={years} />}
      {years.some(y => y < REBALANCE_SEASON) && <p id="split-historical" className={s.historical}>
        <strong>Historical data.</strong> Season {REBALANCE_SEASON - 1} was played before Season {REBALANCE_SEASON} reduced the effect of lighting and rebalanced playing surfaces.
      </p>}
      <div id="split-help" className={s.explanation} hidden={!help}>
        <p><strong>Expanded</strong> compares chase rate, ground-ball hits, doubles, steal success and how often a runner on first reaches third or scores on a single.</p>
        <p><strong>Home minus away.</strong> The better number is white and the worse one is gray. Yellow dots mean lower at home and blue dots mean higher. Hover over a stat or focus it with Tab for its definition and test result.</p>
        <p><strong>Game sample.</strong> On each load we check MMOLDB for completed regular-season games. Recent games may take time to appear. By default we include up to the last two seasons, but none before Season {REBALANCE_SEASON}, when lighting and playing surfaces were rebalanced. Each rate uses pooled counts. Visitors are the opponents in this team’s home games and do not enter the comparison. PA means plate appearances, BF batters faced and pp percentage points.</p>
        <p><strong>Chance range.</strong> Each row has its own scale centered at zero. We shuffle whole games within each season, keeping the same number on each side. We test every assignment for a single season of up to 28 games. Larger samples use 49,999 shuffles plus the observed split. Each rate uses only assignments with opportunities on both sides.</p>
        <p><strong>Highlights.</strong> One star marks p ≤ .05. Two stars and a glow mark p ≤ .01. No stars means the difference is inconclusive. Each test needs six games on each side. Some highlights can occur by chance across ten comparisons. Opponents, weather and lineup changes also matter.</p>
      </div>
      <div className={s.comparison}>
        {layout && <div aria-hidden={!showResults} inert={!showResults}>
          <Results split={layout} visitors={visitors} />
        </div>}
        {!showResults && <p className={s.empty} role="status">{status}</p>}
      </div>
      {team && <div className={s.note}>
        <span>Home minus away · pp = percentage points</span>
        <span>{years.map(y => {
          const sample = team.seasons[y];
          const n = sample.games.length;
          const day = sample.lastDay ? " through day " + sample.lastDay : "";
          const omitted = sample.omitted ? " (" + sample.omitted + " incomplete)" : "";
          return "S" + y + " · " + n + (n === 1 ? " game" : " games") + day + omitted;
        }).join("  ·  ")}</span>
      </div>}
    </section>
  );
}
