"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { summarizeParks, type BallparkTeam, type LiveBallpark } from "@/lib/ballpark";
import type { BallparkLeague, BallparksPayload } from "@/lib/ballpark-data";
import { BASE_PATH } from "@/lib/constants";
import type { FenceStyle } from "@/lib/park-geometry";
import { LeagueRanges } from "./LeagueRanges";
import { ParkDiagram } from "./ParkDiagram";
import { SurfaceBricks } from "./SurfaceBricks";
import { TeamRanges } from "./TeamRanges";
import { WeatherReport, type RelicState } from "./WeatherReport";
import s from "./dirt-diary.module.css";

/**
 * First load opens on the Durhamshire Badgers' park (owner's pick); Pineapple if they're not listed.
 * Every other league opens on the top team in its list.
 */
const DEFAULT_TEAM = "6805db0cac48194de3cd4056";
const DEFAULT_LEAGUE_NAME = "Pineapple";
const WALL_STYLES: Array<{ value: FenceStyle; label: string }> = [
  { value: "curved", label: "Curved" },
  { value: "straight", label: "Straight" },
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type LiveEntry = { status: "ready"; team: LiveBallpark } | { status: "error" };
// A picked park's live read is reused for a minute before picking it again reads it anew.
const LIVE_TTL_MS = 60 * 1000;

export function fullTeamName(team: Pick<BallparkTeam, "location" | "name">): string {
  return [team.location, team.name].filter(Boolean).join(" ");
}

export function formatAsOf(asOf: string | null): string {
  if (!asOf) return "";
  const m = asOf.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return `Data as of ${asOf.slice(0, 16)} UTC`;
  return `Data as of ${MONTHS[parseInt(m[2], 10) - 1] ?? m[2]} ${parseInt(m[3], 10)}, ${m[4]}:${m[5]} UTC`;
}

function splitTeams(teams: BallparkTeam[]): { custom: BallparkTeam[]; def: BallparkTeam[] } {
  const byName = (a: BallparkTeam, b: BallparkTeam) => fullTeamName(a).localeCompare(fullTeamName(b));
  return {
    custom: teams.filter((t) => t.config).sort(byName),
    def: teams.filter((t) => !t.config).sort(byName),
  };
}

// Who plays in a league as best known: its listed teams (as last read live, if read) less those whose live read puts
// them elsewhere, plus those whose live read puts them here.
function teamsIn(league: BallparkLeague, live: Record<string, LiveEntry>): BallparkTeam[] {
  const teams: BallparkTeam[] = [];
  for (const t of league.teams) {
    const e = live[t.id];
    if (e?.status !== "ready") teams.push(t);
    else if (e.team.leagueId === league.id) teams.push(e.team);
  }
  for (const e of Object.values(live)) {
    if (e.status === "ready" && e.team.leagueId === league.id && !league.teams.some((t) => t.id === e.team.id)) {
      teams.push(e.team);
    }
  }
  return teams;
}

// A league's opening team: the Badgers if they play there, else its top park.
function defaultTeam(teams: BallparkTeam[]): BallparkTeam | null {
  const badgers = teams.find((t) => t.id === DEFAULT_TEAM);
  if (badgers) return badgers;
  const { custom, def } = splitTeams(teams);
  return custom[0] ?? def[0] ?? null;
}

export function DirtDiaryView() {
  const searchParams = useSearchParams();
  const [payload, setPayload] = useState<BallparksPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [leagueId, setLeagueId] = useState<string | null>(() => searchParams.get("league"));
  const [teamId, setTeamId] = useState<string | null>(() => searchParams.get("team"));
  const [live, setLive] = useState<Record<string, LiveEntry>>({});
  const [fenceStyle, setFenceStyle] = useState<FenceStyle>("curved");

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

  // A named team (link or team picker), or the Badgers when no league was chosen, goes wherever the game has it now.
  // A league chosen by link or league picker stays put: its opening team skips teams known to have left it.
  const chosenLeague = payload?.leagues.find((l) => l.id === leagueId);
  const wantTeam = teamId ?? (chosenLeague ? null : DEFAULT_TEAM);
  // That team's live doc, once read. It names the team's league now, which can be newer than the list.
  const pickedLive = wantTeam ? live[wantTeam] : undefined;
  const picked = pickedLive?.status === "ready" ? pickedLive.team : null;

  // The team's live league, else the league listing it, else the chosen league, else Pineapple, else any league
  // with parks.
  const league = useMemo(() => {
    if (!payload || payload.leagues.length === 0) return null;
    return (
      (picked ? payload.leagues.find((l) => l.id === picked.leagueId) : undefined) ??
      (wantTeam ? payload.leagues.find((l) => l.teams.some((t) => t.id === wantTeam)) : undefined) ??
      chosenLeague ??
      payload.leagues.find((l) => l.name === DEFAULT_LEAGUE_NAME && l.teams.length > 0) ??
      payload.leagues.find((l) => l.teams.length > 0) ??
      payload.leagues[0]
    );
  }, [payload, wantTeam, chosenLeague, picked]);

  const here = useMemo(() => (league ? teamsIn(league, live) : []), [league, live]);
  // A team that moved here after the list was read isn't in it yet; its live doc stands in.
  const row = useMemo(
    () =>
      league
        ? (league.teams.find((t) => t.id === wantTeam) ?? (picked?.leagueId === league.id ? picked : undefined) ?? defaultTeam(here))
        : null,
    [league, wantTeam, picked, here],
  );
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

  // The park card reads the game API live and carries the relics. Picking a team again retries a
  // failed read and redoes one more than a minute old; a failed redo keeps the last good read.
  const liveEntry = selectedTeamId ? live[selectedTeamId] : undefined;
  const liveReadAt = useRef<Record<string, number>>({});
  useEffect(() => {
    if (!selectedTeamId) return;
    const id = selectedTeamId;
    const readAt = liveReadAt.current[id];
    if (readAt !== undefined && Date.now() - readAt < LIVE_TTL_MS) return;
    let cancelled = false;
    // no-cache: the browser must check with the server, never hand back a stale copy as a fresh read.
    fetch(`${BASE_PATH}/api/teams/${encodeURIComponent(id)}/ballpark`, { cache: "no-cache", signal: AbortSignal.timeout(30000) })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const team = (await res.json()) as LiveBallpark;
        if (cancelled) return;
        liveReadAt.current[id] = Date.now();
        setLive((cur) => ({ ...cur, [id]: { status: "ready", team } }));
      })
      .catch(() => {
        if (!cancelled) setLive((cur) => (cur[id]?.status === "ready" ? cur : { ...cur, [id]: { status: "error" } }));
      });
    return () => {
      cancelled = true;
    };
  }, [selectedTeamId]);

  // The league list can be up to 15 minutes old. The selected team's live doc replaces (or, after a move, joins)
  // the listed teams in the ranges and surface counts, so its park always sits inside its league's span.
  const liveTeam = liveEntry?.status === "ready" ? liveEntry.team : null;
  const foldIn = liveTeam && league && liveTeam.leagueId === league.id ? liveTeam : null;
  const leagueTeams = useMemo(() => {
    const teams = (league?.teams ?? []).map((t) => (foldIn && t.id === foldIn.id ? foldIn : t));
    return foldIn && !teams.includes(foldIn) ? [...teams, foldIn] : teams;
  }, [league, foldIn]);
  // The picker offers who plays here as best known, and always the team on screen.
  const groups = useMemo(() => splitTeams(row && !here.some((t) => t.id === row.id) ? [...here, row] : here), [here, row]);

  const header = (
    <div className={s["title-row"]}>
      <h1 className="sr-only">Debonair DIRT Diary</h1>
      <p className={s["page-lead"]}>Dimensions, Illumination, Relics &amp; Terrain for every ballpark</p>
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

  // A live doc naming a league that isn't listed can't be placed against any league's ranges; the listed park stands.
  const team: BallparkTeam | null = foldIn ?? row;
  const relicState: RelicState = !liveEntry
    ? { status: "loading" }
    : liveEntry.status === "error"
      ? { status: "error" }
      : { status: "ready", relics: liveEntry.team.relics };
  const isDefault = !team?.config;
  const park = team?.config ?? payload.probableDefault;
  const teamLabel = isDefault ? "Probable default" : team?.ballparkName || (team ? fullTeamName(team) : "");
  const sum = foldIn ? summarizeParks(leagueTeams) : league.summary;
  const gameRanges = foldIn
    ? summarizeParks(
        payload.leagues.flatMap((l) => (l.id === league.id ? leagueTeams : l.teams.filter((t) => t.id !== foldIn.id))),
      ).ranges
    : payload.game.ranges;

  return (
    <div className={s.root}>
      {header}

      <section className={s.card} aria-labelledby="league-ranges-heading">
        <div className={s["card-header"]}>
          <h2 id="league-ranges-heading" className={s["card-heading"]}>League ranges</h2>
          <span className={s["card-meta"]}>Game-wide scale &middot; league min / avg / max</span>
        </div>
        <LeagueRanges game={gameRanges} league={sum.ranges} park={park} isDefault={isDefault} teamLabel={teamLabel} />
      </section>

      <section className={`${s.card} ${s["ballpark-card"]}`} aria-labelledby="ballpark-title">
        <div className={s["ballpark-header"]}>
          <h2 id="ballpark-title" className={s["ballpark-title"]}>
            {team ? team.ballparkName || "Unnamed Ballpark" : "No active teams"}
          </h2>
          <div className={s["ballpark-controls"]}>
            <div className={s["team-select-group"]}>
              <label htmlFor="team-select" className={s["select-label"]}>Team</label>
              <select
                id="team-select"
                className={s["team-select"]}
                aria-label="Select team ballpark"
                value={selectedTeamId ?? ""}
                disabled={groups.custom.length + groups.def.length === 0}
                onChange={(e) => {
                  // Pin the league on screen: it may have been reached by following a moved team, not the league picker.
                  setLeagueId(league.id);
                  setTeamId(e.target.value);
                }}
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
            <div className={s["wall-toggle-group"]}>
              <span id="wall-toggle-label" className={s["select-label"]}>Wall</span>
              <div className={s["wall-toggle"]} role="group" aria-labelledby="wall-toggle-label" data-testid="wall-toggle">
                {WALL_STYLES.map((w) => (
                  <button
                    key={w.value}
                    type="button"
                    className={`${s["wall-btn"]}${fenceStyle === w.value ? ` ${s["is-active"]}` : ""}`}
                    aria-pressed={fenceStyle === w.value}
                    onClick={() => setFenceStyle(w.value)}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>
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
            <ParkDiagram config={park} isDefault={isDefault} fenceStyle={fenceStyle} />
            <SurfaceBricks surfaces={sum.surfaces} leagueName={league.name} />
          </>
        ) : (
          <p className={s["status-line"]}>No team in this league has played a game this season.</p>
        )}
        <TeamRanges teamId={selectedTeamId} />
      </section>
    </div>
  );
}
