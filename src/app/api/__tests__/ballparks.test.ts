import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import fixture from "@/lib/__tests__/__fixtures__/ballparks-cricket-clover-2026-12-08.json";
import type { BallparkTeam } from "@/lib/ballpark";

const { query, fetchTeamBallpark } = vi.hoisted(() => ({
  query: vi.fn(),
  fetchTeamBallpark: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ default: { query } }));
vi.mock("@/lib/mmolb-api", () => {
  class MmolbApiNotFoundError extends Error {}
  return { fetchTeamBallpark, MmolbApiNotFoundError };
});

const CRICKET = "6805db0cac48194de3cd3fec";
const CLOVER = "6805db0cac48194de3cd3fe4";
const BASEBALL = "6805db0cac48194de3cd3fe7";
const PUEBLO = "6855b2eed613545fed9fce66";

function teamRows(teams: BallparkTeam[]) {
  return teams.map((t) => ({
    mmolb_team_id: t.id,
    mmolb_league_id: t.leagueId,
    location: t.location,
    name: t.name,
    emoji: t.emoji,
    color: t.color,
    ballpark_name: t.ballparkName,
    surface: t.config?.surface ?? null,
    left_field_depth: t.config?.leftField ?? null,
    center_field_depth: t.config?.centerField ?? null,
    right_field_depth: t.config?.rightField ?? null,
    wall_height: t.config?.wallHeight ?? null,
    basepath_length: t.config?.basepathLength ?? null,
    foul_territory_line: t.config?.foulTerritoryLine ?? null,
    lighting: t.config?.lighting ?? null,
  }));
}

// Order mirrors taxa.leagues: an empty Lesser league sits between the two with teams.
const LEAGUE_ROWS = [
  { mmolb_league_id: BASEBALL, name: "Baseball", emoji: "⚾", color: "47678e", league_type: "Lesser" },
  { mmolb_league_id: CRICKET, name: "Cricket", emoji: "🦗", color: "4a8546", league_type: "Lesser" },
  { mmolb_league_id: CLOVER, name: "Clover", emoji: "☘️", color: "39993a", league_type: "Greater" },
];

function mockDb() {
  const teams = [...(fixture.leagues.Cricket as BallparkTeam[]), ...(fixture.leagues.Clover as BallparkTeam[])];
  query.mockImplementation(async (sql: string) => {
    if (sql.includes("taxa.leagues")) return { rows: LEAGUE_ROWS };
    if (sql.includes("as_of")) return { rows: [{ season: 18, as_of: "2026-12-08T06:26:42Z" }] };
    if (sql.includes("ballpark_config_versions b")) return { rows: teamRows(teams) };
    throw new Error(`unexpected SQL: ${sql.slice(0, 60)}`);
  });
}

function req(path: string) {
  return new NextRequest(new URL(path, "http://localhost:3000"));
}

