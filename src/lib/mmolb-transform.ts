/**
 * Transform MMOLB API responses into existing app types.
 *
 * Pure functions, no side effects. Stat computation matches the game UI's
 * "base stats" view (Equipment OFF, Boons OFF):
 *   BaseAttributeBonuses + ScheduledLevelUps + AugmentHistory
 *
 * Verified against Mariana Bach (level 25) screenshot comparison:
 *   Intimidation=350, Cunning=299, Acrobatics=252, Contact=50 (augment).
 */

import { POSITION_ORDER } from "./constants";
import type { PlayerData, PitchData, RosterPlayer, PlayerEquipment, ItemEffect, EquipmentSlot } from "./types";
import type { GameStats } from "./evaluator-types";
import type {
  MmolbApiFeed,
  MmolbApiFeedEntry,
  MmolbApiPlayer,
  MmolbApiPlayerRecord,
  MmolbApiTeam,
  MmolbApiTeamPlayer,
} from "./mmolb-api";

const STAT_SCALE = 100; // matches DB_STAT_SCALE in query-utils.ts

/** Minimal shape of the three attribute sources a player payload carries. */
export interface RawAttributeSources {
  BaseAttributeBonuses?: { attribute: string; amount: number }[];
  ScheduledLevelUps?: { choice?: { type?: string; attribute?: string; amount?: number } }[];
  AugmentHistory?: { attribute: string; amount: number }[];
}

/**
 * Build the "base stats" map (Equipment OFF, Boons OFF) from the three API
 * attribute sources. Screenshot-verified against a real level-25 player.
 *
 * Single source of truth shared by the player transform AND the live-percentile
 * builder, so evaluated players and the percentile baseline use identical
 * attribute math. (Reading any other level-up field, e.g. AppliedLevelUps,
 * either double-counts points already in BaseAttributeBonuses or drops the
 * scheduled-not-yet-applied ones.)
 *   BaseAttributeBonuses: base generation + already-applied level-ups (+ defense bonuses)
 *   ScheduledLevelUps: chosen but not-yet-applied level-ups (boon choices excluded)
 *   AugmentHistory: augment attribute changes
 */
export function buildBaseStatMap(raw: RawAttributeSources): Record<string, number> {
  const sums = new Map<string, number>();

  const add = (attr: string, amount: number) => {
    const key = attr.toLowerCase();
    sums.set(key, (sums.get(key) ?? 0) + amount);
  };

  for (const b of raw.BaseAttributeBonuses ?? []) {
    add(b.attribute, b.amount);
  }

  for (const s of raw.ScheduledLevelUps ?? []) {
    // Exclude boon choices (levels 10/20/30) -- they don't add to base stats
    if (s.choice?.type === "boon") continue;
    if (s.choice?.attribute != null && s.choice?.amount != null) {
      add(s.choice.attribute, s.choice.amount);
    }
  }

  for (const a of raw.AugmentHistory ?? []) {
    if (a.attribute != null && a.amount != null) {
      add(a.attribute, a.amount);
    }
  }

  const stats: Record<string, number> = {};
  for (const [key, total] of sums) {
    stats[key] = Math.min(Math.round(total * STAT_SCALE), 1000);
  }
  return stats;
}

function buildStatMap(raw: MmolbApiPlayer): Record<string, number> {
  return buildBaseStatMap(raw);
}

/** Convert API LesserDurability to 0-5 pip scale. Verified: API returns 0-5 directly. */
function normalizeDurability(value: number | undefined): number {
  const d = value ?? 5;
  if (d > 5) {
    console.warn(`[mmolb-transform] Unexpected LesserDurability ${d} (expected 0-5). Clamping.`);
  }
  return Math.min(Math.max(Math.round(d), 0), 5);
}

