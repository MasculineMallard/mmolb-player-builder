import { describe, expect, it } from "vitest";
import type { MmolbApiPlayer, MmolbApiPlayerRecord } from "@/lib/mmolb-api";
import type { RosterPlayer } from "@/lib/types";
import {
  buildPreseasonPlayerData,
  computePreseasonBatting,
  computePreseasonPitching,
  extractPlotterStats,
  extractPreseasonStats,
} from "@/lib/preseason-data";

const CURRENT_SEASON_ID = "current";
const TEAM_ID = "team-1";

function record(
  SeasonStatus: string,
  SeasonID: string,
  Stats: Record<string, Record<string, number>>,
  id: string,
): MmolbApiPlayerRecord {
  return {
    FirstName: "Test",
    LastName: "Player",
    PlayerID: "player-1",
    Season: 16,
    SeasonID,
    SeasonStatus,
    Stats,
    _id: id,
  };
}

describe("extractPreseasonStats", () => {
  it("requires both current SeasonID and Offseason status", () => {
    const pastOffseason = record("Offseason", "past", { [TEAM_ID]: { plate_appearances: 99 } }, "past");
    const currentRegular = record("Regular Season", CURRENT_SEASON_ID, { [TEAM_ID]: { plate_appearances: 88 } }, "regular");
    const currentOffseason = record("Offseason", CURRENT_SEASON_ID, {
      [TEAM_ID]: { plate_appearances: 27 },
      "other-team": { plate_appearances: 41 },
    }, "current");

    expect(extractPreseasonStats([pastOffseason], CURRENT_SEASON_ID)).toBeNull();
    expect(extractPreseasonStats([currentRegular], CURRENT_SEASON_ID)).toBeNull();
    expect(extractPreseasonStats(
      [pastOffseason, currentRegular, currentOffseason],
      CURRENT_SEASON_ID,
      TEAM_ID,
    )).toEqual({ plate_appearances: 27 });
  });

  it("uses the first match when duplicate current Offseason records exist", () => {
    const first = record("Offseason", CURRENT_SEASON_ID, { [TEAM_ID]: { plate_appearances: 12 } }, "first");
    const second = record("Offseason", CURRENT_SEASON_ID, { [TEAM_ID]: { plate_appearances: 34 } }, "second");
    expect(extractPreseasonStats([first, second], CURRENT_SEASON_ID, TEAM_ID)).toEqual({
      plate_appearances: 12,
    });
  });
});

describe("extractPlotterStats", () => {
  it("selects Offseason or Regular Season only within the live season ID", () => {
    const pastRegular = record("Regular Season", "past", { [TEAM_ID]: { plate_appearances: 90 } }, "past-regular");
    const currentOffseason = record("Offseason", CURRENT_SEASON_ID, { [TEAM_ID]: { plate_appearances: 12 } }, "current-offseason");
    const currentRegular = record("Regular Season", CURRENT_SEASON_ID, { [TEAM_ID]: { plate_appearances: 120 } }, "current-regular");
    const records = [pastRegular, currentOffseason, currentRegular];

    expect(extractPlotterStats(records, CURRENT_SEASON_ID, "offseason", TEAM_ID)).toEqual({ plate_appearances: 12 });
    expect(extractPlotterStats(records, CURRENT_SEASON_ID, "regular", TEAM_ID)).toEqual({ plate_appearances: 120 });
  });
});

describe("computePreseasonBatting", () => {
  it("computes true OBP, SLG, derived total bases, and OPS", () => {
    const result = computePreseasonBatting({
      plate_appearances: 30,
      at_bats: 20,
      singles: 4,
      doubles: 2,
      triples: 1,
      home_runs: 1,
      walked: 4,
      hit_by_pitch: 1,
      sac_flies: 1,
      struck_out: 6,
      strikeouts: 99,
    });

    expect(result).not.toBeNull();
    expect(result?.H).toBe(8);
    expect(result?.totalBases).toBe(15);
    expect(result?.OBP).toBeCloseTo(13 / 26);
    expect(result?.SLG).toBeCloseTo(15 / 20);
    expect(result?.OPS).toBeCloseTo((13 / 26) + (15 / 20));
    expect(result?.SO_PCT).toBeCloseTo(6 / 30);
  });

  it("guards a zero OBP denominator and permits OBP when AB is zero", () => {
    const empty = computePreseasonBatting({ plate_appearances: 0 });
    expect(empty?.OBP).toBeNull();
    expect(empty?.SLG).toBeNull();
    expect(empty?.OPS).toBeNull();
    expect(empty?.SO_PCT).toBeNull();

    const walksOnly = computePreseasonBatting({ plate_appearances: 2, walked: 2 });
    expect(walksOnly?.OBP).toBe(1);
    expect(walksOnly?.SLG).toBeNull();
    expect(walksOnly?.OPS).toBeNull();
  });

  it("uses the batter strikeout field while pitching keeps its separate field", () => {
    expect(computePreseasonBatting({ plate_appearances: 10, struck_out: 2, strikeouts: 9 })?.SO_PCT).toBe(0.2);
    expect(computePreseasonPitching({ outs: 27, strikeouts: 9 })?.K9).toBe(9);
  });
});

