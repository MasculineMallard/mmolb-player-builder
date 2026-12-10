// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "@/lib/__tests__/__fixtures__/ballparks-cricket-clover-2026-12-08.json";
import { PROBABLE_DEFAULT, summarizeParks, type BallparkTeam, type LiveBallpark } from "@/lib/ballpark";
import type { BallparksPayload } from "@/lib/ballpark-data";
import { DirtDiaryView, formatAsOf } from "../DirtDiaryView";
import { trackPos } from "../LeagueRanges";

const search = vi.hoisted(() => ({ value: "" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search.value),
}));

const CRICKET = "6805db0cac48194de3cd3fec";
const CLOVER = "6805db0cac48194de3cd3fe4";
const PUEBLO = "6855b2eed613545fed9fce66";
const PINEAPPLE = "6805db0cac48194de3cd3fe5";
const BADGERS = "6805db0cac48194de3cd4056";

const cricket = fixture.leagues.Cricket as BallparkTeam[];
const clover = fixture.leagues.Clover as BallparkTeam[];
// Two Pineapple parks from the live league (2026-12-10). Boston sorts first, so opening on the Badgers is the default rule, not the alphabetical fallback.
const pineapple: BallparkTeam[] = [
  {
    id: "6805db0cac48194de3cd408f", leagueId: PINEAPPLE, location: "Boston", name: "Street Sweepers", emoji: "🧹", color: "664d4d", ballparkName: "The Brume",
    config: { surface: "Grass", leftField: 330, centerField: 400, rightField: 330, wallHeight: 18, basepathLength: 90, foulTerritoryLine: 60, lighting: 50000 },
  },
  {
    id: BADGERS, leagueId: PINEAPPLE, location: "Durhamshire", name: "Badgers", emoji: "🦡", color: "4d5166", ballparkName: "Sett Expanse",
    config: { surface: "Tall Grass", leftField: 330, centerField: 400, rightField: 330, wallHeight: 8, basepathLength: 90, foulTerritoryLine: 60, lighting: 50000 },
  },
];
const pineappleLeague = { id: PINEAPPLE, name: "Pineapple", emoji: "🍍", color: "feea63", type: "Greater" as const };

const payload: BallparksPayload = {
  asOf: "2026-12-08T06:26:42Z",
  season: 18,
  game: summarizeParks([...cricket, ...clover, ...pineapple]),
  leagues: [
    { id: CLOVER, name: "Clover", emoji: "☘️", color: "39993a", type: "Greater", summary: summarizeParks(clover), teams: clover },
    { ...pineappleLeague, summary: summarizeParks(pineapple), teams: pineapple },
    { id: CRICKET, name: "Cricket", emoji: "🦗", color: "4a8546", type: "Lesser", summary: summarizeParks(cricket), teams: cricket },
  ],
  probableDefault: PROBABLE_DEFAULT,
};

const PUEBLO_RELICS = ["greater-shining", "greater-joyful", "lesser-joyful", "lesser-shining", "lesser-joyful"];

function liveFor(id: string): LiveBallpark {
  const row = [...cricket, ...clover, ...pineapple].find((t) => t.id === id)!;
  return { ...row, relics: id === PUEBLO ? PUEBLO_RELICS : [] };
}

const fetchMock = vi.fn(async (url: string) => {
  if (url === "/pop/api/ballparks") return { ok: true, json: async () => payload };
  const m = url.match(/^\/pop\/api\/teams\/([^/]+)\/ballpark$/);
  if (m) return { ok: true, json: async () => liveFor(decodeURIComponent(m[1])) };
  return { ok: false, status: 404, json: async () => ({}) };
});

