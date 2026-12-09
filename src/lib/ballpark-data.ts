import pool from "./db";
import {
  PROBABLE_DEFAULT,
  summarizeParks,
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
  /** Latest MMOLDB team or ballpark change, UTC ISO. MMOLDB refreshes about daily. */
  asOf: string | null;
  season: number;
  game: ParkSummary;
  leagues: BallparkLeague[];
  probableDefault: ParkConfig;
}

const CACHE_MS = 60 * 60 * 1000;

let cached: { data: BallparksPayload; expires: number } | null = null;
let pending: Promise<BallparksPayload> | null = null;

// Active = played at least one game in the newest season MMOLDB has games for.
const TEAMS_SQL = `
with season as (select max(season) as s from data.games),
active as (
  select home_team_mmolb_id as team_id from data.games where season = (select s from season)
  union
  select away_team_mmolb_id from data.games where season = (select s from season)
)
select tv.mmolb_team_id, tv.mmolb_league_id, tv.location, tv.name, tv.emoji, tv.color, tv.ballpark_name,
  ps.display_name as surface, b.left_field_depth, b.center_field_depth, b.right_field_depth,
  b.wall_height, b.basepath_length, b.foul_territory_line, b.lighting
from active a
join data.team_versions tv on tv.mmolb_team_id = a.team_id and tv.valid_until is null
left join data.ballpark_config_versions b on b.mmolb_team_id = a.team_id and b.valid_until is null
left join taxa.playing_surface ps on ps.id = b.playing_surface
order by tv.location, tv.name`;

const LEAGUES_SQL = `select mmolb_league_id, name, emoji, color, league_type from taxa.leagues order by id`;

const META_SQL = `
select (select max(season) from data.games) as season,
  to_char(greatest(
    (select max(valid_from) from data.team_versions),
    (select max(valid_from) from data.ballpark_config_versions)
  ), 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as as_of`;

interface TeamRow {
  mmolb_team_id: string;
  mmolb_league_id: string | null;
  location: string | null;
  name: string | null;
  emoji: string | null;
  color: string | null;
  ballpark_name: string | null;
  surface: string | null;
  left_field_depth: number | null;
  center_field_depth: number | null;
  right_field_depth: number | null;
  wall_height: number | null;
  basepath_length: number | null;
  foul_territory_line: number | null;
  lighting: number | null;
}

interface LeagueRow {
  mmolb_league_id: string;
  name: string;
  emoji: string;
  color: string;
  league_type: string;
}

function toTeam(r: TeamRow): BallparkTeam {
  return {
    id: r.mmolb_team_id,
    leagueId: r.mmolb_league_id ?? "",
    location: r.location ?? "",
    name: r.name ?? "",
    emoji: r.emoji ?? "",
    color: r.color ?? "",
    ballparkName: r.ballpark_name,
    config:
      r.surface === null
        ? null
        : {
            surface: r.surface,
            leftField: Number(r.left_field_depth),
            centerField: Number(r.center_field_depth),
            rightField: Number(r.right_field_depth),
            wallHeight: Number(r.wall_height),
            basepathLength: Number(r.basepath_length),
            foulTerritoryLine: Number(r.foul_territory_line),
            lighting: Number(r.lighting),
          },
  };
}

async function load(): Promise<BallparksPayload> {
  const [teamsRes, leaguesRes, metaRes] = await Promise.all([
    pool.query<TeamRow>(TEAMS_SQL),
    pool.query<LeagueRow>(LEAGUES_SQL),
    pool.query<{ season: number; as_of: string | null }>(META_SQL),
  ]);

  const byLeague = new Map<string, BallparkTeam[]>();
  for (const row of teamsRes.rows) {
    const team = toTeam(row);
    const list = byLeague.get(team.leagueId);
    if (list) list.push(team);
    else byLeague.set(team.leagueId, [team]);
  }

  const leagues: BallparkLeague[] = leaguesRes.rows
    .map((l) => {
      const teams = byLeague.get(l.mmolb_league_id) ?? [];
      return {
        id: l.mmolb_league_id,
        name: l.name,
        emoji: l.emoji,
        color: l.color,
        type: l.league_type === "Greater" ? ("Greater" as const) : ("Lesser" as const),
        summary: summarizeParks(teams),
        teams,
      };
    })
    .sort((a, b) => (a.type === b.type ? 0 : a.type === "Greater" ? -1 : 1));

  // Game-wide scale: every active team in a known league.
  const allTeams = leagues.flatMap((l) => l.teams);

  return {
    asOf: metaRes.rows[0]?.as_of ?? null,
    season: Number(metaRes.rows[0]?.season),
    game: summarizeParks(allTeams),
    leagues,
    probableDefault: PROBABLE_DEFAULT,
  };
}

/** All leagues' ballpark data, cached for an hour. Serves the last good copy if MMOLDB fails. */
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