describe("computePreseasonPitching", () => {
  it("derives fractional innings from outs and computes ERA, WHIP, K/9, and HR/9", () => {
    const result = computePreseasonPitching({
      outs: 17,
      earned_runs: 2,
      hits_allowed: 5,
      walks: 2,
      strikeouts: 8,
      home_runs_allowed: 2,
    });

    expect(result?.IP).toBeCloseTo(17 / 3);
    expect(result?.ERA).toBeCloseTo((9 * 2) / (17 / 3));
    expect(result?.WHIP).toBeCloseTo(7 / (17 / 3));
    expect(result?.K9).toBeCloseTo((9 * 8) / (17 / 3));
    expect(result?.HR9).toBeCloseTo((9 * 2) / (17 / 3));
  });

  it("returns null rate stats at zero outs and treats omitted counters as zero", () => {
    const noOuts = computePreseasonPitching({ earned_runs: 1 });
    expect(noOuts).toMatchObject({ outs: 0, IP: 0, ERA: null, WHIP: null, K9: null, HR9: null });

    const scoreless = computePreseasonPitching({ outs: 9, hits_allowed: 2, strikeouts: 4 });
    expect(scoreless).toMatchObject({ earnedRuns: 0, walks: 0, homeRunsAllowed: 0, ERA: 0, HR9: 0 });
  });
});

describe("buildPreseasonPlayerData", () => {
  it("preserves normalized equipment without applying it to base stats", () => {
    const rosterPlayer: RosterPlayer = {
      mmolbPlayerId: "player-1",
      firstName: "Test",
      lastName: "Fielder",
      name: "Test Fielder",
      level: 20,
      slot: "Lineup",
      position: "SS",
      isBench: false,
    };
    const raw = {
      _id: "player-1",
      FirstName: "Test",
      LastName: "Fielder",
      Level: 20,
      Position: "SS",
      PositionType: "Batter",
      TeamID: TEAM_ID,
      BaseAttributeBonuses: [{ attribute: "Reaction", amount: 0.1, source: "base" }],
      ScheduledLevelUps: [],
      AugmentHistory: [],
      PitchTypes: [],
      PitchSelection: [],
      LesserDurability: 5,
      GreaterDurability: 5,
      Modifications: [{ Name: "Celestial Infusion", Description: "", Emoji: "🌌" }],
      Equipment: {
        Hands: {
          Slot: "Hands",
          Name: "Quick Glove",
          Emoji: "",
          Effects: [{ Attribute: "Reaction", Tier: 4, Type: "FlatBonus", Value: 0.5 }],
        },
      },
    } as MmolbApiPlayer;

    const result = buildPreseasonPlayerData(rosterPlayer, raw, [], CURRENT_SEASON_ID, TEAM_ID);

    expect(result.stats.reaction).toBe(10);
    expect(result.modifications).toEqual(["Celestial Infusion"]);
    expect(result.equipment?.hands.effects[0]).toEqual({
      attribute: "reaction",
      tier: 4,
      type: "flat",
      value: 50,
    });
  });
});

