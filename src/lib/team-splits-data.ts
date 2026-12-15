import pool from "./db";
import type { SeasonSample, TeamSample } from "./team-splits";

// Check the game list on every load. Late scores and season rollovers must
// invalidate the sample even if the latest day hasn't changed.
const GAMES = `
with current_season as (select max(season) as season from data.games)
select c.season as current_season, g.id::text as id, g.season, g.day,
       g.home_team_mmolb_id = $1 as home, g.from_version::text as version,
       g.home_team_final_score as home_score, g.away_team_final_score as away_score
from current_season c
left join data.games g on g.season in (c.season - 1, c.season)
  and (g.home_team_mmolb_id = $1 or g.away_team_mmolb_id = $1)
  and g.day between 1 and 240 and g.superstar_day is null and not g.is_ongoing
order by g.season, g.day, g.id`;

// Aggregate runners separately so multiple runners never multiply pitch counts.
const HALVES = `
with plays as materialized (
  select e.id, e.game_id, e.top_of_inning, e.event_type, e.hit_base,
         e.pitch_zone, e.fair_ball_type
  from data.events e where e.game_id = any($1::bigint[])
), batting as (
  select e.game_id, e.top_of_inning,
    count(*) filter (where t.ends_plate_appearance)::int as pa,
    count(*) filter (where t.is_hit or t.name in ('Walk','HitByPitch'))::int as reached,
    count(*) filter (where t.name = 'HomeRun')::int as hr,
    count(*) filter (where t.name = 'Walk')::int as bb,
    count(*) filter (where t.is_strikeout)::int as k,
    count(*) filter (where e.pitch_zone > 9 and t.batter_swung)::int as chase,
    count(*) filter (where e.pitch_zone > 9)::int as outside_zone,
    count(*) filter (where fb.name = 'GroundBall' and t.is_hit)::int as gb_hits,
    count(*) filter (where fb.name = 'GroundBall')::int as gb,
    count(*) filter (where t.is_hit and e.hit_base = 2)::int as doubles
  from plays e
  join taxa.event_type t on t.id = e.event_type
  left join taxa.fair_ball_type fb on fb.id = e.fair_ball_type
  group by e.game_id, e.top_of_inning
), running as (
  select e.game_id, e.top_of_inning,
    count(*) filter (where b.steal and not b.is_out)::int as steals,
    count(*) filter (where b.steal)::int as attempts,
    count(*) filter (where e.event_type = 5 and e.hit_base = 1 and b.base_before = 1
                     and not b.is_out and b.base_after in (3,0))::int as advances,
    count(*) filter (where e.event_type = 5 and e.hit_base = 1 and b.base_before = 1)::int as chances
  from plays e join data.event_baserunners b on b.event_id = e.id
  group by e.game_id, e.top_of_inning
)
select a.game_id::text as id, a.top_of_inning as visiting,
       array[a.pa, a.reached, a.hr, a.bb, a.k, a.chase, a.outside_zone,
             a.gb_hits, a.gb, a.doubles, coalesce(r.steals,0), coalesce(r.attempts,0),
             coalesce(r.advances,0), coalesce(r.chances,0)] as counts
from batting a left join running r using (game_id, top_of_inning)
where a.pa > 0`;

interface Game {
  current_season: number;
  id: string | null;
  season: number;
  day: number;
  home: boolean;
  version: string;
  home_score: number | null;
  away_score: number | null;
}
interface Half { id: string; visiting: boolean; counts: number[] }

const pending = new Map<string, Promise<TeamSample>>();
const cache = new Map<string, { signature: string; sample: TeamSample; expires: number }>();

async function load(id: string): Promise<TeamSample> {
  const { rows } = await pool.query<Game>(GAMES, [id]);
  const current = Number(rows[0]?.current_season);
  if (!Number.isInteger(current) || current < 2) throw new Error("No season available");
  const signature = JSON.stringify(rows);
  const saved = cache.get(id);
  if (saved && saved.signature === signature && saved.expires > Date.now()) return saved.sample;

  const seasons: Record<number, SeasonSample> = {};
  for (const year of [current - 1, current]) {
    seasons[year] = { home: 0, away: 0, games: [], lastDay: 0, omitted: 0, record: { home: { w: 0, l: 0 }, away: { w: 0, l: 0 } } };
  }
  const games = rows.filter(g => g.id !== null);
  const ids = games.filter(g => g.home_score !== null && g.away_score !== null).map(g => g.id);
  const sides = new Map<string, number[]>();
  if (ids.length) {
    const halves = await pool.query<Half>(HALVES, [ids]);
    for (const h of halves.rows) sides.set(h.id + (h.visiting ? "v" : "h"), h.counts);
  }
  // The permutation test expects each season's home games first.
  for (const g of games.sort((a, b) => Number(b.home) - Number(a.home))) {
    const season = seasons[g.season];
    // The record counts every final, even one whose play-by-play is incomplete; a tie counts neither way.
    if (g.home_score !== null && g.away_score !== null) {
      const ours = Number(g.home ? g.home_score : g.away_score), theirs = Number(g.home ? g.away_score : g.home_score);
      const side = season.record[g.home ? "home" : "away"];
      if (ours > theirs) side.w++;
      else if (ours < theirs) side.l++;
    }
    const host = sides.get(g.id + "h"), visitor = sides.get(g.id + "v");
    if (!host || !visitor || g.home_score === null || g.away_score === null) {
      season.omitted++;
      continue;
    }
    const [bat, pitch] = g.home ? [host, visitor] : [visitor, host];
    const runs = g.home ? g.home_score : g.away_score;
    const allowed = g.home ? g.away_score : g.home_score;
    season.games.push([
      bat[0], Number(runs), ...bat.slice(1, 5), pitch[0], Number(allowed), ...pitch.slice(1, 5),
      ...bat.slice(5), ...pitch.slice(5),
    ]);
    season[g.home ? "home" : "away"]++;
    season.lastDay = Math.max(season.lastDay, g.day);
  }
  const sample = { id, currentSeason: current, seasons };
  // Periodically re-read unchanged games in case play-by-play was corrected.
  if (games.length && sides.size === ids.length * 2) {
    const oldest = cache.keys().next().value;
    if (cache.size >= 128 && oldest !== undefined) cache.delete(oldest);
    cache.set(id, { signature, sample, expires: Date.now() + 5 * 60_000 });
  }
  return sample;
}

export function getTeamSplits(id: string): Promise<TeamSample> {
  const inflight = pending.get(id);
  if (inflight) return inflight;
  const request = load(id).finally(() => pending.delete(id));
  pending.set(id, request);
  return request;
}