beforeEach(() => {
  vi.resetModules();
  query.mockReset();
  fetchTeamBallpark.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/ballparks", () => {
  it("returns every league, Greater first, with customized-only summaries", async () => {
    mockDb();
    const { GET } = await import("../ballparks/route");
    const res = await GET(req("/api/ballparks"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("max-age=300");

    const body = await res.json();
    expect(body.leagues.map((l: { name: string }) => l.name)).toEqual(["Clover", "Baseball", "Cricket"]);
    expect(body.season).toBe(18);
    expect(body.asOf).toBe("2026-12-08T06:26:42Z");
    expect(body.probableDefault.surface).toBe("Grass");

    const cricket = body.leagues.find((l: { id: string }) => l.id === CRICKET);
    expect([cricket.summary.active, cricket.summary.customized]).toEqual([23, 19]);
    expect(Math.round(cricket.summary.ranges.leftField.avg)).toBe(335);
    expect(cricket.teams).toHaveLength(23);

    const pueblo = cricket.teams.find((t: BallparkTeam) => t.id === PUEBLO);
    expect(pueblo.config).toMatchObject({ surface: "Tall Grass", rightField: 200, basepathLength: 100 });

    const uncustomized = cricket.teams.filter((t: BallparkTeam) => t.config === null);
    expect(uncustomized).toHaveLength(4);

    const empty = body.leagues.find((l: { id: string }) => l.id === BASEBALL);
    expect(empty.summary).toEqual({ active: 0, customized: 0, surfaces: [], ranges: null });
    expect(empty.teams).toEqual([]);

    expect([body.game.active, body.game.customized]).toEqual([31, 27]);
  });

  it("serves repeat calls from the one-hour cache", async () => {
    mockDb();
    const { GET } = await import("../ballparks/route");
    await GET(req("/api/ballparks"));
    await GET(req("/api/ballparks"));
    expect(query).toHaveBeenCalledTimes(3);
  });

  it("serves the last good copy when a refresh fails", async () => {
    mockDb();
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const { GET } = await import("../ballparks/route");
    await GET(req("/api/ballparks"));

    now.mockReturnValue(1_000_000 + 61 * 60 * 1000);
    query.mockRejectedValue(new Error("MMOLDB down"));
    const res = await GET(req("/api/ballparks"));
    expect(res.status).toBe(200);
    expect((await res.json()).game.active).toBe(31);
  });

  it("returns 500 when the first load fails", async () => {
    query.mockRejectedValue(new Error("MMOLDB down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { GET } = await import("../ballparks/route");
    const res = await GET(req("/api/ballparks"));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("Failed to load ballparks");
  });
});

describe("GET /api/teams/[id]/ballpark", () => {
  const params = (id: string) => ({ params: Promise.resolve({ id }) });

  it("maps the live game config and relics", async () => {
    fetchTeamBallpark.mockResolvedValue({
      _id: PUEBLO,
      Name: "Spicy Green Chilies",
      Location: "Pueblo",
      Emoji: "🌶️",
      Color: "007d1b",
      League: CRICKET,
      BallparkName: "State Fairgrounds",
      BallparkConfig: {
        BasepathLength: 100,
        CenterFieldDepth: 400,
        FoulTerritoryLine: 60,
        LeftFieldDepth: 340,
        Lighting: 50000,
        PlayingSurface: "Mud",
        RightFieldDepth: 200,
        WallHeight: 10,
      },
      BallparkRelics: ["greater-shining", "greater-joyful", "lesser-joyful", "lesser-shining", "lesser-joyful"],
    });
    const { GET } = await import("../teams/[id]/ballpark/route");
    const res = await GET(req(`/api/teams/${PUEBLO}/ballpark`), params(PUEBLO));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("max-age=60");
    expect(await res.json()).toEqual({
      id: PUEBLO,
      leagueId: CRICKET,
      location: "Pueblo",
      name: "Spicy Green Chilies",
      emoji: "🌶️",
      color: "007d1b",
      ballparkName: "State Fairgrounds",
      config: {
        surface: "Mud",
        leftField: 340,
        centerField: 400,
        rightField: 200,
        wallHeight: 10,
        basepathLength: 100,
        foulTerritoryLine: 60,
        lighting: 50000,
      },
      relics: ["greater-shining", "greater-joyful", "lesser-joyful", "lesser-shining", "lesser-joyful"],
    });
  });

  it("returns a null config and no relics for an untouched park", async () => {
    fetchTeamBallpark.mockResolvedValue({
      _id: "t1", Name: "Badgers", Location: "X", Emoji: "🦡", Color: "000000", League: CRICKET,
      BallparkName: "Sett Expanse", BallparkConfig: null, BallparkRelics: null,
    });
    const { GET } = await import("../teams/[id]/ballpark/route");
    const body = await (await GET(req("/api/teams/t1/ballpark"), params("t1"))).json();
    expect(body.config).toBeNull();
    expect(body.relics).toEqual([]);
  });

  it("returns 400 for a bad id without calling the game", async () => {
    const { GET } = await import("../teams/[id]/ballpark/route");
    const res = await GET(req("/api/teams/x/ballpark"), params("foo bar"));
    expect(res.status).toBe(400);
    expect(fetchTeamBallpark).not.toHaveBeenCalled();
  });

  it("returns 404 when the game has no such team", async () => {
    const { GET } = await import("../teams/[id]/ballpark/route");
    const { MmolbApiNotFoundError } = await import("@/lib/mmolb-api");
    fetchTeamBallpark.mockRejectedValue(new MmolbApiNotFoundError("/team/t9"));
    const res = await GET(req("/api/teams/t9/ballpark"), params("t9"));
    expect(res.status).toBe(404);
  });

  it("returns 500 when the game API fails", async () => {
    fetchTeamBallpark.mockRejectedValue(new Error("timeout"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { GET } = await import("../teams/[id]/ballpark/route");
    const res = await GET(req("/api/teams/t9/ballpark"), params("t9"));
    expect(res.status).toBe(500);
  });
});
