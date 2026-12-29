/**
 * Ballpark relics for the DIRT Diary weather report: id -> tier, game-style name, icon, effect.
 *
 * Greater effects come from the MMOLB wiki (pasted by the owner 2026-12-09). The wiki gives
 * Lesser relics only as a rule (they shift the odds of home weather), so Lesser effects are null.
 * Season 19 added three Blizzard relics whose text is only in the logged-in game: Packed has no effect
 * text yet, and the third has not been seen on any park, so it would show as an unlisted id.
 * Icons live in public/images/dirt/relics/<word>.png; a Lesser and Greater relic of the same
 * word share one icon. relic.png is the fallback for ids not listed here.
 */
import { BASE_PATH } from "./constants";

export type RelicTier = "Lesser" | "Greater";

export interface RelicInfo {
  tier: RelicTier;
  name: string;
  icon: string;
  effect: string | null;
}

const ICON_DIR = `${BASE_PATH}/images/dirt/relics`;
export const RELIC_FALLBACK_ICON = `${ICON_DIR}/relic.png`;

const LESSER = [
  "booming", "boring", "covered", "dripping", "engorged", "exciting", "floral", "frosty", "golden",
  "hazy", "joyful", "obscured", "ordered", "ordinary", "powdery", "shining", "shocking", "snowbound", "submerged",
];

const GREATER: Record<string, string | null> = {
  covered: "Cloudy Weather has 300% increased effect.",
  hazy: "Fog Weather has 50% increased effect.",
  ordinary: "Mostly Sunny Weather has 300% increased effect.",
  obscure: "Partly Cloudy Weather has 300% increased effect.",
  dripping: "Rain Showers Weather has 150% increased effect.",
  frosty: "Snow Weather has 100% increased effect.",
  shining: "Sunny Weather has 200% increased effect.",
  shocking: "Thunderstorms Weather has 100% increased effect.",
  clouded: "Cloudy Weather awards 500 Tokens to the winning Team and 1,000 Tokens to the losing Team.",
  enshrouded: "Stolen Bases during Fog awards 500 Tokens to the stealing Player's Team.",
  plain: "Mostly Sunny Weather awards 1,000 Tokens to the winning Team and 500 Tokens to the losing Team.",
  incomplete: "Double Plays during Partly Cloudy Weather award 250 Tokens to the pitching Team.",
  moist: "A Walk that scores a Run during Rain Showers awards 200 Tokens to the batting Team.",
  snowball: "A Hit By Pitch that scores a Run during Snow awards 300 Tokens to the batting Team.",
  packed: null,
  bright: "During Sunny Weather, each Run scored on a Single, Double, or Triple awards 200 Tokens to the batting team.",
  thundrous: "Striking out a Batter during Thunderstorms awards 100 Tokens to the pitching team.",
  floral: "Wither Weather has 100% increased chance to attempt to Wither a Player.",
  blooming: "Withering an already Corrupted Player awards 500 additional Tokens to their Team.",
  contagious: "Runs scored during Pollen Weather award 100 Tokens to the scoring Team.",
  powdery: "Pollen Weather awards 100% increased Pollen.",
  airborne: "During Pollen Weather, the Pollen Level always counts as Extreme.",
  joyful: "Players have 100% increased chance to Party.",
  smiling: "Parties award both teams 1,000 Tokens.",
  cleansing: "Players swept away during Flood earn 250 Tokens for their Team.",
  submerged: "Players have 100% increased chance to be swept away during Flood.",
  engorged: "Consumption Contests trigger when exactly 2 Runs score on a double instead of on Home Runs.",
  exercise: "Consumption Contests trigger when a Walk scores a Run instead of on Home Runs.",
  tasty: "Consumption Contests awards 100% increased tokens.",
  booming: "Hype during Noisy Weather has 100% increased effect.",
  echoing: "Hype during Noisy Weather applies to the Home Team.",
  jeering: "Noisy Weather awards 100% increased Tokens, all to the Home Team.",
  ordered: "The ROBO-UMP has a 25% chance to award 250 Tokens per Run in an inning instead of issuing a ban.",
  glittering: "Prosperity also awards the winner 10 Pollen per Run scored by both Teams.",
  golden: "Prosperity Weather awards 100% increased Tokens.",
  silver: "Prosperity Weather adds 5,000 Tokens to your Lesser League's Silver Spire Lottery.",
};

const title = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

export const RELICS: Record<string, RelicInfo> = {};
for (const w of LESSER) {
  RELICS[`lesser-${w}`] = { tier: "Lesser", name: `Lesser ${title(w)} Relic`, icon: `${ICON_DIR}/${w}.png`, effect: null };
}
for (const [w, effect] of Object.entries(GREATER)) {
  RELICS[`greater-${w}`] = { tier: "Greater", name: `Greater ${title(w)} Relic`, icon: `${ICON_DIR}/${w}.png`, effect };
}

/** Name an unknown id the way the game would ("lesser-foo-bar" -> Lesser Foo Bar Relic). */
function fallbackRelic(id: string): RelicInfo {
  const parts = id.split("-").filter(Boolean);
  let tier: RelicTier = "Greater";
  let words = parts;
  const first = parts[0]?.toLowerCase();
  if (first === "lesser" || first === "greater") {
    tier = first === "lesser" ? "Lesser" : "Greater";
    words = parts.slice(1);
  }
  const name = words.map(title).join(" ") || id || "Unknown";
  return { tier, name: `${tier} ${name} Relic`, icon: RELIC_FALLBACK_ICON, effect: null };
}

export interface RelicReportItem extends RelicInfo {
  id: string;
  count: number;
}

/** Lesser relics grouped with a count (duplicates allowed), Greater relics one each, in equip order. */
export function buildRelicReport(relicIds: readonly string[] | null | undefined): {
  lesser: RelicReportItem[];
  greater: RelicReportItem[];
} {
  const lesser: RelicReportItem[] = [];
  const greater: RelicReportItem[] = [];
  const lesserById = new Map<string, RelicReportItem>();

  for (const raw of relicIds ?? []) {
    const id = String(raw ?? "").trim();
    if (!id) continue;
    const info = RELICS[id] ?? fallbackRelic(id);
    if (info.tier === "Lesser") {
      const existing = lesserById.get(id);
      if (existing) existing.count += 1;
      else {
        const item = { ...info, id, count: 1 };
        lesserById.set(id, item);
        lesser.push(item);
      }
    } else {
      greater.push({ ...info, id, count: 1 });
    }
  }
  return { lesser, greater };
}