describe("buildPreseasonPlayerData recompose handling", () => {
  // Marilyn Curtis case (2026-12-01): Parallax Wolfbox was recomposed on S17
  // Offseason day 314 under the same player ID. The S17 Offseason record still
  // carried Parallax's 26 outs, which the Plotter showed as hers.
  const rosterPitcher: RosterPlayer = {
    mmolbPlayerId: "player-1",
    firstName: "Marilyn",
    lastName: "Curtis",
    name: "Marilyn Curtis",
    level: 23,
    slot: "SP4",
    position: "SP",
    isBench: false,
  };
  const PITCHING = { outs: 26, earned_runs: 8, hits_allowed: 11, walks: 3, strikeouts: 12, home_runs_allowed: 4 };

  function pitcher(Birthseason: number, Birthday: number | string): MmolbApiPlayer {
    return {
      _id: "player-1",
      FirstName: "Marilyn",
      LastName: "Curtis",
      Level: 23,
      Position: "SP",
      TeamID: TEAM_ID,
      Birthseason,
      Birthday,
      BaseAttributeBonuses: [{ attribute: "Velocity", amount: 0.85 }],
    } as MmolbApiPlayer;
  }

  function seasonRecord(Season: number, SeasonID: string, SeasonStatus: string): MmolbApiPlayerRecord {
    return {
      ...record(SeasonStatus, SeasonID, { [TEAM_ID]: { ...PITCHING } }, `${SeasonID}-${SeasonStatus}`),
      Season,
    };
  }

  const history = [
    seasonRecord(16, "s16", "Regular Season"),
    seasonRecord(17, CURRENT_SEASON_ID, "Regular Season"),
    seasonRecord(17, CURRENT_SEASON_ID, "Offseason"),
  ];

  it("hides the Offseason line of a player recomposed this Offseason", () => {
    const result = buildPreseasonPlayerData(rosterPitcher, pitcher(17, "Offseason"), history, CURRENT_SEASON_ID, TEAM_ID);

    expect(result.recomped).toBe(true);
    expect(result.preseasonPitching).toBeNull();
    expect(result.sampleSize).toEqual({ PA: 0, outs: 0 });
    expect(result.stats.velocity).toBe(85);
  });

  it("treats an earlier record from this season as proof of a previous player", () => {
    const result = buildPreseasonPlayerData(
      rosterPitcher,
      pitcher(17, "Offseason"),
      history.slice(1),
      CURRENT_SEASON_ID,
      TEAM_ID,
    );

    expect(result.recomped).toBe(true);
    expect(result.preseasonPitching).toBeNull();
  });

  it("keeps the Offseason line of a player recomposed during the regular season", () => {
    const result = buildPreseasonPlayerData(rosterPitcher, pitcher(17, 120), history, CURRENT_SEASON_ID, TEAM_ID);

    expect(result.recomped).toBeUndefined();
    expect(result.preseasonPitching?.outs).toBe(26);
  });

  it("keeps the Offseason line of a player created this Offseason", () => {
    const result = buildPreseasonPlayerData(
      rosterPitcher,
      pitcher(17, "Offseason"),
      [seasonRecord(17, CURRENT_SEASON_ID, "Offseason")],
      CURRENT_SEASON_ID,
      TEAM_ID,
    );

    expect(result.recomped).toBeUndefined();
    expect(result.preseasonPitching?.outs).toBe(26);
  });

  it("uses a recompose this Offseason in the player's feed when no record predates the Offseason", () => {
    const onlyOffseason = [seasonRecord(17, CURRENT_SEASON_ID, "Offseason")];
    const recompose = (season: number, status: string) => ({
      has_more: false,
      feed: [{ _id: "e1", ts: "2026-12-01T21:42:04+00:00", type: "augment", season, status, text: "A was Recomposed into B." }],
    });

    const thisOffseason = buildPreseasonPlayerData(
      rosterPitcher, pitcher(17, "Offseason"), onlyOffseason, CURRENT_SEASON_ID, TEAM_ID, [], recompose(17, "Offseason"),
    );
    expect(thisOffseason.recomped).toBe(true);
    expect(thisOffseason.preseasonPitching).toBeNull();

    const lastOffseason = buildPreseasonPlayerData(
      rosterPitcher, pitcher(17, "Offseason"), onlyOffseason, CURRENT_SEASON_ID, TEAM_ID, [], recompose(16, "Offseason"),
    );
    expect(lastOffseason.recomped).toBeUndefined();
    expect(lastOffseason.preseasonPitching?.outs).toBe(26);

    const attributesDown = buildPreseasonPlayerData(
      rosterPitcher, null, onlyOffseason, CURRENT_SEASON_ID, TEAM_ID, ["attributes unavailable"], recompose(17, "Offseason"),
    );
    expect(attributesDown.recomped).toBe(true);
    expect(attributesDown.preseasonPitching).toBeNull();
  });

  it("keeps the Offseason line of a player recomposed in a previous Offseason", () => {
    const result = buildPreseasonPlayerData(rosterPitcher, pitcher(16, "Offseason"), history, CURRENT_SEASON_ID, TEAM_ID);

    expect(result.recomped).toBeUndefined();
    expect(result.preseasonPitching?.outs).toBe(26);
  });

  it("keeps the same-ID Offseason line across a salon-only rename", () => {
    const raw = {
      ...pitcher(16, "Offseason"), FirstName: "New", LastName: "Name",
      Stats: { [TEAM_ID]: { outs: 500 } },
    };
    const feed = { feed: [{
      _id: "rename", ts: "2026-12-05T16:00:00Z", type: "augment", season: 17, status: "Offseason",
      text: "Marilyn Curtis visited the Restylist Salon and emerged as New Name with fresh tastes.",
    }] };
    const result = buildPreseasonPlayerData(rosterPitcher, raw, history, CURRENT_SEASON_ID, TEAM_ID, [], feed, "Offseason");

    expect(result.name).toBe("New Name");
    expect(result.recomped).toBeUndefined();
    expect(result.preseasonPitching?.outs).toBe(26);
  });

  it("recovers a recomposed batter's current-team PA without using another team's stats", () => {
    const rosterBatter = { ...rosterPitcher, position: "SS" };
    const raw = {
      ...pitcher(17, "Offseason"), Position: "SS",
      Stats: {
        [TEAM_ID]: { plate_appearances: 18, at_bats: 15, singles: 3, doubles: 2, walked: 3 },
        "other-team": { plate_appearances: 50 },
      },
    };
    const records = [history[1], {
      ...history[2],
      Stats: { [TEAM_ID]: { plate_appearances: 45, at_bats: 40, singles: 8, doubles: 5, walked: 5 } },
    }];
    const result = buildPreseasonPlayerData(rosterBatter, raw, records, CURRENT_SEASON_ID, TEAM_ID, [], null, "Offseason");

    expect(result.recomped).toBeUndefined();
    expect(result.sampleSize).toEqual({ PA: 18, outs: 0 });
    expect(result.preseasonBatting?.OPS).toBeCloseTo(8 / 18 + 7 / 15);
  });

  it.each([
    ["the current-build line is for another team", "Offseason", { "other-team": { outs: 12 } }],
    ["the current build has no recorded outs", "Offseason", { [TEAM_ID]: { outs: 0 } }],
    ["the live counts exceed the Offseason record", "Offseason", { [TEAM_ID]: { outs: 12, earned_runs: 9 } }],
    ["the live phase is no longer Offseason", "Preseason", { [TEAM_ID]: { outs: 12 } }],
  ] as [string, string, NonNullable<MmolbApiPlayer["Stats"]>][])("withholds mixed stats when %s", (_case, phase, Stats) => {
    const result = buildPreseasonPlayerData(
      rosterPitcher, { ...pitcher(17, "Offseason"), Stats }, history, CURRENT_SEASON_ID, TEAM_ID, [], null, phase,
    );
    expect(result.recomped).toBe(true);
    expect(result.preseasonPitching).toBeNull();
    expect(result.sampleSize.outs).toBe(0);
  });

  it("does not recover a current-build line across a season rollover with cached state", () => {
    const records = [...history, seasonRecord(18, "s18", "Regular Season")];
    const raw = { ...pitcher(17, "Offseason"), Stats: { [TEAM_ID]: { outs: 12 } } };
    const result = buildPreseasonPlayerData(rosterPitcher, raw, records, CURRENT_SEASON_ID, TEAM_ID, [], null, "Offseason");
    expect(result.recomped).toBe(true);
    expect(result.preseasonPitching).toBeNull();
  });
});

