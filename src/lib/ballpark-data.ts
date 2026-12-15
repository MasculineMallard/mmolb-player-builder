import pool from "./db";
import {
  fetchLeague,
  fetchState,
  fetchTeamBallpark,
  fetchTeamsBrief,
  MmolbApiNotFoundError,
  type MmolbApiTeamBrief,
} from "./mmolb-api";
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
// After a failed refresh, keep serving the last good copy this long before trying again.
const RETRY_MS = 60 * 1000;
const TEAMS_PER_CALL = 100;
// More teams than this needing a one-by-one read means the bulk reply is broken: keep the last good copy instead.
const MAX_RECHECKS = 20;

let cached: { data: BallparksPayload; expires: number } | null = null;
let pending: Promise<BallparksPayload> | null = null;

// MMOLDB only decides who is active: played at least one game in the newest season it has games for
// (until a new season's first game reaches MMOLDB, last season's teams count). Season and teams come
// from one query so they can't straddle a rollover. MMOLDB's team and ballpark tables can lag by days
// (stalled 2026-12-09 to at least 12-15), so names, leagues and park settings come from the game API.
const ACTIVE_SQL = `
with season as (select max(season) as s from data.games)
select s as season, array(
  select home_team_mmolb_id from data.games where season = s
  union
  select away_team_mmolb_id from data.games where season = s
) as team_ids
from season`;

async function load(): Promise<BallparksPayload> {
  const [activeRes, state] = await Promise.all([
    pool.query<{ season: number | null; team_ids: string[] }>(ACTIVE_SQL),
    fetchState(),
  ]);
  const active = new Set(activeRes.rows[0]?.team_ids ?? []);

  // League membership is read from the leagues themselves, so a team that moved is listed in its new league.
  const leagueIds = [...state.GreaterLeagues, ...state.LesserLeagues];
  const leagueDocs = await Promise.all(leagueIds.map((id) => fetchLeague(id)));
  const listedIn = new Map<string, string[]>();
  leagueDocs.forEach((doc, i) => {
    for (const teamId of doc.Teams) {
      if (active.has(teamId)) listedIn.set(teamId, [...(listedIn.get(teamId) ?? []), leagueIds[i]]);
    }
  });

  const ids = [...listedIn.keys()];
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += TEAMS_PER_CALL) batches.push(ids.slice(i, i + TEAMS_PER_CALL));
  const docs = new Map<string, MmolbApiTeamBrief>();
  for (const reply of await Promise.all(batches.map((batch) => fetchTeamsBrief(batch)))) {
    for (const doc of reply.teams) docs.set(doc._id, doc);
  }

  // A team the bulk reply left out, or one listed by two leagues mid-move, is read on its own; its doc names its league.
  const leagueOf = new Map<string, string>();
  const recheck: string[] = [];
  for (const [id, leagues] of listedIn) {
    if (docs.has(id) && leagues.length === 1) leagueOf.set(id, leagues[0]);
    else recheck.push(id);
  }
  if (recheck.length > MAX_RECHECKS) throw new Error(`${recheck.length} teams missing or listed twice; keeping the last copy`);
  const singles = await Promise.all(
    recheck.map((id) =>
      fetchTeamBallpark(id).catch((err: unknown) => {
        if (err instanceof MmolbApiNotFoundError) return null; // gone since its league was read
        throw err;
      }),
    ),
  );
  singles.forEach((doc, i) => {
    // Only the team asked for, placed only in a league the game lists; anything else (a Superstar or brand-new
    // league) stays out rather than being guessed into a list.
    if (!doc || doc._id !== recheck[i] || !leagueIds.includes(doc.League)) return;
    docs.set(doc._id, doc);
    leagueOf.set(doc._id, doc.League);
  });

  const byLeague = new Map<string, BallparkTeam[]>();
  for (const [id, leagueId] of leagueOf) {
    const doc = docs.get(id);
    if (!doc) continue;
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
    season: Number(activeRes.rows[0]?.season),
    game: summarizeParks(allTeams),
    leagues,
    probableDefault: PROBABLE_DEFAULT,
  };
}

/** All leagues' ballpark data, cached for 15 minutes. A failed refresh serves the last good copy and retries a minute later. */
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
        cached = { data: cached.data, expires: Date.now() + RETRY_MS };
        return cached.data;
      }
      throw err;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}