beforeEach(() => {
  search.value = "";
  window.history.replaceState(null, "", "/");
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("DirtDiaryView", () => {
  it("opens on Pineapple and the Durhamshire Badgers, and switching leagues switches the parks", async () => {
    render(<DirtDiaryView />);
    expect(await screen.findByRole("heading", { level: 2, name: "Sett Expanse" })).toBeTruthy();
    expect(screen.getByText("Dimensions, Illumination, Relics & Terrain for every ballpark")).toBeTruthy();
    expect(screen.getByText("Data as of Dec 8, 06:26 UTC")).toBeTruthy();
    expect(screen.queryByText(/active parks customized/)).toBeNull();
    expect(screen.queryByText(/customized parks only/)).toBeNull();
    const teamSelect = screen.getByLabelText("Select team ballpark") as HTMLSelectElement;
    expect(teamSelect.options[0].textContent).toContain("Boston Street Sweepers");
    expect(teamSelect.value).toBe(BADGERS);
    await waitFor(() => expect(window.location.search).toBe(`?league=${PINEAPPLE}&team=${BADGERS}`));

    fireEvent.change(screen.getByLabelText("Select league"), { target: { value: CLOVER } });
    await waitFor(() => expect(clover.map((t) => t.id)).toContain(teamSelect.value));
    await waitFor(() => expect(window.location.search).toBe(`?league=${CLOVER}&team=${teamSelect.value}`));
    const bricks = await screen.findByTestId("surface-bricks");
    expect(bricks.textContent).toContain("Clover surfaces");
    const rows = within(bricks).getAllByRole("listitem");
    const surfaces = summarizeParks(clover).surfaces;
    expect(rows.map((r) => r.getAttribute("aria-label"))).toEqual(
      surfaces.map((x) => `${x.name}: ${x.count} ${x.count === 1 ? "park" : "parks"}`),
    );
    // Name first, no printed count: the bricks are the count.
    expect(rows.map((r) => r.firstElementChild?.textContent)).toEqual(surfaces.map((x) => x.name));
    expect(rows.map((r) => r.textContent)).toEqual(surfaces.map((x) => x.name));
    rows.forEach((r, i) => expect(r.querySelectorAll("svg")).toHaveLength(surfaces[i].count));
    expect(bricks.querySelectorAll("svg")).toHaveLength(8);
  });

  it("opens on Pineapple's first park when the Badgers aren't listed", async () => {
    const withoutBadgers = pineapple.filter((t) => t.id !== BADGERS);
    fetchMock.mockImplementationOnce(async () => ({
      ok: true,
      json: async () => ({
        ...payload,
        leagues: payload.leagues.map((l) => (l.id === PINEAPPLE ? { ...l, summary: summarizeParks(withoutBadgers), teams: withoutBadgers } : l)),
      }),
    }));
    render(<DirtDiaryView />);
    expect(await screen.findByRole("heading", { level: 2, name: "The Brume" })).toBeTruthy();
    await waitFor(() => expect(window.location.search).toBe(`?league=${PINEAPPLE}&team=${withoutBadgers[0].id}`));
  });

  it("shows the park's own number beside each range bar", async () => {
    search.value = `league=${CRICKET}&team=${PUEBLO}`;
    render(<DirtDiaryView />);
    await screen.findByRole("heading", { level: 2, name: "State Fairgrounds" });
    const pueblo = cricket.find((t) => t.id === PUEBLO)!.config!;
    expect(within(screen.getByTestId("range-wallHeight")).getByTestId("park-value").textContent).toBe(String(pueblo.wallHeight));
    expect(within(screen.getByTestId("range-basepathLength")).getByTestId("park-value").textContent).toBe(String(pueblo.basepathLength));
    // Every mark shares one scale inset by half the 8 px square, so the square never leaves the track.
    expect(trackPos(0)).toBe("calc(4px + (100% - 8px) * 0.0000)");
    expect(trackPos(100)).toBe("calc(4px + (100% - 8px) * 1.0000)");
    const marker = within(screen.getByTestId("range-rightField")).getByTestId("park-marker");
    expect(marker.getAttribute("style")).toMatch(/calc\(4px \+ .*100% - 8px/);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows a Greater relic's name and effect on hover and tap", async () => {
    search.value = `league=${CRICKET}&team=${PUEBLO}`;
    render(<DirtDiaryView />);
    await waitFor(() => expect(screen.getAllByTestId("relic-icon")).toHaveLength(4));

    const icons = screen.getAllByTestId("relic-icon");
    expect(icons.map((i) => i.getAttribute("data-tier"))).toEqual(["Lesser", "Lesser", "Greater", "Greater"]);
    expect(icons[0].getAttribute("aria-label")).toBe("Lesser Joyful Relic ×2");
    expect(within(icons[0]).getByText("×2", { selector: "[aria-hidden='true']:not([data-relic-tip])" })).toBeTruthy();

    const shining = icons[2];
    fireEvent.mouseEnter(shining);
    const tip = shining.querySelector("[data-relic-tip]")!;
    expect(tip.textContent).toBe("Greater Shining RelicSunny Weather has 200% increased effect.");
    expect(shining.getAttribute("aria-label")).toBe("Greater Shining Relic: Sunny Weather has 200% increased effect.");

    fireEvent.click(shining);
    expect(shining.getAttribute("data-open")).toBe("true");
    fireEvent.click(shining);
    expect(shining.getAttribute("data-open")).toBe("false");
  });

  it("says when a park has no relics and reads the team from the URL", async () => {
    const other = cricket.find((t) => t.id !== PUEBLO && t.config)!;
    search.value = `league=${CRICKET}&team=${other.id}`;
    render(<DirtDiaryView />);
    expect(await screen.findByText("No weather relics equipped.")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: other.ballparkName! })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(`/pop/api/teams/${other.id}/ballpark`, expect.anything());
  });

  it("draws an uncustomized park as the probable default", async () => {
    const plain = cricket.find((t) => !t.config)!;
    search.value = `league=${CRICKET}&team=${plain.id}`;
    render(<DirtDiaryView />);
    expect(await screen.findByText("Probable default park")).toBeTruthy();
    expect(screen.getByTestId("park-stage").getAttribute("data-default")).toBe("true");
  });

  it("shows an error when the league data fails to load", async () => {
    fetchMock.mockImplementationOnce(async () => ({ ok: false, status: 500, json: async () => ({}) }));
    render(<DirtDiaryView />);
    expect((await screen.findByRole("alert")).textContent).toContain("Ballpark data failed to load (500)");
  });
});

describe("formatAsOf", () => {
  it("formats MMOLDB's UTC stamp", () => {
    expect(formatAsOf("2026-12-08T06:26:42Z")).toBe("Data as of Dec 8, 06:26 UTC");
    expect(formatAsOf(null)).toBe("");
  });
});