describe("buildPreseasonPlayerData Regular Season window recompose handling", () => {
  const rosterPitcher: RosterPlayer = {
    mmolbPlayerId: "player-1", firstName: "Maybe", lastName: "Nagashima", name: "Maybe Nagashima",
    level: 1, slot: "SP4", position: "SP", isBench: false,
  };
  const PITCHING = { outs: 64, earned_runs: 20, hits_allowed: 30, walks: 9, strikeouts: 15, home_runs_allowed: 6 };
  const pitcher = (Birthseason: number, Birthday: number | string, Stats?: MmolbApiPlayer["Stats"]) => ({
    _id: "player-1", FirstName: "Maybe", LastName: "Nagashima", Level: 1, Position: "SP", TeamID: TEAM_ID,
    Birthseason, Birthday, BaseAttributeBonuses: [], ...(Stats ? { Stats } : {}),
  } as unknown as MmolbApiPlayer);
  const seasonRecord = (Season: number, SeasonID: string, SeasonStatus: string): MmolbApiPlayerRecord => ({
    ...record(SeasonStatus, SeasonID, { [TEAM_ID]: { ...PITCHING } }, `${SeasonID}-${SeasonStatus}`), Season,
  });
  // S18 snapshot of a same-ID mid-season recompose: S17 history, then the S18 line mixing both players.
  const history = [
    seasonRecord(17, "s17", "Regular Season"),
    seasonRecord(17, "s17", "Offseason"),
    seasonRecord(18, CURRENT_SEASON_ID, "Regular Season"),
  ];
  const build = (raw: MmolbApiPlayer | null, records = history, feed: Parameters<typeof buildPreseasonPlayerData>[6] = null,
    phase = "Regular Season") =>
    buildPreseasonPlayerData(rosterPitcher, raw, records, CURRENT_SEASON_ID, TEAM_ID, [], feed, phase, "regular");

  it("hides the Regular Season line of a player recomposed mid-season", () => {
    const result = build(pitcher(18, 101));
    expect(result.recomped).toBe(true);
    expect(result.preseasonPitching).toBeNull();
    expect(result.sampleSize).toEqual({ PA: 0, outs: 0 });
  });

  it("keeps the Regular Season line of a player recomposed in the previous Offseason", () => {
    const result = build(pitcher(17, "Offseason"));
    expect(result.recomped).toBeUndefined();
    expect(result.preseasonPitching?.outs).toBe(64);
  });

  it("keeps the Regular Season line of a player signed mid-season with no earlier history", () => {
    const result = build(pitcher(18, 60), [seasonRecord(18, CURRENT_SEASON_ID, "Regular Season")]);
    expect(result.recomped).toBeUndefined();
    expect(result.preseasonPitching?.outs).toBe(64);
  });

  it("uses a recompose this season in the feed, and ignores one from last season's Offseason", () => {
    const onlyThisSeason = [seasonRecord(18, CURRENT_SEASON_ID, "Regular Season")];
    const feed = (season: number, status: string) => ({
      has_more: false,
      feed: [{ _id: "e1", ts: "2026-12-11T00:00:00Z", type: "augment", season, status, text: "A was Recomposed into B." }],
    });
    expect(build(pitcher(18, 60), onlyThisSeason, feed(18, "Regular Season")).recomped).toBe(true);
    expect(build(pitcher(18, 60), onlyThisSeason, feed(17, "Offseason")).recomped).toBeUndefined();
  });

  it("recovers the new build's own line from live counters that fit inside the season line", () => {
    const result = build(pitcher(18, 101, { [TEAM_ID]: { outs: 12, earned_runs: 2, hits_allowed: 5 } }));
    expect(result.recomped).toBeUndefined();
    expect(result.sampleSize.outs).toBe(12);
  });

  it("keeps the line across a salon-only rename (#76) and hides it on a recompose even if attributes fail (c61875e)", () => {
    const onlyThisSeason = [seasonRecord(18, CURRENT_SEASON_ID, "Regular Season")];
    const rename = { feed: [{
      _id: "r", ts: "2026-12-11T00:00:00Z", type: "augment", season: 18, status: "Regular Season",
      text: "Huan Abe visited the Restylist Salon and emerged as Sean Mamba with fresh tastes.",
    }] };
    const renamed = build({ ...pitcher(17, "Offseason"), FirstName: "Sean", LastName: "Mamba" }, history, rename);
    expect(renamed.name).toBe("Sean Mamba");
    expect(renamed.recomped).toBeUndefined();
    expect(renamed.preseasonPitching?.outs).toBe(64);

    const recompose = { has_more: false, feed: [
      { _id: "a", ts: "2026-12-11T00:00:00Z", type: "augment", season: 18, status: "Regular Season", text: "A was Recomposed into A." },
      { _id: "b", ts: "2026-12-11T00:01:00Z", type: "augment", season: 18, status: "Regular Season", text: "A was Recomposed into A." },
    ] };
    const attributesDown = build(null, onlyThisSeason, recompose);
    expect(attributesDown.recomped).toBe(true);
    expect(attributesDown.preseasonPitching).toBeNull();
  });

  it("hides the line of a player recomposed in this season's Postseason (phase-sentinel Birthday, b3a3e61)", () => {
    const result = build(pitcher(18, "Postseason Round 1", { [TEAM_ID]: { outs: 3 } }), history, null, "Postseason Round 1");
    expect(result.recomped).toBe(true);
    expect(result.preseasonPitching).toBeNull();
  });

  it("withholds live counters once the Regular Season is over", () => {
    const result = build(pitcher(18, 101, { [TEAM_ID]: { outs: 12 } }), history, null, "Postseason Round 1");
    expect(result.recomped).toBe(true);
    expect(result.preseasonPitching).toBeNull();
  });
});