/**
 * Filter out playerrecord entries that belong to a previous incarnation.
 *
 * Between-season Recomps: any record from a season before Birthseason
 * belongs to a previous incarnation and should be excluded.
 *
 * Mid-season Recomps (Birthday > 1): the Birthseason record itself has
 * merged stats from both incarnations. We can't split those, so we keep
 * the record but flag the player as recomped via wasRecompedThisSeason.
 */
function filterPreRecompRecords(
  raw: MmolbApiPlayer,
  records: MmolbApiPlayerRecord[],
): MmolbApiPlayerRecord[] {
  const birthseason = raw.Birthseason;
  if (birthseason == null || records.length === 0) return records;
  return records.filter((r) => r.Season >= birthseason);
}

/**
 * Check if a player was recomposed mid-season.
 * Recomped players have Birthseason = current season AND Birthday > 1 (not there from the start).
 * Their season stats are from a different build and shouldn't be used.
 */
/**
 * Check if a player was recomposed mid-season in the CURRENT season.
 *
 * A Birthday other than "Preseason" (a numeric mid-season day, OR a later-phase
 * sentinel the API also puts in this field such as "Offseason" / "Postseason ...")
 * AND a Birthseason matching the current season means this incarnation was
 * (re)created after the season's start. The season's playerrecord/Stats still
 * carry the old incarnation's production (same-name recomp), so they're tainted.
 *
 * Players recomped in prior seasons have played full seasons since and
 * their stats are valid.
 *
 * Birthday = "Preseason" (or day <= 1) means they've been here since the start:
 * not recomped. NB the guard must NOT treat every non-numeric Birthday as benign —
 * "Offseason"/"Postseason" are recomp-after-the-fact, not season-start.
 *
 * Birthseason/Birthday alone can't tell a recomp from a player who was simply
 * CREATED mid-season (new signings, callups) — both reset those fields. A recomp
 * keeps the same PlayerID, so the previous incarnation's seasons are still in
 * playerrecord; a brand-new player has no history before Birthseason and its
 * stats are entirely its own. Requires the UNFILTERED records: the pre-recomp
 * rows that prove this are exactly what filterPreRecompRecords strips.
 *
 * Derives the current season number from playerrecord data (matching the
 * live SeasonID) so this doesn't break on season rollover.
 */
export function wasRecompedThisSeason(
  raw: MmolbApiPlayer,
  playerRecords?: MmolbApiPlayerRecord[],
  currentSeasonId?: string,
  _currentDay?: number,
): boolean {
  // "Preseason" / day <= 1 / missing = present since the season's start, never a
  // recomp. Any other value (a numeric mid-season day, or a phase sentinel like
  // "Offseason"/"Postseason ...") means born after the season started — a recomp
  // only if prior-season records exist (checked below).
  const bd = raw.Birthday;
  if (bd == null) return false;
  if (typeof bd === "number" && bd <= 1) return false;
  if (bd === "Preseason") return false;
  const birthseason = raw.Birthseason;
  if (birthseason == null) return false;

  // Derive current season number from playerrecord if possible
  let currentSeasonNumber: number | undefined;
  if (playerRecords && currentSeasonId) {
    const match = playerRecords.find((r) => r.SeasonID === currentSeasonId);
    if (match) currentSeasonNumber = match.Season;
  }
  if (!playerRecords || birthseason !== currentSeasonNumber) return false;

  return playerRecords.some((r) => r.Season < birthseason);
}

/** A feed event saying "X was Recomposed into Y". */
export function isRecomposeEntry(entry: MmolbApiFeedEntry): boolean {
  return / was Recomposed into /.test(entry.text ?? "");
}

/**
 * When this player was last recomposed, read from their own feed: the time of the
 * newest "X was Recomposed into Y" event. A recompose keeps the player ID, so this
 * is what tells one player from the next. null = the whole feed has no recompose;
 * undefined = can't tell (feed missing, or only partly loaded with none on the page).
 */
