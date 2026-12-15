/**
 * Direct MMOLB game API client.
 *
 * Fetches live player/team data from mmolb.com when MMOLDB is stale or broken.
 * All endpoints are unauthenticated GET requests returning JSON.
 */

const MMOLB_API_BASE = "https://mmolb.com/api";
const API_TIMEOUT_MS = 10_000;

// ── Error types ──

export class MmolbApiNotFoundError extends Error {
  constructor(endpoint: string) {
    super(`MMOLB API 404: ${endpoint}`);
    this.name = "MmolbApiNotFoundError";
  }
}

// ── Raw API response types (PascalCase, matching MMOLB JSON) ──

export interface MmolbApiAttributeBonus {
  amount: number;
  attribute: string;
  source: string;
}

export interface MmolbApiBoonEntry {
  Name: string;
  Description: string;
  Emoji: string;
}

export interface MmolbApiScheduledLevelUp {
  choice: { amount: number; attribute: string; label: string; type: string };
  level: number;
  scheduled_at: string;
}

export interface MmolbApiAugment {
  amount: number;
  attribute: string;
  augment_name: string;
  timestamp: string;
}

export interface MmolbApiPlayer {
  _id: string;
  FirstName: string;
  LastName: string;
  Level: number;
  Position: string;
  PositionType: "Batter" | "Pitcher";
  TeamID: string;
  BaseAttributeBonuses: MmolbApiAttributeBonus[];
  ScheduledLevelUps: MmolbApiScheduledLevelUp[];
  AugmentHistory: MmolbApiAugment[];
  LesserBoon?: MmolbApiBoonEntry[];
  LesserBoons?: MmolbApiBoonEntry[];
  GreaterBoon?: MmolbApiBoonEntry[];
  GreaterBoons?: MmolbApiBoonEntry[];
  Modification?: MmolbApiBoonEntry[];
  Modifications?: MmolbApiBoonEntry[];
  PitchTypes: string[];
  PitchSelection: number[];
  LesserDurability: number;
  GreaterDurability: number;
  Stats?: Record<string, Record<string, number>>;
  Birthseason?: number;
  Birthday?: number | string; // "Preseason" for non-recomps, numeric day for mid-season recomps
  Equipment?: Record<string, {
    Slot: string;
    Name: string;
    Emoji: string;
    Effects: { Attribute: string; Tier: number; Type: string; Value: number }[];
  }>;
}

export interface MmolbApiTeamPlayer {
  PlayerID: string;
  FirstName: string;
  LastName: string;
  Level: number;
  Position: string;
  PositionType: "Batter" | "Pitcher";
  Slot: string;
  SlotLabel: string;
  SlotType: string;
}

export interface MmolbApiTeam {
  _id: string;
  Name: string;
  Emoji: string;
  Location: string;
  Players: MmolbApiTeamPlayer[];
  Bench: {
    Batters: MmolbApiTeamPlayer[];
    Pitchers: MmolbApiTeamPlayer[];
  };
}

// ── Fetch helpers ──

