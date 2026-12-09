"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { BallparkTeam, LiveBallpark, ParkConfig, ParkSummary, SettingKey } from "@/lib/ballpark";
import { topSurfaces } from "@/lib/ballpark";
import type { BallparkLeague, BallparksPayload } from "@/lib/ballpark-data";
import { BASE_PATH } from "@/lib/constants";
import { LeagueRanges, DIRT_SETTINGS, formatSetting } from "./LeagueRanges";
import { ParkDiagram } from "./ParkDiagram";
import { SurfaceSwatch } from "./SurfaceHatch";
import { WeatherReport, type RelicState } from "./WeatherReport";
import s from "./dirt-diary.module.css";

const DEFAULT_LEAGUE_NAME = "Cricket";
/** Pueblo Spicy Green Chilies: the park the approved mockup opens on in Cricket. */
const DEFAULT_CRICKET_TEAM = "6855b2eed613545fed9fce66";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type LiveEntry = { status: "ready"; team: LiveBallpark } | { status: "error" };

export function fullTeamName(team: Pick<BallparkTeam, "location" | "name">): string {
  return [team.location, team.name].filter(Boolean).join(" ");
}

export function formatAsOf(asOf: string | null): string {
  if (!asOf) return "";
  const m = asOf.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return `Data as of ${asOf.slice(0, 16)} UTC`;
  return `Data as of ${MONTHS[parseInt(m[2], 10) - 1] ?? m[2]} ${parseInt(m[3], 10)}, ${m[4]}:${m[5]} UTC`;
}

function formatDelta(val: number, avg: number, key: SettingKey, unit: string): { text: string; cls: string } {
  const diff = Math.round(val) - Math.round(avg);
  if (diff === 0) return { text: `0 ${unit}`, cls: "is-zero" };
  return { text: `${diff > 0 ? "+" : "-"}${formatSetting(Math.abs(diff), key)} ${unit}`, cls: diff > 0 ? "is-pos" : "is-neg" };
}

function splitTeams(teams: BallparkTeam[]): { custom: BallparkTeam[]; def: BallparkTeam[] } {
  const byName = (a: BallparkTeam, b: BallparkTeam) => fullTeamName(a).localeCompare(fullTeamName(b));
  return {
    custom: teams.filter((t) => t.config).sort(byName),
    def: teams.filter((t) => !t.config).sort(byName),
  };
}

function defaultTeamId(league: BallparkLeague): string | null {
  if (league.name === DEFAULT_LEAGUE_NAME && league.teams.some((t) => t.id === DEFAULT_CRICKET_TEAM)) {
    return DEFAULT_CRICKET_TEAM;
  }
  const { custom, def } = splitTeams(league.teams);
  return custom[0]?.id ?? def[0]?.id ?? null;
}

function TopSurfaces({ summary }: { summary: ParkSummary }) {
  const { top, alsoTied } = topSurfaces(summary.surfaces);
  if (top.length === 0) return <p className={s["status-line"]}>No customized parks in this league yet.</p>;
  return (
    <div>
      <div className={s["surface-grid"]} data-count={top.length}>
        {top.map((item) => (
          <article key={item.name} className={s["surface-card"]}>
            <div className={s["surface-swatch-wrap"]}>
              <SurfaceSwatch surface={item.name} />
              <span className={`${s["surface-rank"]} ${item.tied ? s["is-tied"] : ""}`}>{item.label}</span>
            </div>
            <div className={s["surface-card-body"]}>
              <div className={s["surface-name"]}>{item.name}</div>
              <div className={s["surface-count"]}>
                <strong>{item.count}</strong> {item.count === 1 ? "park" : "parks"}
              </div>
            </div>
          </article>
        ))}
      </div>
      {alsoTied.length > 0 && (
        <p className={s["surface-tie-note"]}>
          +{alsoTied.length} more {alsoTied.length === 1 ? "surface" : "surfaces"} tied at {top[2].count}:{" "}
          {alsoTied.map((x) => x.name).join(", ")}
        </p>
      )}
    </div>
  );
}

