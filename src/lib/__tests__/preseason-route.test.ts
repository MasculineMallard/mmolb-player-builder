import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/mmolb-api", () => ({
  fetchPlayer: vi.fn(),
  fetchPlayerFeed: vi.fn(),
  fetchPlayerRecord: vi.fn(),
  fetchState: vi.fn(),
}));
vi.mock("@/lib/player-data", () => ({
  getTeamRoster: vi.fn(),
}));

import { fetchPlayer, fetchPlayerFeed, fetchPlayerRecord, fetchState } from "@/lib/mmolb-api";
import type { MmolbApiPlayer } from "@/lib/mmolb-api";
import { getTeamRoster } from "@/lib/player-data";
import { GET } from "@/app/api/teams/[id]/preseason/route";

const mockFetchPlayer = vi.mocked(fetchPlayer);
const mockFetchPlayerFeed = vi.mocked(fetchPlayerFeed);
const mockFetchPlayerRecord = vi.mocked(fetchPlayerRecord);
const mockFetchState = vi.mocked(fetchState);
const mockGetTeamRoster = vi.mocked(getTeamRoster);

beforeEach(() => {
  vi.clearAllMocks();
  mockFetchState.mockResolvedValue({ SeasonID: "season-16", Day: 313, SeasonStatus: "Offseason" });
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
});