export function latestRecomposeAt(feed: MmolbApiFeed | null | undefined): string | null | undefined {
  if (!feed || !Array.isArray(feed.feed)) return undefined;
  let latest: string | null = null;
  for (const entry of feed.feed) {
    if (!isRecomposeEntry(entry) || !entry.ts) continue;
    if (latest == null || Date.parse(entry.ts) > Date.parse(latest)) latest = entry.ts;
  }
  if (latest == null && feed.has_more) return undefined;
  return latest;
}

/** Map API slot keys to our canonical lowercase keys */
const SLOT_KEY_MAP: Record<string, string> = {
  Head: "head", Body: "body", Hands: "hands", Feet: "feet",
  Accessory: "charm", // batter accessory = charm
};

export function transformEquipment(raw: MmolbApiPlayer): PlayerEquipment | undefined {
  if (!raw.Equipment) return undefined;
  const equipment: PlayerEquipment = {};
  for (const [apiKey, item] of Object.entries(raw.Equipment)) {
    if (!item) continue; // bench players have null equipment slots
    const key = SLOT_KEY_MAP[apiKey] ?? apiKey.toLowerCase();
    const effects: ItemEffect[] = (item.Effects ?? []).map((e) => ({
      attribute: e.Attribute.toLowerCase(),
      tier: e.Tier,
      type: e.Type === "FlatBonus" ? "flat" as const : "pct" as const,
      value: Math.round(e.Value * 100),
    }));
    const slot: EquipmentSlot = {
      slot: key,
      name: item.Name,
      emoji: item.Emoji,
      effects,
    };
    equipment[key] = slot;
  }
  return Object.keys(equipment).length > 0 ? equipment : undefined;
}

export function transformPlayer(
  raw: MmolbApiPlayer,
  teamName: string | null,
  teamEmoji: string | null,
  playerRecords?: MmolbApiPlayerRecord[],
  currentSeasonId?: string,
  currentDay?: number,
): PlayerData {
  const stats = buildStatMap(raw);

  // Filter out records from previous incarnations (between-season Recomps)
  const filteredRecords = playerRecords
    ? filterPreRecompRecords(raw, playerRecords)
    : undefined;

  const lesserBoons = (raw.LesserBoon ?? raw.LesserBoons ?? []).map(
    (b) => b.Name
  );
  const greaterBoons = (raw.GreaterBoon ?? raw.GreaterBoons ?? []).map(
    (b) => b.Name
  );
  const modifications = (raw.Modification ?? raw.Modifications ?? []).map(
    (modification) => modification.Name
  );

  const pitches: PitchData[] = (raw.PitchTypes ?? []).map((type, i) => ({
    name: type.toLowerCase(),
    frequency: raw.PitchSelection?.[i] ?? 0,
  }));
  pitches.sort((a, b) => b.frequency - a.frequency);

  const position = raw.Position ?? null;
  const role = position && ["SP", "RP", "CL", "P"].includes(position.replace(/\d+$/, ""))
    ? "pitcher" as const : "batter" as const;

  // Check if player was recently recomped (stats may include old build's games)
  const recompedThisSeason = wasRecompedThisSeason(raw, playerRecords, currentSeasonId, currentDay);
  const gameStats = recompedThisSeason
    ? null
    : extractGameStats(raw.Stats, role, filteredRecords, currentSeasonId);

  return {
    name: `${raw.FirstName} ${raw.LastName}`,
    firstName: raw.FirstName,
    lastName: raw.LastName,
    level: raw.Level,
    teamName,
    teamEmoji,
    position,
    durability: normalizeDurability(raw.LesserDurability),
    stats,
    lesserBoons,
    greaterBoons,
    modifications,
    mmolbPlayerId: raw._id,
    pitches,
    gameStats,
    ...(recompedThisSeason ? { recomped: true } : {}),
    equipment: transformEquipment(raw),
  };
}

// ── Game stats extraction ──