function SettingsTable({ park, isDefault, ranges }: { park: ParkConfig; isDefault: boolean; ranges: ParkSummary["ranges"] }) {
  const parkRowLabel = isDefault ? "Probable default" : "This park";
  const rows = DIRT_SETTINGS.map((st) => {
    const val = park[st.key];
    const avg = ranges ? ranges[st.key].avg : val;
    return {
      ...st,
      valText: `${formatSetting(val, st.key)} ${st.unit}`,
      avgText: `${formatSetting(avg, st.key)} ${st.unit}`,
      delta: formatDelta(val, avg, st.key, st.unit),
    };
  });
  const def = isDefault ? s["is-default"] : "";

  return (
    <div className={s["settings-region"]}>
      <div className={`${s["table-wrap"]} ${s["table-wrap-wide"]}`}>
        <table className={`${s["settings-table"]} ${s["settings-table-wide"]}`}>
          <thead>
            <tr>
              <th scope="col" className={s["col-label"]}><span className="sr-only">Row</span></th>
              {rows.map((r) => <th key={r.key} scope="col">{r.label}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr className={`${s["row-park"]} ${def}`}>
              <th scope="row" className={s["row-label"]}>{parkRowLabel}</th>
              {rows.map((r) => <td key={r.key} className={s["val-cell"]}>{r.valText}</td>)}
            </tr>
            <tr>
              <th scope="row" className={s["row-label"]}>League avg</th>
              {rows.map((r) => <td key={r.key} className={s["avg-cell"]}>{r.avgText}</td>)}
            </tr>
            <tr>
              <th scope="row" className={s["row-label"]}>+/-</th>
              {rows.map((r) => <td key={r.key} className={`${s["delta-cell"]} ${s[r.delta.cls]}`}>{r.delta.text}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
      <div className={`${s["table-wrap"]} ${s["table-wrap-narrow"]}`}>
        <table className={`${s["settings-table"]} ${s["settings-table-narrow"]}`}>
          <thead>
            <tr>
              <th scope="col">Setting</th>
              <th scope="col">{parkRowLabel}</th>
              <th scope="col">League avg</th>
              <th scope="col">+/-</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={def}>
                <td>{r.label}</td>
                <td className={s["val-cell"]}>{r.valText}</td>
                <td className={s["avg-cell"]}>{r.avgText}</td>
                <td className={`${s["delta-cell"]} ${s[r.delta.cls]}`}>{r.delta.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function DirtDiaryView() {
  const searchParams = useSearchParams();
  const [payload, setPayload] = useState<BallparksPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [leagueId, setLeagueId] = useState<string | null>(() => searchParams.get("league"));
  const [teamId, setTeamId] = useState<string | null>(() => searchParams.get("team"));
  const [live, setLive] = useState<Record<string, LiveEntry>>({});

  useEffect(() => {
    let cancelled = false;
    fetch(`${BASE_PATH}/api/ballparks`, { signal: AbortSignal.timeout(30000) })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Ballpark data failed to load (${res.status})`);
        const data = (await res.json()) as BallparksPayload;
        if (!cancelled) setPayload(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "Ballpark data failed to load");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const league = useMemo(() => {
    if (!payload || payload.leagues.length === 0) return null;
    return (
      payload.leagues.find((l) => l.id === leagueId) ??
      payload.leagues.find((l) => l.name === DEFAULT_LEAGUE_NAME) ??
      payload.leagues[0]
    );
  }, [payload, leagueId]);

  const groups = useMemo(() => splitTeams(league?.teams ?? []), [league]);
  const row = league ? (league.teams.find((t) => t.id === teamId) ?? league.teams.find((t) => t.id === defaultTeamId(league)) ?? null) : null;
  const selectedTeamId = row?.id ?? null;

  // League and team live in the URL (?league=&team=) so a park can be shared.
  useEffect(() => {
    if (!league) return;
    const params = new URLSearchParams(window.location.search);
    params.set("league", league.id);
    if (selectedTeamId) params.set("team", selectedTeamId);
    else params.delete("team");
    const next = `?${params.toString()}`;
    if (next !== window.location.search) window.history.replaceState(window.history.state, "", next);
  }, [league, selectedTeamId]);

  // The park card reads the game API live (MMOLDB lags about a day) and carries the relics.
  const liveEntry = selectedTeamId ? live[selectedTeamId] : undefined;
  useEffect(() => {
    if (!selectedTeamId || liveEntry) return;
    let cancelled = false;
    const id = selectedTeamId;
    fetch(`${BASE_PATH}/api/teams/${encodeURIComponent(id)}/ballpark`, { signal: AbortSignal.timeout(30000) })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const team = (await res.json()) as LiveBallpark;
        if (!cancelled) setLive((cur) => ({ ...cur, [id]: { status: "ready", team } }));
      })
      .catch(() => {
        if (!cancelled) setLive((cur) => ({ ...cur, [id]: { status: "error" } }));
      });
    return () => {
      cancelled = true;
    };
  }, [selectedTeamId, liveEntry]);

  const header = (
    <div className={s["title-row"]}>
      <div className={s["title-block"]}>
        <h1 className={s["page-title"]}>Debonair DIRT Diary</h1>
        <p className={s["page-subtitle"]}>Dimensions, Illumination, Relics &amp; Terrain for every ballpark in the league.</p>
      </div>
      <div className={s["title-controls"]}>
        <div className={s["select-group"]}>
          <label htmlFor="league-select" className={s["select-label"]}>League</label>
          <select
            id="league-select"
            aria-label="Select league"
            value={league?.id ?? ""}
            disabled={!payload}
            onChange={(e) => {
              setLeagueId(e.target.value);
              setTeamId(null);
            }}
          >
            {payload ? (
              (["Greater", "Lesser"] as const).map((type) => {
                const list = payload.leagues.filter((l) => l.type === type);
                if (list.length === 0) return null;
                return (
                  <optgroup key={type} label={`${type} Leagues`}>
                    {list.map((l) => (
                      <option key={l.id} value={l.id}>{`${l.emoji} ${l.name}`}</option>
                    ))}
                  </optgroup>
                );
              })
            ) : (
              <option value="">Loading...</option>
            )}
          </select>
        </div>
        {payload?.asOf && <span className={s["as-of"]}>{formatAsOf(payload.asOf)}</span>}
      </div>
    </div>
  );

  if (loadError) {
    return (
      <div className={s.root}>
        {header}
        <div className={s["error-line"]} role="alert">{loadError}. Try again in a minute.</div>
      </div>
    );
  }
  if (!payload || !league) {
    return (
      <div className={s.root}>
        {header}
        <p className={s["status-line"]}>{payload ? "No leagues found." : "Loading ballparks..."}</p>
      </div>
    );
  }

  const liveTeam = liveEntry?.status === "ready" ? liveEntry.team : null;
  const team: BallparkTeam | null = liveTeam ?? row;
  const relicState: RelicState = !liveEntry
    ? { status: "loading" }
    : liveEntry.status === "error"
      ? { status: "error" }
      : { status: "ready", relics: liveEntry.team.relics };
  const isDefault = !team?.config;
  const park = team?.config ?? payload.probableDefault;
  const teamLabel = isDefault ? "Probable default" : team?.ballparkName || (team ? fullTeamName(team) : "");
  const sum = league.summary;

  return (
    <div className={s.root}>
      {header}

      <div className={s["summary-bar"]} aria-live="polite" data-testid="league-summary">
        <span className={s["summary-lead"]}>
          <span className={s["summary-num"]}>{sum.customized}</span> of <span className={s["summary-num"]}>{sum.active}</span> active parks customized
        </span>
        <span className={s["summary-quiet"]}>Averages and ranges use customized parks only.</span>
      </div>

      <section className={s.card} aria-labelledby="top-surfaces-heading">
        <div className={s["card-header"]}>
          <h2 id="top-surfaces-heading" className={s["card-heading"]}>Top surfaces</h2>
        </div>
        <TopSurfaces summary={sum} />
      </section>

      <section className={s.card} aria-labelledby="league-ranges-heading">
        <div className={s["card-header"]}>
          <h2 id="league-ranges-heading" className={s["card-heading"]}>League ranges</h2>
          <span className={s["card-meta"]}>Game-wide scale &middot; league min / avg / max</span>
        </div>
        <LeagueRanges game={payload.game.ranges} league={sum.ranges} park={park} isDefault={isDefault} teamLabel={teamLabel} />
      </section>

      <section className={`${s.card} ${s["ballpark-card"]}`} aria-labelledby="ballpark-title">
        <div className={s["ballpark-header"]}>
          <h2 id="ballpark-title" className={s["ballpark-title"]}>
            {team ? team.ballparkName || "Unnamed Ballpark" : "No active teams"}
          </h2>
          <div className={s["team-select-group"]}>
            <label htmlFor="team-select" className={s["select-label"]}>Team</label>
            <select
              id="team-select"
              className={s["team-select"]}
              aria-label="Select team ballpark"
              value={selectedTeamId ?? ""}
              disabled={league.teams.length === 0}
              onChange={(e) => setTeamId(e.target.value)}
            >
              {groups.custom.length > 0 && (
                <optgroup label={`Customized parks (${groups.custom.length})`}>
                  {groups.custom.map((t) => (
                    <option key={t.id} value={t.id}>{`${t.emoji} ${fullTeamName(t)} (${t.ballparkName || "Unnamed Ballpark"})`}</option>
                  ))}
                </optgroup>
              )}
              {groups.def.length > 0 && (
                <optgroup label={`Default park (${groups.def.length})`}>
                  {groups.def.map((t) => (
                    <option key={t.id} value={t.id}>{`${t.emoji} ${fullTeamName(t)} (Default park)`}</option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
        </div>

        {team ? (
          <>
            <WeatherReport key={team.id} state={relicState} />
            <div className={s["team-sub-row"]}>
              <span className={s["team-color-dot"]} style={{ background: team.color ? `#${team.color}` : "#3b82f6" }} aria-hidden="true" />
              <span className={s["team-emoji"]} aria-hidden="true">{team.emoji}</span>
              <span className={s["team-sub-name"]}>{fullTeamName(team)}</span>
            </div>
            <ParkDiagram config={park} isDefault={isDefault} />
            <SettingsTable park={park} isDefault={isDefault} ranges={sum.ranges} />
          </>
        ) : (
          <p className={s["status-line"]}>No team in this league has played a game this season.</p>
        )}
      </section>
    </div>
  );
}
