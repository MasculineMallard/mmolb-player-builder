import { describe, expect, it } from "vitest";
import { testSplits, type SeasonSample } from "../team-splits";

const id = "6855b2eed613545fed9fce66";
function season(home: number, away: number): SeasonSample {
  const games = Array.from({ length: home + away }, (_, i) => {
    const game = Array(30).fill(0);
    game[0] = game[6] = 40;
    game[1] = i < home ? 6 : 1;
    game[7] = 3;
    return game;
  });
  return { home, away, games, lastDay: games.length, omitted: 0, record: { home: { w: 0, l: 0 }, away: { w: 0, l: 0 } } };
}

describe("home and away rates", () => {
  it("includes ties in the exact two-sided tail and pools opportunities", () => {
    const sample = season(6, 6);
    sample.games[0][2] = 10;
    sample.games[0][0] = 20;
    const split = testSplits({ id, currentSeason: 19, seasons: { 19: sample } }, [19], false)!;
    expect(split.method).toBe("exact");
    expect(split.values[0]).toMatchObject({ h: 6, a: 1, delta: 5, p: 2 / 924, flag: true });
    expect(split.values[1].h).toBe(10 / 220);
    expect(split.values[5]).toMatchObject({ p: 1, delta: 0, flag: false });
  });

  it("excludes assignments with no attempts and leaves unavailable rates blank", () => {
    const sample = season(6, 6);
    sample.games[0][17] = sample.games[0][18] = sample.games[8][18] = 1;
    const split = testSplits({ id, currentSeason: 18, seasons: { 18: sample } }, [18], true)!;
    // Only assignments that separate the two attempts have defined home and away rates.
    expect(split.values[3]).toMatchObject({ h: 1, a: 0, p: 1, limit: 1, ways: 504 });
    expect(split.values[4]).toMatchObject({ h: null, a: null, delta: null, p: null });
  });

  it("keeps season effects fixed while shuffling unequal home and road schedules", () => {
    const seasons = { 18: season(10, 2), 19: season(2, 10) };
    seasons[18].games.forEach(row => { row[1] = 8; });
    seasons[19].games.forEach(row => { row[1] = 2; });
    const split = testSplits({ id, currentSeason: 19, seasons }, [18, 19], false)!;
    expect(split.method).toBe("sampled");
    expect(split.values[0]).toMatchObject({ h: 7, a: 3, p: 1, limit: 4 });
  });

  it("requires both venues, six games on each side and an exchangeable season for testing", () => {
    const team = { id, currentSeason: 19, seasons: { 18: season(7, 0), 19: season(0, 7) } };
    expect(testSplits(team, [18], false)).toBeNull();
    expect(testSplits(team, [18, 19], false)?.method).toBe("short");
    team.seasons[19] = season(5, 7);
    expect(testSplits(team, [19], false)?.values[0]).toMatchObject({ h: 6, a: 1, p: null });
  });
});
