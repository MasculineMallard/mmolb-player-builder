import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The live season is deliberately not first, so the lookup has to match the id.
const SEASONS = {
  seasons: [
    { season_id: "6afa9c06553e6f9a03fd1aa0", season_number: 17 },
    { season_id: "6b164e1bb15fc537204058b3", season_number: 18 },
    { season_id: "6a8f70085ba4c460e727ce99", season_number: 16 },
  ],
};

let seasonId = "6b164e1bb15fc537204058b3";
let seasons = SEASONS;

const fetchMock = vi.fn(async (url: string) => {
  if (url.endsWith("/api/state")) {
    return new Response(JSON.stringify({
      SeasonID: seasonId, Day: 183, SeasonStatus: "Regular Season", GreaterLeagues: [], LesserLeagues: [],
    }));
  }
  if (url.endsWith("/api/seasons")) return new Response(JSON.stringify(seasons));
  return new Response("not found", { status: 404 });
});

function req() {
  return new NextRequest(new URL("/api/season", "http://localhost:3000"));
}

beforeEach(() => {
  vi.resetModules();
  seasonId = "6b164e1bb15fc537204058b3";
  seasons = SEASONS;
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GET /api/season", () => {
  it("looks the live SeasonID up in the season list", async () => {
    const { GET } = await import("../season/route");
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("max-age=300");
    expect(await res.json()).toEqual({ season: 18 });
  });

  it("reads the season list once, then again only when a new season starts", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const { GET } = await import("../season/route");
    await GET(req());
    await GET(req());
    const seasonCalls = () => fetchMock.mock.calls.filter(([url]) => url.endsWith("/api/seasons")).length;
    expect(seasonCalls()).toBe(1);

    // Past the 30-minute state cache, the game is on a season the saved list doesn't know.
    now.mockReturnValue(1_000_000 + 31 * 60 * 1000);
    seasonId = "new-season";
    seasons = { seasons: [...SEASONS.seasons, { season_id: "new-season", season_number: 19 }] };
    expect(await (await GET(req())).json()).toEqual({ season: 19 });
    expect(seasonCalls()).toBe(2);
  });

  it("returns 500 when the season can't be named", async () => {
    seasonId = "unknown";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { GET } = await import("../season/route");
    const res = await GET(req());
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("Failed to load season");
  });
});
