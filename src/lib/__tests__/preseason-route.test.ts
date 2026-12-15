import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/mmolb-api", () => ({
  fetchPlayer: vi.fn(),
  fetchPlayerFeed: vi.fn(),
  fetchPlayerRecord: vi.fn(),
  fetchSeasonNumber: vi.fn(),
  fetchState: vi.fn(),
}));
vi.mock("@/lib/player-data", () => ({
  getTeamRoster: vi.fn(),
}));

import { fetchPlayer, fetchPlayerFeed, fetchPlayerRecord, fetchSeasonNumber, fetchState } from "@/lib/mmolb-api";
import type { MmolbApiPlayer } from "@/lib/mmolb-api";
import { getTeamRoster } from "@/lib/player-data";
import { GET } from "@/app/api/teams/[id]/preseason/route";

const mockFetchPlayer = vi.mocked(fetchPlayer);
const mockFetchPlayerFeed = vi.mocked(fetchPlayerFeed);
const mockFetchPlayerRecord = vi.mocked(fetchPlayerRecord);
const mockFetchSeasonNumber = vi.mocked(fetchSeasonNumber);
const mockFetchState = vi.mocked(fetchState);
const mockGetTeamRoster = vi.mocked(getTeamRoster);
const LEAGUES = { GreaterLeagues: [], LesserLeagues: [] };

beforeEach(() => {
  vi.clearAllMocks();
  mockFetchState.mockResolvedValue({ SeasonID: "season-16", Day: 313, SeasonStatus: "Offseason", ...LEAGUES });
  mockFetchSeasonNumber.mockResolvedValue(16);
  mockGetTeamRoster.mockResolvedValue([{
    mmolbPlayerId: "player-1",
    firstName: "Test",
    lastName: "Batter",
    name: "Test Batter",
    level: 20,
    slot: "C",
    position: "C",
    isBench: false,
  }]);
});

