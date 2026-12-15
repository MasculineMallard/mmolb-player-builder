import pool from "./db";
import { fetchLeague, fetchState, fetchTeamsBrief } from "./mmolb-api";
import {
  PROBABLE_DEFAULT,
  summarizeParks,
  teamFromApi,
  type BallparkTeam,
  type ParkConfig,
  type ParkSummary,
} from "./ballpark";

export interface BallparkLeague {
  id: string;
  name: string;
  emoji: string;
  color: string;
  type: "Greater" | "Lesser";
  summary: ParkSummary;
  /** Active teams only (played at least one game this season). */
  teams: BallparkTeam[];
}

export interface BallparksPayload {
  /** When the game API was read for these teams, UTC ISO. */
  asOf: string | null;
  season: number;
  game: ParkSummary;
  leagues: BallparkLeague[];
  probableDefault: ParkConfig;
}

// Names, league moves and park changes show up within this window.
const CACHE_MS = 15 * 60 * 1000;
const TEAMS_PER_CALL = 100;

let cached: { data: BallparksPayload; expires: number } | null = null;
let pending: Promise<BallparksPayload> | null = null;

// MMOLDB only decides who is active: played at least one game in the newest season it has games for.
// Its team and ballpark tables can lag by days (stalled 2026-12-09 to at least 12-15), so names,
// leagues and park settings come from the game API.
const ACTIVE_SQL = `
with season as (select max(season) as s from data.games)
select home_team_mmolb_id as team_id from data.games where season = (select s from season)
union
select away_team_mmolb_id from data.games where season = (select s from season)`;

const SEASON_SQL = `select max(season) as season from data.games`;

async function load(): Promise<BallparksPayload> {
  const [activeRes, seasonRes, state] = await Promise.all([
    pool.query<{ team_id: string }>(ACTIVE_SQL),
    pool.query<{ season: number }>(SEASON_SQL),
    fetchState(),
  ]);
  const active = new Set(activeRes.rows.map((r) => r.team_id));

  // League membership is read from the leagues themselves, so a team that moved is listed once, in its new league.
  const leagueIds = [...state.GreaterLeagues, ...state.LesserLeagues];
  const leagueDocs = await Promise.all(leagueIds.map((id) => fetchLeague(id)));
  const leagueOf = new Map<string, string>();
  leagueDocs.forEach((doc, i) => {
    for (const teamId of doc.Teams) if (active.has(teamId)) leagueOf.set(teamId, leagueIds[i]);
  });

  const ids = [...leagueOf.keys()];
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += TEAMS_PER_CALL) batches.push(ids.slice(i, i + TEAMS_PER_CALL));
  const docs = (await Promise.all(batches.map((batch) => fetchTeamsBrief(batch)))).flatMap((r) => r.teams);

  const byLeague = new Map<string, BallparkTeam[]>();
  for (const doc of docs) {
    const leagueId = leagueOf.get(doc._id);
    if (!leagueId) continue;
    const team = teamFromApi(doc, leagueId);
    const list = byLeague.get(leagueId);
    if (list) list.push(team);
    else byLeague.set(leagueId, [team]);
  }

  // The game lists Greater leagues first.
  const leagues: BallparkLeague[] = leagueDocs.map((doc, i) => {
    const teams = (byLeague.get(leagueIds[i]) ?? []).sort(
      (a, b) => a.location.localeCompare(b.location) || a.name.localeCompare(b.name),
    );
    return {
      id: leagueIds[i],
      name: doc.Name,
      emoji: doc.Emoji,
      color: doc.Color,
      type: doc.LeagueType === "Greater" ? "Greater" : "Lesser",
      summary: summarizeParks(teams),
      teams,
    };
  });

  // Game-wide scale: every active team in a league.
  const allTeams = leagues.flatMap((l) => l.teams);

  return {
    asOf: new Date().toISOString(),
    season: Number(seasonRes.rows[0]?.season),
    game: summarizeParks(allTeams),
    leagues,
    probableDefault: PROBABLE_DEFAULT,
  };
}

/** All leagues' ballpark data, cached for 15 minutes. Serves the last good copy if a refresh fails. */
export async function getBallparks(): Promise<BallparksPayload> {
  if (cached && cached.expires > Date.now()) return cached.data;
  if (pending) return pending;

  pending = load()
    .then((data) => {
      cached = { data, expires: Date.now() + CACHE_MS };
      return data;
    })
    .catch((err) => {
      if (cached) {
        console.error("Ballparks refresh failed, serving cached copy:", err instanceof Error ? err.message : String(err));
        return cached.data;
      }
      throw err;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}