interface RawApiStats {
  // Batting
  at_bats?: number;
  plate_appearances?: number;
  singles?: number;
  doubles?: number;
  triples?: number;
  home_runs?: number;
  walked?: number;
  struck_out?: number;
  hit_by_pitch?: number;
  sac_flies?: number;
  stolen_bases?: number;
  caught_stealing?: number;
  // Pitching
  outs?: number;
  earned_runs?: number;
  hits_allowed?: number;
  walks?: number;
  strikeouts?: number;
  home_runs_allowed?: number;
  [key: string]: number | undefined;
}

/**
 * Merge raw stat entries from one or more sources into a single flat object.
 * Each source is a Record<teamId, Record<statName, number>>.
 * Skips _risp entries (RISP splits).
 */
function mergeRawStats(
  ...sources: (Record<string, Record<string, number>> | undefined)[]
): RawApiStats {
  const merged: RawApiStats = {};
  for (const source of sources) {
    if (!source) continue;
    for (const teamStats of Object.values(source)) {
      if (typeof teamStats !== "object") continue;
      for (const [k, v] of Object.entries(teamStats)) {
        if (typeof v === "number" && !k.endsWith("_risp")) {
          (merged as Record<string, number>)[k] =
            ((merged as Record<string, number>)[k] ?? 0) + v;
        }
      }
    }
  }
  return merged;
}

/**
 * Extract derived GameStats from MMOLB API data.
 *
 * Primary source: playerrecord (season history, survives roster moves).
 * Fallback: player.Stats (only populated for active roster players).
 *
 * For the current season, we find the latest Regular Season record
 * from playerrecord and merge stats across all team entries.
 */
export function extractGameStats(
  playerStats: Record<string, Record<string, number>> | undefined,
  role: "batter" | "pitcher",
  playerRecords?: MmolbApiPlayerRecord[],
  currentSeasonId?: string,
): GameStats | null {
  // Find current season Regular Season records from playerrecord
  let recordStats: Record<string, Record<string, number>> | undefined;
  if (playerRecords && playerRecords.length > 0 && currentSeasonId) {
    // Only use records matching the current season
    const currentSeason = playerRecords.find(
      (r) => r.SeasonID === currentSeasonId && r.SeasonStatus === "Regular Season"
    );
    if (currentSeason) {
      recordStats = currentSeason.Stats;
    }
  }

  // Merge: prefer the current-season Regular Season record (season-scoped,
  // regular-season-only). Fall back to player.Stats ONLY when no such record
  // exists (state/playerrecord fetch failed, or the player has no regular-season
  // games yet this season).
  //
  // CAVEAT (verified against the live API 2026-08-25): player.Stats is a
  // CUMULATIVE, all-game-type blob (e.g. 843 lifetime PA vs 536 for the current
  // regular season) — it is NOT filtered to the regular season, so the fallback
  // can include exhibition/postseason stats. The normal case (active player with
  // a regular-season record) is unaffected and correct; the fallback is the only
  // exhibition-leak vector.
  // DECISION (S15 Pass-2, PR-G, 2026-08): KEEP the fallback (do NOT return N/A) so
  // players with no current-season regular-season record still get a stats score;
  // the small exhibition-leak edge is accepted. Locked by mmolb-transform.test.ts
  // ("extractGameStats E1 fallback").
  const merged = mergeRawStats(recordStats, !recordStats ? playerStats : undefined);

  if (role === "pitcher") {
    // Pitcher stats: outs-based (IP = outs / 3)
    const outs = merged.outs ?? 0;
    if (outs < 3) return null; // need at least 1 IP

    const ip = outs / 3;
    const er = merged.earned_runs ?? 0;
    const ha = merged.hits_allowed ?? 0;
    const bb = merged.walks ?? 0;
    const k = merged.strikeouts ?? 0;
    const hra = merged.home_runs_allowed ?? 0;

    return {
      IP: Math.round(ip * 10) / 10,
      ERA: Math.round((er / ip) * 9 * 100) / 100,
      WHIP: Math.round(((ha + bb) / ip) * 100) / 100,
      K9: Math.round((k / ip) * 9 * 10) / 10,
      BB9: Math.round((bb / ip) * 9 * 10) / 10,
      HR9: Math.round((hra / ip) * 9 * 10) / 10,
    };
  }

  // Batter stats
  const pa = merged.plate_appearances ?? 0;
  const ab = merged.at_bats ?? 0;
  if (pa < 5) return null;

  {
    const hits = (merged.singles ?? 0) + (merged.doubles ?? 0) +
      (merged.triples ?? 0) + (merged.home_runs ?? 0);
    const tb = (merged.singles ?? 0) + 2 * (merged.doubles ?? 0) +
      3 * (merged.triples ?? 0) + 4 * (merged.home_runs ?? 0);
    const hbp = merged.hit_by_pitch ?? 0;
    const bb = merged.walked ?? 0;
    const sf = merged.sac_flies ?? 0;
    const sb = merged.stolen_bases ?? 0;
    const cs = merged.caught_stealing ?? 0;

    const avg = ab > 0 ? hits / ab : 0;
    const obp = (ab + bb + hbp + sf) > 0
      ? (hits + bb + hbp) / (ab + bb + hbp + sf) : 0;
    const slg = ab > 0 ? tb / ab : 0;

    return {
      PA: pa,
      AVG: Math.round(avg * 1000) / 1000,
      OBP: Math.round(obp * 1000) / 1000,
      SLG: Math.round(slg * 1000) / 1000,
      OPS: Math.round((obp + slg) * 1000) / 1000,
      K_PCT: Math.round((merged.struck_out ?? 0) / pa * 1000) / 10,
      BB_PCT: Math.round(bb / pa * 1000) / 10,
      HR: merged.home_runs ?? 0,
      SB: sb,
      SB_PCT: (sb + cs) > 0 ? Math.round(sb / (sb + cs) * 1000) / 1000 : undefined,
    };
  }
}