async function apiFetch<T>(path: string, timeoutMs = API_TIMEOUT_MS): Promise<T> {
  const url = `${MMOLB_API_BASE}${path}`;
  const start = performance.now();

  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const ms = (performance.now() - start).toFixed(1);
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[mmolb-api] ${path} FAILED ${ms}ms: ${msg}`);
    throw err;
  }

  const ms = (performance.now() - start).toFixed(1);

  if (res.status === 404) {
    console.warn(`[mmolb-api] ${path} 404 ${ms}ms`);
    throw new MmolbApiNotFoundError(path);
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error(`[mmolb-api] ${path} ${res.status} ${ms}ms: ${body.slice(0, 200)}`);
    throw new Error(`MMOLB API ${res.status}: ${path}`);
  }

  if (process.env.NODE_ENV !== "production" || Number(ms) > 500) {
    console.log(`[mmolb-api] ${path} ${res.status} ${ms}ms`);
  }

  return res.json() as Promise<T>;
}

// ── Player record types ──

export interface MmolbApiPlayerRecord {
  FirstName: string;
  LastName: string;
  PlayerID: string;
  Season: number;
  SeasonID: string;
  SeasonStatus: string;
  Stats: Record<string, Record<string, number>>;
  _id: string;
}

// ── Public API ──

export function fetchPlayer(id: string): Promise<MmolbApiPlayer> {
  return apiFetch<MmolbApiPlayer>(`/player/${id}`);
}

export function fetchTeam(id: string): Promise<MmolbApiTeam> {
  return apiFetch<MmolbApiTeam>(`/team/${id}`);
}

export interface MmolbApiBallparkConfig {
  PlayingSurface: string;
  LeftFieldDepth: number;
  CenterFieldDepth: number;
  RightFieldDepth: number;
  WallHeight: number;
  BasepathLength: number;
  FoulTerritoryLine: number;
  Lighting: number;
}

/** The ballpark fields of a team doc. BallparkConfig is null until a team changes a setting. */
export interface MmolbApiTeamBallpark {
  _id: string;
  Name: string;
  Location: string;
  Emoji: string;
  Color: string;
  League: string;
  BallparkName: string | null;
  BallparkConfig: MmolbApiBallparkConfig | null;
  /** Equipped relic ids like "greater-shining", "lesser-joyful"; null when none. */
  BallparkRelics: string[] | null;
}

export function fetchTeamBallpark(id: string): Promise<MmolbApiTeamBallpark> {
  return apiFetch<MmolbApiTeamBallpark>(`/team/${id}`);
}

/** A team doc from the bulk /teams endpoint: the same fields minus League and relics. */
export type MmolbApiTeamBrief = Omit<MmolbApiTeamBallpark, "League" | "BallparkRelics">;

/** Up to 100 teams per call; unknown ids are left out of the reply. */
export function fetchTeamsBrief(ids: string[]): Promise<{ teams: MmolbApiTeamBrief[] }> {
  return apiFetch<{ teams: MmolbApiTeamBrief[] }>(`/teams?ids=${ids.join(",")}`);
}

export interface MmolbApiLeague {
  Name: string;
  Emoji: string;
  Color: string;
  LeagueType: string;
  /** Every team in the league, active or not. */
  Teams: string[];
}

export function fetchLeague(id: string): Promise<MmolbApiLeague> {
  return apiFetch<MmolbApiLeague>(`/league/${id}`);
}

export function fetchPlayerRecord(id: string): Promise<{ records: MmolbApiPlayerRecord[] }> {
  return apiFetch<{ records: MmolbApiPlayerRecord[] }>(`/playerrecord/${id}`);
}

export interface MmolbApiFeedEntry {
  _id: string;
  ts: string;
  type: string;
  text: string;
  season?: number;
  status?: string;
  day?: number;
}

export interface MmolbApiFeed {
  feed: MmolbApiFeedEntry[];
  has_more?: boolean;
}

// The feed is optional evidence, so it gets a short leash: a hung feed must not
// stretch a player load or the Plotter's per-batch wait.
const FEED_TIMEOUT_MS = 3_000;

/** One player's own event feed (augments, salon visits, recomposes), newest first. */
export function fetchPlayerFeed(id: string): Promise<MmolbApiFeed> {
  return apiFetch<MmolbApiFeed>(`/feed?player=${id}&limit=100`, FEED_TIMEOUT_MS);
}

export interface MmolbApiState {
  SeasonID: string;
  Day: number;
  SeasonStatus: string;
  GreaterLeagues: string[];
  LesserLeagues: string[];
}

let cachedState: { data: MmolbApiState; expires: number } | null = null;

export async function fetchState(): Promise<MmolbApiState> {
  if (cachedState && cachedState.expires > Date.now()) return cachedState.data;
  const data = await apiFetch<MmolbApiState>("/state");
  cachedState = { data, expires: Date.now() + 30 * 60 * 1000 }; // 30 min cache
  return data;
}

let seasonNumbers = new Map<string, number>();

/** The live season's number: /state's SeasonID looked up in /seasons (re-read when a new season appears). */
export async function fetchSeasonNumber(): Promise<number> {
  const { SeasonID } = await fetchState();
  if (!seasonNumbers.has(SeasonID)) {
    const { seasons } = await apiFetch<{ seasons: Array<{ season_id: string; season_number: number }> }>("/seasons");
    seasonNumbers = new Map(seasons.map((s) => [s.season_id, s.season_number]));
  }
  const number = seasonNumbers.get(SeasonID);
  if (number === undefined) throw new Error(`MMOLB season ${SeasonID} is not in /seasons`);
  return number;
}
