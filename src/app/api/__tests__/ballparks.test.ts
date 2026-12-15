import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import fixture from "@/lib/__tests__/__fixtures__/ballparks-cricket-clover-2026-12-08.json";
import type { BallparkTeam } from "@/lib/ballpark";
import type { MmolbApiLeague, MmolbApiTeamBrief } from "@/lib/mmolb-api";

const { query, fetchTeamBallpark, fetchState, fetchLeague, fetchTeamsBrief } = vi.hoisted(() => ({
  query: vi.fn(),
  fetchTeamBallpark: vi.fn(),
  fetchState: vi.fn(),
  fetchLeague: vi.fn(),
  fetchTeamsBrief: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ default: { query } }));
vi.mock("@/lib/mmolb-api", () => {
  class MmolbApiNotFoundError extends Error {}
  return { fetchTeamBallpark, fetchState, fetchLeague, fetchTeamsBrief, MmolbApiNotFoundError };
});

const CRICKET = "6805db0cac48194de3cd3fec";
const CLOVER = "6805db0cac48194de3cd3fe4";
const BASEBALL = "6805db0cac48194de3cd3fe7";
const SUPERSTAR = "6805db0cac48194de3cd3fe6";
const PUEBLO = "6855b2eed613545fed9fce66";

const cricket: BallparkTeam[] = fixture.leagues.Cricket;
const clover: BallparkTeam[] = fixture.leagues.Clover;

/** The game API's team doc for a fixture team. */
function doc(t: BallparkTeam): MmolbApiTeamBrief {
  const c = t.config;
  return {
    _id: t.id,
    Name: t.name,
    Location: t.location,
    Emoji: t.emoji,
    Color: t.color,
    BallparkName: t.ballparkName,
    BallparkConfig: c
      ? {
          PlayingSurface: c.surface,
          LeftFieldDepth: c.leftField,
          CenterFieldDepth: c.centerField,
          RightFieldDepth: c.rightField,
          WallHeight: c.wallHeight,
          BasepathLength: c.basepathLength,
          FoulTerritoryLine: c.foulTerritoryLine,
          Lighting: c.lighting,
        }
      : null,
  };
}

interface World {
  /** Team ids MMOLDB has games for this season. */
  active: string[];
  leagues: Record<string, MmolbApiLeague>;
  docs: MmolbApiTeamBrief[];
}

function fixtureWorld(): World {
  const teams = [...cricket, ...clover];
  return {
    active: [...teams.map((t) => t.id), "superstar-team"],
    leagues: {
      // Baseball has teams, but none played this season.
      [BASEBALL]: { Name: "Baseball", Emoji: "⚾", Color: "47678e", LeagueType: "Lesser", Teams: ["idle-1", "idle-2"] },
      [CRICKET]: { Name: "Cricket", Emoji: "🦗", Color: "4a8546", LeagueType: "Lesser", Teams: cricket.map((t) => t.id) },
      [CLOVER]: { Name: "Clover", Emoji: "☘️", Color: "39993a", LeagueType: "Greater", Teams: clover.map((t) => t.id) },
      [SUPERSTAR]: { Name: "Superstar", Emoji: "⭐", Color: "ffffff", LeagueType: "Superstar", Teams: ["superstar-team"] },
    },
    docs: teams.map(doc),
  };
}

function mockSources(world: World = fixtureWorld()) {
  query.mockImplementation(async (sql: string) => {
    if (sql.includes("team_ids")) return { rows: [{ season: 18, team_ids: world.active }] };
    throw new Error(`unexpected SQL: ${sql.slice(0, 60)}`);
  });
  // The game lists Greater leagues first; the Superstar league is in neither list.
  fetchState.mockResolvedValue({
    SeasonID: "s18", Day: 183, SeasonStatus: "Regular Season",
    GreaterLeagues: [CLOVER], LesserLeagues: [BASEBALL, CRICKET],
  });
  fetchLeague.mockImplementation(async (id: string) => world.leagues[id]);
  fetchTeamsBrief.mockImplementation(async (ids: string[]) => ({
    teams: world.docs.filter((d) => ids.includes(d._id)),
  }));
}