function mapTeamPlayer(
  p: MmolbApiTeamPlayer,
  isBench: boolean
): RosterPlayer {
  return {
    mmolbPlayerId: p.PlayerID,
    firstName: p.FirstName,
    lastName: p.LastName,
    name: `${p.FirstName} ${p.LastName}`,
    level: p.Level,
    slot: p.SlotLabel ?? p.Slot ?? null,
    position: p.Position ?? "",
    isBench,
  };
}

export function transformTeamRoster(team: MmolbApiTeam): RosterPlayer[] {
  const roster: RosterPlayer[] = [];

  for (const p of team.Players ?? []) {
    roster.push(mapTeamPlayer(p, false));
  }
  for (const p of team.Bench?.Batters ?? []) {
    roster.push(mapTeamPlayer(p, true));
  }
  for (const p of team.Bench?.Pitchers ?? []) {
    roster.push(mapTeamPlayer(p, true));
  }

  roster.sort((a, b) => {
    if (a.isBench !== b.isBench) return a.isBench ? 1 : -1;
    const posA = POSITION_ORDER[a.position] ?? 50;
    const posB = POSITION_ORDER[b.position] ?? 50;
    if (posA !== posB) return posA - posB;
    return b.level - a.level;
  });

  return roster;
}

export function transformTeamRosterLight(
  team: MmolbApiTeam
): { mmolbPlayerId: string; firstName: string; lastName: string; level: number }[] {
  const all: MmolbApiTeamPlayer[] = [
    ...(team.Players ?? []),
    ...(team.Bench?.Batters ?? []),
    ...(team.Bench?.Pitchers ?? []),
  ];

  return all
    .map((p) => ({
      mmolbPlayerId: p.PlayerID,
      firstName: p.FirstName,
      lastName: p.LastName,
      level: p.Level,
    }))
    .sort((a, b) => b.level - a.level);
}
