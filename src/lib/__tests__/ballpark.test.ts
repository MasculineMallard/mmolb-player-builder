import { describe, it, expect } from "vitest";
import {
  PROBABLE_DEFAULT,
  SETTING_KEYS,
  parkDelta,
  rankSurfaces,
  summarizeParks,
  topSurfaces,
  type BallparkTeam,
} from "../ballpark";
import fixture from "./__fixtures__/ballparks-cricket-clover-2026-12-08.json";

const cricket = fixture.leagues.Cricket as BallparkTeam[];
const clover = fixture.leagues.Clover as BallparkTeam[];
const PUEBLO_ID = "6855b2eed613545fed9fce66";

describe("summarizeParks: Cricket snapshot (2026-12-08)", () => {
  const s = summarizeParks(cricket);

  it("counts customized of active parks (19 of 23)", () => {
    expect(s.active).toBe(23);
    expect(s.customized).toBe(19);
  });

  it("averages and ranges use customized parks only", () => {
    expect(s.ranges).not.toBeNull();
    const r = s.ranges!;
    expect([r.leftField.min, Math.round(r.leftField.avg), r.leftField.max]).toEqual([300, 335, 370]);
    expect([r.rightField.min, Math.round(r.rightField.avg), r.rightField.max]).toEqual([200, 327, 370]);
    expect([r.centerField.min, Math.round(r.centerField.avg), r.centerField.max]).toEqual([300, 395, 420]);
    expect([r.wallHeight.min, Math.round(r.wallHeight.avg), r.wallHeight.max]).toEqual([1, 19, 50]);
    expect([r.lighting.min, Math.round(r.lighting.avg), r.lighting.max]).toEqual([500, 45447, 80000]);
  });

  it("ranks surfaces with ties broken alphabetically", () => {
    expect(s.surfaces.slice(0, 5).map((x) => [x.name, x.count, x.label])).toEqual([
      ["Tall Grass", 4, "#1"],
      ["Grass", 3, "T-2"],
      ["Mud", 3, "T-2"],
      ["Concrete", 2, "T-4"],
      ["Snow", 2, "T-4"],
    ]);
    expect(s.surfaces.reduce((n, x) => n + x.count, 0)).toBe(19);
  });

  it("gives Pueblo's settings-table deltas against the league average", () => {
    const pueblo = cricket.find((t) => t.id === PUEBLO_ID)!;
    expect(parkDelta(pueblo.config!, s.ranges!)).toEqual({
      leftField: 5,
      centerField: 5,
      rightField: -127,
      wallHeight: -9,
      basepathLength: 10,
      foulTerritoryLine: 2,
      lighting: 4553,
    });
  });
});

describe("summarizeParks: Greater league (Clover, 8 teams)", () => {
  const s = summarizeParks(clover);

  it("counts all 8 parks as customized", () => {
    expect([s.active, s.customized]).toEqual([8, 8]);
  });

  it("collapses a single-value range to min = avg = max", () => {
    expect(s.ranges!.leftField).toEqual({ min: 330, avg: 330, max: 330 });
  });

  it("shows the third card's tie and lists the surfaces that didn't fit", () => {
    const { top, alsoTied } = topSurfaces(s.surfaces);
    expect(top.map((x) => [x.name, x.label])).toEqual([
      ["Grass", "#1"],
      ["Mud", "T-2"],
      ["Sand", "T-2"],
    ]);
    expect(alsoTied.map((x) => x.name)).toEqual(["Tall Grass", "Turf"]);
  });
});

describe("summarizeParks: across leagues (game-wide scale)", () => {
  const c = summarizeParks(cricket);
  const g = summarizeParks(clover);
  const all = summarizeParks([...cricket, ...clover]);

  it("adds counts", () => {
    expect([all.active, all.customized]).toEqual([31, 27]);
  });

  it("takes the outer min/max and the park-weighted mean of every setting", () => {
    for (const key of SETTING_KEYS) {
      const a = c.ranges![key];
      const b = g.ranges![key];
      expect(all.ranges![key].min).toBe(Math.min(a.min, b.min));
      expect(all.ranges![key].max).toBe(Math.max(a.max, b.max));
      expect(all.ranges![key].avg).toBeCloseTo((a.avg * 19 + b.avg * 8) / 27, 9);
    }
  });
});

describe("summarizeParks: edge cases", () => {
  it("returns null ranges when no park is customized", () => {
    const team: BallparkTeam = { ...cricket[0], config: null };
    const s = summarizeParks([team]);
    expect(s).toEqual({ active: 1, customized: 0, surfaces: [], ranges: null });
  });

  it("handles an empty league", () => {
    expect(summarizeParks([])).toEqual({ active: 0, customized: 0, surfaces: [], ranges: null });
  });
});

describe("rankSurfaces / topSurfaces", () => {
  it("uses competition ranks (1, 2, 2, 4)", () => {
    const ranked = rankSurfaces(new Map([["Ice", 2], ["Mud", 3], ["Grass", 5], ["Clay", 3]]));
    expect(ranked.map((x) => [x.name, x.rank, x.label])).toEqual([
      ["Grass", 1, "#1"],
      ["Clay", 2, "T-2"],
      ["Mud", 2, "T-2"],
      ["Ice", 4, "#4"],
    ]);
  });

  it("returns fewer than three cards without tie notes", () => {
    const { top, alsoTied } = topSurfaces(rankSurfaces(new Map([["Grass", 1]])));
    expect(top).toHaveLength(1);
    expect(alsoTied).toEqual([]);
  });
});

describe("PROBABLE_DEFAULT", () => {
  it("is the inferred default park", () => {
    expect(PROBABLE_DEFAULT).toEqual({
      surface: "Grass",
      leftField: 330,
      centerField: 400,
      rightField: 330,
      wallHeight: 8,
      basepathLength: 90,
      foulTerritoryLine: 60,
      lighting: 50000,
    });
  });
});
