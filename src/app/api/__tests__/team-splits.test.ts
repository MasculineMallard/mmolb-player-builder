import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "../teams/[id]/splits/route";
import { testSplits, type TeamSample } from "@/lib/team-splits";

const query = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ default: { query } }));
const id = "6855b2eed613545fed9fce66";
function get(team = id) {
  return GET(new NextRequest("http://localhost/pop/api/teams/" + team + "/splits"), {
    params: Promise.resolve({ id: team }),
  });
}

function game(num: number, home: boolean, season = 18) {
  return {
    id: String(num), current_season: 18, season, day: num, version: "1",
    home, home_score: 5, away_score: 3,
  };
}

function halves(num: number) {
  return [
    { id: String(num), visiting: false, counts: [40, 14, 2, 4, 7, 15, 50, 3, 10, 2, 2, 3, 1, 4] },
    { id: String(num), visiting: true, counts: [36, 9, 1, 2, 6, 8, 40, 1, 8, 1, 0, 2, 2, 3] },
  ];
}

beforeEach(() => query.mockReset());

describe("GET team splits", () => {
  it("refreshes the schedule on every load, including late final scores and season rollover", async () => {
    const away = game(1, false, 17), home = game(3, true);
    const incomplete = { ...game(2, true), away_score: null };
    const initial = { rows: [away, incomplete, home] };
    query.mockResolvedValueOnce(initial).mockResolvedValueOnce({ rows: [...halves(1), ...halves(3)] });
    const res = await get();
    expect(res.headers.get("cache-control")).toBe("no-store");
    const data: TeamSample = await res.json();
    expect(data.seasons[18]).toMatchObject({ home: 1, away: 0, lastDay: 3, omitted: 1 });
    // Won 5-3 at home in S18; lost 3-5 away in S17; the game with no final yet counts neither way.
    expect(data.seasons[18].record).toEqual({ home: { w: 1, l: 0 }, away: { w: 0, l: 0 } });
    expect(data.seasons[17].record).toEqual({ home: { w: 0, l: 0 }, away: { w: 0, l: 1 } });
    expect(query.mock.calls[0][1]).toEqual([id]);
    expect(query.mock.calls[1][1]).toEqual([["1","3"]]);
    const standard = testSplits(data, [17, 18], false)!;
    expect(standard.values.map(v => v.h)).toEqual([5, 14/40, 2/40, 4/40, 7/40, 3, 9/36, 1/36, 2/36, 6/36]);
    const expanded = testSplits(data, [17, 18], true)!;
    expect(expanded.values.map(v => v.h)).toEqual([15/50, 3/10, 2/40, 2/3, 1/4, 8/40, 1/8, 1/36, 0, 2/3]);
    expect(expanded.values.map(v => v.a)).toEqual(expanded.values.map(v => v.vis));
    expect(expanded.values[3]).toMatchObject({ hn: 2, hd: 3, an: 0, ad: 2 });

    query.mockResolvedValueOnce(initial);
    expect(await (await get()).json()).toEqual(data);
    expect(query).toHaveBeenCalledTimes(3);

    query.mockResolvedValueOnce({ rows: [away, game(2, true), home] })
      .mockResolvedValueOnce({ rows: [...halves(1), ...halves(2), ...halves(3)] });
    const late = await (await get()).json();
    expect(late.seasons[18]).toMatchObject({ home: 2, omitted: 0 });

    query.mockResolvedValueOnce({ rows: [{ ...game(4, false, 19), current_season: 19 }] })
      .mockResolvedValueOnce({ rows: halves(4) });
    const next = await (await get()).json();
    expect(Object.keys(next.seasons)).toEqual(["18","19"]);
    expect(next.currentSeason).toBe(19);
    expect(next.seasons[19].lastDay).toBe(4);
  });

  it("coalesces concurrent requests, retries missing halves, and keeps home games first", async () => {
    const games = { rows: [game(1, false), game(2, true)] };
    query.mockResolvedValueOnce(games).mockResolvedValueOnce({ rows: [...halves(1), halves(2)[0]] });
    const responses = await Promise.all([get("other"), get("other")]);
    expect(query).toHaveBeenCalledTimes(2);
    for (const response of responses) {
      // The home win's play-by-play is incomplete, so it leaves the sample but still counts in the record.
      expect((await response.json()).seasons[18]).toMatchObject({
        omitted: 1, home: 0, away: 1, record: { home: { w: 1, l: 0 }, away: { w: 0, l: 1 } },
      });
    }
    query.mockResolvedValueOnce(games).mockResolvedValueOnce({ rows: [...halves(1), ...halves(2)] });
    const refreshed = await (await get("other")).json();
    expect(refreshed.seasons[18].games.map((g: number[]) => g[1])).toEqual([5,3]);
  });

  it("returns empty seasons without querying events and hides database errors", async () => {
    expect((await get("a!")).status).toBe(400);
    expect(query).not.toHaveBeenCalled();
    query.mockResolvedValueOnce({ rows: [{ current_season: 18, id: null }] });
    expect((await (await get("empty")).json()).seasons[18].games).toEqual([]);
    expect(query).toHaveBeenCalledTimes(1);
    query.mockRejectedValueOnce(new Error("internal details"));
    const failed = await get("unavailable");
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ error: "Team splits unavailable" });
  });
});