function req(path: string) {
  return new NextRequest(new URL(path, "http://localhost:3000"));
}

beforeEach(() => {
  vi.resetModules();
  for (const fn of [query, fetchTeamBallpark, fetchState, fetchLeague, fetchTeamsBrief]) fn.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/ballparks", () => {
  it("returns every league, Greater first, with customized-only summaries", async () => {
    mockSources();
    const { GET } = await import("../ballparks/route");
    const res = await GET(req("/api/ballparks"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=60, stale-while-revalidate=60");

    const body = await res.json();
    expect(body.leagues.map((l: { name: string }) => l.name)).toEqual(["Clover", "Baseball", "Cricket"]);
    expect(body.leagues.map((l: { type: string }) => l.type)).toEqual(["Greater", "Lesser", "Lesser"]);
    expect(body.season).toBe(18);
    expect(Number.isNaN(Date.parse(body.asOf))).toBe(false);
    expect(body.probableDefault.surface).toBe("Grass");

    const cricketBody = body.leagues.find((l: { id: string }) => l.id === CRICKET);
    expect([cricketBody.summary.active, cricketBody.summary.customized]).toEqual([23, 19]);
    expect(Math.round(cricketBody.summary.ranges.leftField.avg)).toBe(335);
    expect(cricketBody.teams).toHaveLength(23);

    const pueblo = cricketBody.teams.find((t: BallparkTeam) => t.id === PUEBLO);
    expect(pueblo.config).toMatchObject({ surface: "Tall Grass", rightField: 200, basepathLength: 100 });

    const uncustomized = cricketBody.teams.filter((t: BallparkTeam) => t.config === null);
    expect(uncustomized).toHaveLength(4);

    const empty = body.leagues.find((l: { id: string }) => l.id === BASEBALL);
    expect(empty.summary).toEqual({ active: 0, customized: 0, surfaces: [], ranges: null });
    expect(empty.teams).toEqual([]);

    // Only active teams are fetched; the Superstar team belongs to no listed league.
    expect(fetchTeamsBrief.mock.calls.flatMap(([ids]) => ids).sort()).toEqual([...cricket, ...clover].map((t) => t.id).sort());
    expect([body.game.active, body.game.customized]).toEqual([31, 27]);
  });

  it("takes names, league moves and park settings from the game, not MMOLDB", async () => {
    const world = fixtureWorld();
    const moved = cricket.find((t) => t.config && t.id !== PUEBLO);
    if (!moved) throw new Error("fixture needs a customized Cricket park other than Pueblo");
    // The team now sits in Baseball's list, not Cricket's.
    world.leagues[CRICKET].Teams = world.leagues[CRICKET].Teams.filter((id) => id !== moved.id);
    world.leagues[BASEBALL].Teams.push(moved.id);
    world.docs = world.docs.map((d) => {
      const c = d.BallparkConfig;
      if (d._id !== PUEBLO || !c) return d;
      return { ...d, Name: "Renamed Chilies", BallparkConfig: { ...c, Lighting: 90000 } };
    });
    mockSources(world);
    const { GET } = await import("../ballparks/route");
    const body = await (await GET(req("/api/ballparks"))).json();

    const byId = (leagueId: string) => body.leagues.find((l: { id: string }) => l.id === leagueId);
    expect(byId(BASEBALL).teams.map((t: BallparkTeam) => t.id)).toEqual([moved.id]);
    expect(byId(BASEBALL).teams[0].leagueId).toBe(BASEBALL);
    expect(byId(CRICKET).teams.some((t: BallparkTeam) => t.id === moved.id)).toBe(false);

    const pueblo = byId(CRICKET).teams.find((t: BallparkTeam) => t.id === PUEBLO);
    expect(pueblo.name).toBe("Renamed Chilies");
    expect(pueblo.config.lighting).toBe(90000);
    expect(byId(CRICKET).summary.ranges.lighting.max).toBe(90000);
  });

  it("asks the game for at most 100 teams per call", async () => {
    const world = fixtureWorld();
    const many = Array.from({ length: 230 }, (_, i): BallparkTeam => ({
      id: `t${i}`, leagueId: CRICKET, location: "Town", name: `Team ${i}`, emoji: "", color: "", ballparkName: null, config: null,
    }));
    world.active.push(...many.map((t) => t.id));
    world.leagues[CRICKET].Teams.push(...many.map((t) => t.id));
    world.docs.push(...many.map(doc));
    mockSources(world);
    const { GET } = await import("../ballparks/route");
    const body = await (await GET(req("/api/ballparks"))).json();
    expect(fetchTeamsBrief.mock.calls.map(([ids]) => ids.length)).toEqual([100, 100, 61]);
    expect(body.leagues.find((l: { id: string }) => l.id === CRICKET).teams).toHaveLength(253);
  });

  it("reads a team the bulk reply left out on its own, and drops one the game no longer has", async () => {
    const world = fixtureWorld();
    const left = cricket.find((t) => t.config && t.id !== PUEBLO);
    if (!left) throw new Error("fixture needs a customized Cricket park other than Pueblo");
    world.docs = world.docs.filter((d) => d._id !== left.id && d._id !== PUEBLO);
    mockSources(world);
    const { MmolbApiNotFoundError } = await import("@/lib/mmolb-api");
    fetchTeamBallpark.mockImplementation(async (id: string) => {
      if (id === PUEBLO) throw new MmolbApiNotFoundError(`/team/${id}`);
      return { ...doc(left), Name: "Read Alone", League: CRICKET, BallparkRelics: [] };
    });
    const { GET } = await import("../ballparks/route");
    const body = await (await GET(req("/api/ballparks"))).json();

    const teams: BallparkTeam[] = body.leagues.find((l: { id: string }) => l.id === CRICKET).teams;
    expect(fetchTeamBallpark.mock.calls.map(([id]) => id).sort()).toEqual([left.id, PUEBLO].sort());
    expect(teams.find((t) => t.id === left.id)?.name).toBe("Read Alone");
    expect(teams.some((t) => t.id === PUEBLO)).toBe(false);
    expect(teams).toHaveLength(22);
  });

  // Baseball is read before Cricket, so each case catches a "first list wins" or "last list wins" shortcut.
  it.each([
    { owner: CRICKET, other: BASEBALL },
    { owner: BASEBALL, other: CRICKET },
  ])("lets the team's own doc settle a team listed by two leagues ($owner)", async ({ owner, other }) => {
    const world = fixtureWorld();
    world.leagues[BASEBALL].Teams.push(PUEBLO); // listed in Baseball and Cricket at once
    mockSources(world);
    const pueblo = world.docs.find((d) => d._id === PUEBLO);
    if (!pueblo) throw new Error("fixture needs Pueblo");
    fetchTeamBallpark.mockResolvedValue({ ...pueblo, League: owner, BallparkRelics: [] });
    const { GET } = await import("../ballparks/route");
    const body = await (await GET(req("/api/ballparks"))).json();

    const listed = (id: string) => body.leagues.find((l: { id: string }) => l.id === id).teams.map((t: BallparkTeam) => t.id);
    expect(fetchTeamBallpark).toHaveBeenCalledWith(PUEBLO);
    expect(listed(owner)).toContain(PUEBLO);
    expect(listed(other)).not.toContain(PUEBLO);
  });

  it("leaves out a rechecked team whose doc names an unlisted league, or isn't the team asked for", async () => {
    const world = fixtureWorld();
    world.leagues[BASEBALL].Teams.push(PUEBLO);
    const left = cricket.find((t) => t.config && t.id !== PUEBLO);
    if (!left) throw new Error("fixture needs a customized Cricket park other than Pueblo");
    world.docs = world.docs.filter((d) => d._id !== left.id);
    mockSources(world);
    const pueblo = world.docs.find((d) => d._id === PUEBLO);
    if (!pueblo) throw new Error("fixture needs Pueblo");
    fetchTeamBallpark.mockImplementation(async (id: string) =>
      id === PUEBLO
        ? { ...pueblo, League: SUPERSTAR, BallparkRelics: [] }
        : { ...pueblo, League: CRICKET, BallparkRelics: [] }, // wrong team back for the left-out one
    );
    const { GET } = await import("../ballparks/route");
    const body = await (await GET(req("/api/ballparks"))).json();

    const all = body.leagues.flatMap((l: { teams: BallparkTeam[] }) => l.teams.map((t) => t.id));
    expect(all).not.toContain(PUEBLO);
    expect(all).not.toContain(left.id);
    expect(all).toHaveLength(29);
  });

  it("keeps the last good copy when a one-by-one read fails for a reason other than 404", async () => {
    mockSources();
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { GET } = await import("../ballparks/route");
    const first = await (await GET(req("/api/ballparks"))).json();

    const world = fixtureWorld();
    world.docs = world.docs.filter((d) => d._id !== PUEBLO);
    mockSources(world);
    fetchTeamBallpark.mockRejectedValue(new Error("timeout"));
    now.mockReturnValue(1_000_000 + 16 * 60 * 1000);
    const res = await GET(req("/api/ballparks"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.asOf).toBe(first.asOf);
    expect(body.leagues.find((l: { id: string }) => l.id === CRICKET).teams.map((t: BallparkTeam) => t.id)).toContain(PUEBLO);
  });

  it("refuses a bulk reply missing more than 20 teams instead of shrinking the leagues", async () => {
    const world = fixtureWorld();
    world.docs = world.docs.slice(0, 5);
    mockSources(world);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { GET } = await import("../ballparks/route");
    const res = await GET(req("/api/ballparks"));
    expect(res.status).toBe(500);
    expect(fetchTeamBallpark).not.toHaveBeenCalled();
  });

  it("serves repeat calls from the 15-minute cache", async () => {
    mockSources();
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const { GET } = await import("../ballparks/route");
    await GET(req("/api/ballparks"));
    now.mockReturnValue(1_000_000 + 14 * 60 * 1000);
    await GET(req("/api/ballparks"));
    expect(query).toHaveBeenCalledTimes(1);
    expect(fetchLeague).toHaveBeenCalledTimes(3);

    now.mockReturnValue(1_000_000 + 16 * 60 * 1000);
    await GET(req("/api/ballparks"));
    expect(fetchLeague).toHaveBeenCalledTimes(6);
  });

  it("serves the last good copy when a refresh fails, and waits a minute before trying again", async () => {
    mockSources();
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { GET } = await import("../ballparks/route");
    await GET(req("/api/ballparks"));
    expect(query).toHaveBeenCalledTimes(1);

    now.mockReturnValue(1_000_000 + 16 * 60 * 1000);
    fetchLeague.mockRejectedValue(new Error("game API down"));
    const res = await GET(req("/api/ballparks"));
    expect(res.status).toBe(200);
    expect((await res.json()).game.active).toBe(31);
    expect(query).toHaveBeenCalledTimes(2);

    // Requests inside the minute get the saved copy without another refresh.
    now.mockReturnValue(1_000_000 + 16 * 60 * 1000 + 30_000);
    expect((await GET(req("/api/ballparks"))).status).toBe(200);
    expect(query).toHaveBeenCalledTimes(2);

    // After it, the next request tries the game again and recovers.
    mockSources();
    now.mockReturnValue(1_000_000 + 17 * 60 * 1000 + 1);
    expect((await GET(req("/api/ballparks"))).status).toBe(200);
    expect(query).toHaveBeenCalledTimes(3);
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