describe("GET /api/teams/[id]/preseason", () => {
  it("keeps a flagged roster row when attributes fail instead of silently thinning", async () => {
    mockFetchPlayer.mockRejectedValue(new Error("player endpoint down"));
    mockFetchPlayerRecord.mockResolvedValue({ records: [{
      FirstName: "Test",
      LastName: "Batter",
      PlayerID: "player-1",
      Season: 16,
      SeasonID: "season-16",
      SeasonStatus: "Offseason",
      Stats: { "team-1": { plate_appearances: 12, at_bats: 10, singles: 3, walked: 2 } },
      _id: "record-1",
    }] });

    const response = await GET(
      new NextRequest("http://localhost/pop/api/teams/team-1/preseason"),
      { params: Promise.resolve({ id: "team-1" }) },
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("X-MMOLB-Season-Status")).toBe("Offseason");
    expect(response.headers.get("X-MMOLB-Season-Number")).toBe("16");
    expect(response.headers.get("X-Plotter-Window")).toBe("offseason");
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({
      mmolbPlayerId: "player-1",
      stats: {},
      sampleSize: { PA: 12, outs: 0 },
      dataWarnings: ["attributes unavailable"],
    });
  });

  it("hides the line of a player created and recomposed in the same Offseason, using the feed", async () => {
    // Only record is this Offseason's, so the records alone can't show a previous player.
    mockFetchPlayer.mockResolvedValue({
      _id: "player-1", FirstName: "Test", LastName: "Batter", Level: 20, Position: "C",
      Birthseason: 16, Birthday: "Offseason", BaseAttributeBonuses: [],
    } as unknown as MmolbApiPlayer);
    mockFetchPlayerRecord.mockResolvedValue({ records: [{
      FirstName: "Test", LastName: "Batter", PlayerID: "player-1", Season: 16, SeasonID: "season-16",
      SeasonStatus: "Offseason", Stats: { "team-1": { plate_appearances: 12, at_bats: 10, singles: 3 } }, _id: "record-1",
    }] });
    mockFetchPlayerFeed.mockResolvedValue({ has_more: false, feed: [{
      _id: "e1", ts: "2026-12-01T21:42:04+00:00", type: "augment", season: 16, status: "Offseason", day: 314,
      text: "Old Name was Recomposed into Test Batter.",
    }] });

    const response = await GET(
      new NextRequest("http://localhost/pop/api/teams/team-1/preseason"),
      { params: Promise.resolve({ id: "team-1" }) },
    );
    const body = await response.json();

    expect(body[0]).toMatchObject({ recomped: true, preseasonBatting: null, sampleSize: { PA: 0, outs: 0 }, dataWarnings: [] });
  });

  it("preserves the entire pitching line when Dude Karapetyan is renamed Lori Lugo", async () => {
    mockFetchState.mockResolvedValue({ SeasonID: "season-17", Day: 405, SeasonStatus: "Offseason", ...LEAGUES });
    mockGetTeamRoster.mockResolvedValue([{
      mmolbPlayerId: "player-1", firstName: "Dude", lastName: "Karapetyan", name: "Dude Karapetyan",
      level: 23, slot: "SP4", position: "SP", isBench: false,
    }]);
    // S17 Pueblo snapshot: the 139-out record still includes Parallax's 26 outs.
    const playerBeforeRename = {
      _id: "player-1", FirstName: "Dude", LastName: "Karapetyan", Level: 23, Position: "SP",
      Birthseason: 17, Birthday: "Offseason", BaseAttributeBonuses: [],
      Stats: { "team-1": { outs: 113, earned_runs: 23, hits_allowed: 40, walks: 16, strikeouts: 35, home_runs_allowed: 9 } },
    } as unknown as MmolbApiPlayer;
    mockFetchPlayer.mockResolvedValue(playerBeforeRename);
    mockFetchPlayerRecord.mockResolvedValue({ records: [{
      FirstName: "Parallax", LastName: "Wolfbox", PlayerID: "player-1", Season: 17,
      SeasonID: "season-17", SeasonStatus: "Offseason", _id: "record-1",
      Stats: { "team-1": { outs: 139, earned_runs: 31, hits_allowed: 51, walks: 19, strikeouts: 47, home_runs_allowed: 13 } },
    }] });
    const earlierEvent = { _id: "recompose", ts: "2026-12-01T21:42:04Z", type: "augment", season: 17, status: "Offseason", day: 314,
      text: "Parallax Wolfbox was Recomposed into Parallax Wolfbox." };
    mockFetchPlayerFeed.mockResolvedValue({ has_more: false, feed: [earlierEvent] });
    const loadTeam = () => GET(new NextRequest("http://localhost/pop/api/teams/team-1/preseason"),
      { params: Promise.resolve({ id: "team-1" }) });
    const before = (await (await loadTeam()).json())[0];
    expect(before.name).toBe("Dude Karapetyan");

    mockFetchPlayer.mockResolvedValue({ ...playerBeforeRename, FirstName: "Lori", LastName: "Lugo" });
    mockFetchPlayerFeed.mockResolvedValue({ has_more: false, feed: [
      { _id: "rename", ts: "2026-12-05T16:22:08Z", type: "augment", season: 17, status: "Offseason", day: 405,
        text: "Dude Karapetyan visited the Restylist Salon and emerged as Lori Lugo with fresh tastes." },
      earlierEvent,
    ] });

    const response = await loadTeam();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body[0]).toMatchObject({
      name: "Lori Lugo", sampleSize: { PA: 0, outs: 113 },
      preseasonPitching: { outs: 113, earnedRuns: 23, hitsAllowed: 40, walks: 16, strikeouts: 35, homeRunsAllowed: 9 },
    });
    expect(body[0].recomped).toBeUndefined();
    expect(body[0].preseasonPitching).toEqual(before.preseasonPitching);
    expect(body[0].sampleSize).toEqual(before.sampleSize);
    expect(body[0].preseasonPitching.ERA).toBeCloseTo(23 * 27 / 113);
  });

  it("still loads when the feed is down", async () => {
    mockFetchPlayer.mockRejectedValue(new Error("player endpoint down"));
    mockFetchPlayerRecord.mockResolvedValue({ records: [] });
    mockFetchPlayerFeed.mockRejectedValue(new Error("feed down"));

    const response = await GET(
      new NextRequest("http://localhost/pop/api/teams/team-1/preseason"),
      { params: Promise.resolve({ id: "team-1" }) },
    );

    expect(response.status).toBe(200);
    expect((await response.json())[0].dataWarnings).toEqual(["attributes unavailable"]);
  });

  it("asks the game for the season number when no record names it, and leaves it off if that fails", async () => {
    mockFetchPlayer.mockRejectedValue(new Error("player endpoint down"));
    mockFetchPlayerRecord.mockResolvedValue({ records: [] });
    mockFetchPlayerFeed.mockResolvedValue({ has_more: false, feed: [] });
    mockFetchSeasonNumber.mockResolvedValue(18);
    const load = () => GET(
      new NextRequest("http://localhost/pop/api/teams/team-1/preseason"),
      { params: Promise.resolve({ id: "team-1" }) },
    );

    expect((await load()).headers.get("X-MMOLB-Season-Number")).toBe("18");

    mockFetchSeasonNumber.mockRejectedValue(new Error("seasons down"));
    const response = await load();
    expect(response.status).toBe(200);
    expect(response.headers.get("X-MMOLB-Season-Number")).toBeNull();
  });

  it("does not ask the game when a record already names the season", async () => {
    mockFetchPlayer.mockRejectedValue(new Error("player endpoint down"));
    mockFetchPlayerRecord.mockResolvedValue({ records: [{
      FirstName: "Test", LastName: "Batter", PlayerID: "player-1", Season: 16, SeasonID: "season-16",
      SeasonStatus: "Offseason", Stats: {}, _id: "record-1",
    }] });
    mockFetchPlayerFeed.mockResolvedValue({ has_more: false, feed: [] });

    const response = await GET(
      new NextRequest("http://localhost/pop/api/teams/team-1/preseason"),
      { params: Promise.resolve({ id: "team-1" }) },
    );
    expect(response.headers.get("X-MMOLB-Season-Number")).toBe("16");
    expect(mockFetchSeasonNumber).not.toHaveBeenCalled();
  });

  it("selects the current Regular Season record when requested", async () => {
    mockFetchPlayer.mockRejectedValue(new Error("player endpoint down"));
    mockFetchPlayerRecord.mockResolvedValue({ records: [
      {
        FirstName: "Test", LastName: "Batter", PlayerID: "player-1", Season: 16,
        SeasonID: "season-16", SeasonStatus: "Offseason",
        Stats: { "team-1": { plate_appearances: 12 } }, _id: "offseason-record",
      },
      {
        FirstName: "Test", LastName: "Batter", PlayerID: "player-1", Season: 16,
        SeasonID: "season-16", SeasonStatus: "Regular Season",
        Stats: { "team-1": { plate_appearances: 125 } }, _id: "regular-record",
      },
    ] });

    const response = await GET(
      new NextRequest("http://localhost/pop/api/teams/team-1/preseason?window=regular"),
      { params: Promise.resolve({ id: "team-1" }) },
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("X-Plotter-Window")).toBe("regular");
    expect(response.headers.get("X-Plotter-Season-Status")).toBe("Regular Season");
    expect(response.headers.get("X-MMOLB-Season-Number")).toBe("16");
    expect(body[0].sampleSize.PA).toBe(125);
  });

  it("rejects an unknown data window", async () => {
    const response = await GET(
      new NextRequest("http://localhost/pop/api/teams/team-1/preseason?window=spring"),
      { params: Promise.resolve({ id: "team-1" }) },
    );

    expect(response.status).toBe(400);
    expect(mockGetTeamRoster).not.toHaveBeenCalled();
  });
});
