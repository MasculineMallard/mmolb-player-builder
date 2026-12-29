// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "@/lib/__tests__/__fixtures__/ballparks-cricket-clover-2026-12-08.json";
import { PROBABLE_DEFAULT, summarizeParks, type BallparkTeam, type LiveBallpark } from "@/lib/ballpark";
import type { BallparksPayload } from "@/lib/ballpark-data";
import { DirtDiaryView, formatAsOf, fullTeamName } from "../DirtDiaryView";
import { formatSetting, trackPos } from "../LeagueRanges";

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

function payloadWith(pine: BallparkTeam[] = pineapple, cri: BallparkTeam[] = cricket): BallparksPayload {
  return {
    asOf: "2026-12-08T06:26:42Z",
    season: 18,
    game: summarizeParks([...cri, ...clover, ...pine]),
    leagues: [
      { id: CLOVER, name: "Clover", emoji: "☘️", color: "39993a", type: "Greater", summary: summarizeParks(clover), teams: clover },
      { ...pineappleLeague, summary: summarizeParks(pine), teams: pine },
      { id: CRICKET, name: "Cricket", emoji: "🦗", color: "4a8546", type: "Lesser", summary: summarizeParks(cri), teams: cri },
    ],
    probableDefault: PROBABLE_DEFAULT,
  };
}

/** What /api/ballparks serves in the current test; the live team route serves the same rows unless overridden. */
let current = payloadWith();
let liveOverrides: Record<string, BallparkTeam> = {};

const PUEBLO_RELICS = ["greater-shining", "greater-joyful", "lesser-joyful", "lesser-shining", "lesser-joyful"];

function liveFor(id: string): LiveBallpark | null {
  const row = liveOverrides[id] ?? current.leagues.flatMap((l) => l.teams).find((t) => t.id === id);
  return row ? { ...row, relics: id === PUEBLO ? PUEBLO_RELICS : [] } : null;
}

async function serve(url: string) {
  if (url === "/pop/api/ballparks") return { ok: true, status: 200, json: async () => current };
  const m = url.match(/^\/pop\/api\/teams\/([^/]+)\/ballpark$/);
  const live = m ? liveFor(decodeURIComponent(m[1])) : null;
  if (live) return { ok: true, status: 200, json: async () => live };
  return { ok: false, status: 404, json: async () => ({}) };
}
const fetchMock = vi.fn(serve);

beforeEach(() => {
  search.value = "";
  current = payloadWith();
  liveOverrides = {};
  window.history.replaceState(null, "", "/");
  fetchMock.mockClear();
  fetchMock.mockImplementation(serve);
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
    // Screen readers get the count in words; the visible row is the name, then the bricks, no number.
    expect(rows.map((r) => r.querySelector(".sr-only")?.textContent)).toEqual(
      surfaces.map((x) => `${x.name}: ${x.count} ${x.count === 1 ? "park" : "parks"}`),
    );
    expect(rows.map((r) => r.children[0].textContent)).toEqual(surfaces.map((x) => x.name));
    rows.forEach((r, i) => {
      expect(r.children[0].getAttribute("aria-hidden")).toBe("true");
      expect(r.children[1].getAttribute("aria-hidden")).toBe("true");
      expect(r.children[1].textContent).toBe("");
      expect(r.children[1].querySelectorAll("svg")).toHaveLength(surfaces[i].count);
    });
    expect(bricks.querySelectorAll("svg")).toHaveLength(8);
  });

  it("opens on Pineapple's first park when the Badgers aren't listed", async () => {
    const withoutBadgers = pineapple.filter((t) => t.id !== BADGERS);
    current = payloadWith(withoutBadgers);
    render(<DirtDiaryView />);
    expect(await screen.findByRole("heading", { level: 2, name: "The Brume" })).toBeTruthy();
    await waitFor(() => expect(window.location.search).toBe(`?league=${PINEAPPLE}&team=${withoutBadgers[0].id}`));
  });

  it("follows the Badgers if they move to another league", async () => {
    current = payloadWith([pineapple[0]], [...cricket, { ...pineapple[1], leagueId: CRICKET }]);
    render(<DirtDiaryView />);
    expect(await screen.findByRole("heading", { level: 2, name: "Sett Expanse" })).toBeTruthy();
    await waitFor(() => expect(window.location.search).toBe(`?league=${CRICKET}&team=${BADGERS}`));
  });

  it("opens any other league on the top team in its list (Cricket no longer prefers Pueblo)", async () => {
    render(<DirtDiaryView />);
    await screen.findByRole("heading", { level: 2, name: "Sett Expanse" });
    fireEvent.change(screen.getByLabelText("Select league"), { target: { value: CRICKET } });
    const teamSelect = screen.getByLabelText("Select team ballpark") as HTMLSelectElement;
    await waitFor(() => expect(cricket.map((t) => t.id)).toContain(teamSelect.value));
    const top = teamSelect.options[0].value;
    expect(top).not.toBe(PUEBLO);
    expect(teamSelect.value).toBe(top);
    const topPark = cricket.find((t) => t.id === top)!.ballparkName!;
    expect(await screen.findByRole("heading", { level: 2, name: topPark })).toBeTruthy();
    await waitFor(() => expect(window.location.search).toBe(`?league=${CRICKET}&team=${top}`));
  });

  it("switches the wall between curved and straight, and keeps the choice across teams", async () => {
    render(<DirtDiaryView />);
    await screen.findByRole("heading", { level: 2, name: "Sett Expanse" });
    const curved = screen.getByRole("button", { name: "Curved" });
    const straight = screen.getByRole("button", { name: "Straight" });
    expect(curved.getAttribute("aria-pressed")).toBe("true");
    expect(straight.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("park-stage").getAttribute("data-fence")).toBe("curved");

    fireEvent.click(straight);
    expect(straight.getAttribute("aria-pressed")).toBe("true");
    expect(curved.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("park-stage").getAttribute("data-fence")).toBe("straight");

    fireEvent.change(screen.getByLabelText("Select team ballpark"), { target: { value: pineapple[0].id } });
    expect(await screen.findByRole("heading", { level: 2, name: "The Brume" })).toBeTruthy();
    expect(screen.getByTestId("park-stage").getAttribute("data-fence")).toBe("straight");

    fireEvent.click(curved);
    expect(screen.getByTestId("park-stage").getAttribute("data-fence")).toBe("curved");
  });

  it("opens the Badgers drawn as the probable default if their park isn't customized", async () => {
    current = payloadWith([pineapple[0], { ...pineapple[1], config: null }]);
    render(<DirtDiaryView />);
    expect(await screen.findByText("Probable default park")).toBeTruthy();
    expect((screen.getByLabelText("Select team ballpark") as HTMLSelectElement).value).toBe(BADGERS);
  });

  it("opens a link that names only a team on that team's league and park", async () => {
    search.value = `team=${PUEBLO}`;
    render(<DirtDiaryView />);
    expect(await screen.findByRole("heading", { level: 2, name: "State Fairgrounds" })).toBeTruthy();
    await waitFor(() => expect(window.location.search).toBe(`?league=${CRICKET}&team=${PUEBLO}`));
  });

  it("skips an empty Pineapple for the first league with parks", async () => {
    const all = payloadWith([]);
    current = { ...all, leagues: [all.leagues[1], all.leagues[2]] }; // Pineapple (no teams) first, then Cricket
    render(<DirtDiaryView />);
    await waitFor(() => expect(window.location.search).toMatch(new RegExp(`^\\?league=${CRICKET}&team=`)));
    expect(screen.queryByText(/No team in this league/)).toBeNull();
  });

  it("keeps split filters through an empty league without loading a nonexistent team", async () => {
    current = payloadWith(pineapple, []);
    render(<DirtDiaryView />);
    fireEvent.click(await screen.findByRole("button", { name: "Expanded" }));
    fireEvent.click(screen.getByLabelText("Show visitors"));
    const select = screen.getByLabelText("Select league");
    fireEvent.change(select, { target: { value: CRICKET } });
    expect(screen.getByText(/No team in this league/)).toBeTruthy();
    expect(screen.queryByText("Expanded")).toBeNull();
    fireEvent.change(select, { target: { value: PINEAPPLE } });
    expect(screen.getByRole("button", { name: "Expanded" }).getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByLabelText("Show visitors") as HTMLInputElement).checked).toBe(true);
    await screen.findByText(/Team splits unavailable/);
    expect(fetchMock.mock.calls.map(([url]) => url).filter(url => url.endsWith("/splits")))
      .toEqual(Array(2).fill(`/pop/api/teams/${BADGERS}/splits`));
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

  it("counts the live park in the ranges when it changed after the league list was read", async () => {
    const pueblo = cricket.find((t) => t.id === PUEBLO);
    if (!pueblo?.config) throw new Error("fixture needs Pueblo's customized park");
    // Cricket's listed lights top out at 80K and the whole game's at 80K; the park now runs 90K.
    expect(summarizeParks(cricket).ranges?.lighting.max).toBe(80000);
    liveOverrides = { [PUEBLO]: { ...pueblo, config: { ...pueblo.config, lighting: 90000 } } };
    search.value = `league=${CRICKET}&team=${PUEBLO}`;
    render(<DirtDiaryView />);
    await screen.findByRole("heading", { level: 2, name: "State Fairgrounds" });

    const row = screen.getByTestId("range-lighting");
    await waitFor(() => expect(within(row).getByTestId("park-value").textContent).toBe(formatSetting(90000, "lighting")));
    expect(within(row).getByTitle("League min / avg / max").textContent).toMatch(/\/90K$/);
    // The marker sits at the game-wide max, not past it (jsdom rewrites calc(), so compare through it).
    const atMax = document.createElement("div");
    atMax.style.left = trackPos(100);
    expect(within(row).getByTestId("park-marker").style.left).toBe(atMax.style.left);
    expect(within(row).getByTitle("Game-wide max").textContent).toBe("90K");
  });

  it("follows a team that moved league since the list was read, and stays there for the next pick", async () => {
    const pueblo = cricket.find((t) => t.id === PUEBLO);
    if (!pueblo?.config) throw new Error("fixture needs Pueblo's customized park");
    // Listed in Cricket, but the game now has Pueblo in Clover with 90K lights (Clover's listed max is 80K).
    liveOverrides = { [PUEBLO]: { ...pueblo, leagueId: CLOVER, config: { ...pueblo.config, lighting: 90000 } } };
    search.value = `league=${CRICKET}&team=${PUEBLO}`;
    render(<DirtDiaryView />);

    const leagueSelect = screen.getByLabelText("Select league");
    if (!(leagueSelect instanceof HTMLSelectElement)) throw new Error("league picker should be a select");
    await waitFor(() => expect(leagueSelect.value).toBe(CLOVER));
    await waitFor(() => expect(window.location.search).toBe(`?league=${CLOVER}&team=${PUEBLO}`));
    expect(screen.getByRole("heading", { level: 2, name: "State Fairgrounds" })).toBeTruthy();
    const row = screen.getByTestId("range-lighting");
    expect(within(row).getByTestId("park-value").textContent).toBe("90K");
    expect(within(row).getByTitle("League min / avg / max").textContent).toMatch(/\/90K$/);
    const teamSelect = screen.getByLabelText("Select team ballpark");
    if (!(teamSelect instanceof HTMLSelectElement)) throw new Error("team picker should be a select");
    expect(teamSelect.value).toBe(PUEBLO);

    // Picking a Clover team next stays in Clover, even though the URL's league said Cricket.
    fireEvent.change(teamSelect, { target: { value: clover[0].id } });
    await waitFor(() => expect(window.location.search).toBe(`?league=${CLOVER}&team=${clover[0].id}`));
    expect(leagueSelect.value).toBe(CLOVER);
  });

  it("keeps a followed team in its new league's picker and ranges after picking another team, and out of its old league's", async () => {
    const pueblo = cricket.find((t) => t.id === PUEBLO);
    if (!pueblo?.config) throw new Error("fixture needs Pueblo's customized park");
    // 90K lights: above every listed park, so Clover's span and the game-wide max show whether Pueblo is counted.
    liveOverrides = { [PUEBLO]: { ...pueblo, leagueId: CLOVER, config: { ...pueblo.config, lighting: 90000 } } };
    search.value = `team=${PUEBLO}`;
    render(<DirtDiaryView />);
    const leagueSelect = screen.getByLabelText("Select league");
    if (!(leagueSelect instanceof HTMLSelectElement)) throw new Error("league picker should be a select");
    await waitFor(() => expect(leagueSelect.value).toBe(CLOVER));
    const teamSelect = screen.getByLabelText("Select team ballpark");
    if (!(teamSelect instanceof HTMLSelectElement)) throw new Error("team picker should be a select");
    const options = () => [...teamSelect.options].map((o) => o.value);

    fireEvent.change(teamSelect, { target: { value: clover[0].id } });
    await waitFor(() => expect(window.location.search).toBe(`?league=${CLOVER}&team=${clover[0].id}`));
    expect(options()).toContain(PUEBLO);
    const lighting = () => screen.getByTestId("range-lighting");
    expect(within(lighting()).getByTitle("League min / avg / max").textContent).toMatch(/\/90K$/);
    expect(within(lighting()).getByTitle("Game-wide max").textContent).toBe("90K");
    fireEvent.change(teamSelect, { target: { value: PUEBLO } });
    expect(await screen.findByRole("heading", { level: 2, name: "State Fairgrounds" })).toBeTruthy();
    await waitFor(() => expect(window.location.search).toBe(`?league=${CLOVER}&team=${PUEBLO}`));

    fireEvent.change(leagueSelect, { target: { value: CRICKET } });
    await waitFor(() => expect(cricket.map((t) => t.id)).toContain(teamSelect.value));
    expect(options()).not.toContain(PUEBLO);
    const customized = cricket.filter((t) => t.config).length - 1;
    expect(teamSelect.querySelector("optgroup")?.getAttribute("label")).toBe(`Customized parks (${customized})`);
    expect(within(lighting()).getByTitle("Game-wide max").textContent).toBe("90K");
  });

  it("reopens a moved team's corrected link on that team, not its new league's top park", async () => {
    const pueblo = cricket.find((t) => t.id === PUEBLO);
    if (!pueblo?.config) throw new Error("fixture needs Pueblo's customized park");
    liveOverrides = { [PUEBLO]: { ...pueblo, leagueId: CLOVER, config: { ...pueblo.config, lighting: 90000 } } };
    search.value = `league=${CRICKET}&team=${PUEBLO}`;
    render(<DirtDiaryView />);
    await waitFor(() => expect(window.location.search).toBe(`?league=${CLOVER}&team=${PUEBLO}`));

    // Reload the corrected link while the league list still has Pueblo in Cricket; the live reads start empty.
    cleanup();
    fetchMock.mockClear();
    search.value = window.location.search.slice(1);
    render(<DirtDiaryView />);
    const leagueSelect = screen.getByLabelText("Select league");
    if (!(leagueSelect instanceof HTMLSelectElement)) throw new Error("league picker should be a select");
    await waitFor(() => expect(within(screen.getByTestId("range-lighting")).getByTestId("park-value").textContent).toBe("90K"));
    expect(leagueSelect.value).toBe(CLOVER);
    expect(screen.getByRole("heading", { level: 2, name: "State Fairgrounds" })).toBeTruthy();
    expect(within(screen.getByTestId("range-lighting")).getByTitle("League min / avg / max").textContent).toMatch(/\/90K$/);
    await waitFor(() => expect(window.location.search).toBe(`?league=${CLOVER}&team=${PUEBLO}`));
    expect(fetchMock.mock.calls.map(([u]) => u).filter((u) => u.endsWith("/ballpark"))).toEqual([`/pop/api/teams/${PUEBLO}/ballpark`]);
  });

  it("follows the Badgers to their live league on first load, and picking Pineapple opens it without them", async () => {
    const badgers = pineapple[1];
    if (!badgers.config) throw new Error("fixture needs the Badgers' customized park");
    // Listed in Pineapple, but the game now has the Badgers in Cricket with 90K lights (Cricket's listed max is 80K).
    liveOverrides = { [BADGERS]: { ...badgers, leagueId: CRICKET, config: { ...badgers.config, lighting: 90000 } } };
    render(<DirtDiaryView />);
    const leagueSelect = screen.getByLabelText("Select league");
    if (!(leagueSelect instanceof HTMLSelectElement)) throw new Error("league picker should be a select");
    await waitFor(() => expect(leagueSelect.value).toBe(CRICKET));
    await waitFor(() => expect(window.location.search).toBe(`?league=${CRICKET}&team=${BADGERS}`));
    expect(screen.getByRole("heading", { level: 2, name: "Sett Expanse" })).toBeTruthy();
    const row = screen.getByTestId("range-lighting");
    expect(within(row).getByTestId("park-value").textContent).toBe("90K");
    expect(within(row).getByTitle("League min / avg / max").textContent).toMatch(/\/90K$/);

    // A picked league stays picked: Pineapple opens on its next park, not on the Badgers' Cricket park.
    fireEvent.change(leagueSelect, { target: { value: PINEAPPLE } });
    expect(await screen.findByRole("heading", { level: 2, name: "The Brume" })).toBeTruthy();
    await waitFor(() => expect(window.location.search).toBe(`?league=${PINEAPPLE}&team=${pineapple[0].id}`));
    expect(leagueSelect.value).toBe(PINEAPPLE);
  });

  it("keeps a picked league when its top park turns out to have left it, and opens the next one", async () => {
    const byName = (a: BallparkTeam, b: BallparkTeam) => fullTeamName(a).localeCompare(fullTeamName(b));
    const [top, next] = cricket.filter((t) => t.config).sort(byName);
    if (!top?.ballparkName || !next?.ballparkName || top.ballparkName === next.ballparkName) {
      throw new Error("fixture needs two differently named, customized Cricket parks");
    }
    // Cricket still lists its top park's team, but the game now has that team in Clover.
    liveOverrides = { [top.id]: { ...top, leagueId: CLOVER } };
    render(<DirtDiaryView />);
    await screen.findByRole("heading", { level: 2, name: "Sett Expanse" });
    const leagueSelect = screen.getByLabelText("Select league");
    if (!(leagueSelect instanceof HTMLSelectElement)) throw new Error("league picker should be a select");

    fireEvent.change(leagueSelect, { target: { value: CRICKET } });
    expect(await screen.findByRole("heading", { level: 2, name: next.ballparkName })).toBeTruthy();
    await waitFor(() => expect(window.location.search).toBe(`?league=${CRICKET}&team=${next.id}`));
    expect(leagueSelect.value).toBe(CRICKET);
    expect(fetchMock).toHaveBeenCalledWith(`/pop/api/teams/${top.id}/ballpark`, expect.anything());
  });

  it("empties and disables the team picker when every team listed in a picked league has left it", async () => {
    // Pineapple lists only Boston, but the game now has Boston in Clover.
    current = payloadWith([pineapple[0]]);
    liveOverrides = { [pineapple[0].id]: { ...pineapple[0], leagueId: CLOVER } };
    search.value = `league=${PINEAPPLE}`;
    render(<DirtDiaryView />);
    expect(await screen.findByText(/No team in this league/)).toBeTruthy();
    const teamSelect = screen.getByLabelText("Select team ballpark");
    if (!(teamSelect instanceof HTMLSelectElement)) throw new Error("team picker should be a select");
    expect(teamSelect.disabled).toBe(true);
    expect(teamSelect.options).toHaveLength(0);
    const leagueSelect = screen.getByLabelText("Select league");
    if (!(leagueSelect instanceof HTMLSelectElement)) throw new Error("league picker should be a select");
    expect(leagueSelect.value).toBe(PINEAPPLE);
    await waitFor(() => expect(window.location.search).toBe(`?league=${PINEAPPLE}`));
  });

  it("keeps the listed park when the team's live read names a league that isn't listed", async () => {
    const pueblo = cricket.find((t) => t.id === PUEBLO);
    if (!pueblo?.config) throw new Error("fixture needs Pueblo's customized park");
    liveOverrides = { [PUEBLO]: { ...pueblo, leagueId: "unlisted-league", config: { ...pueblo.config, lighting: 90000 } } };
    search.value = `team=${PUEBLO}`;
    render(<DirtDiaryView />);
    // Relics come from the live read, so this waits for it.
    await waitFor(() => expect(screen.getAllByTestId("relic-icon")).toHaveLength(4));
    const row = screen.getByTestId("range-lighting");
    expect(within(row).getByTestId("park-value").textContent).toBe(formatSetting(pueblo.config.lighting, "lighting"));
    expect(within(row).getByTitle("League min / avg / max").textContent).toMatch(/\/80K$/);
    const leagueSelect = screen.getByLabelText("Select league");
    const teamSelect = screen.getByLabelText("Select team ballpark");
    if (!(leagueSelect instanceof HTMLSelectElement) || !(teamSelect instanceof HTMLSelectElement)) {
      throw new Error("pickers should be selects");
    }
    expect(leagueSelect.value).toBe(CRICKET);
    expect(teamSelect.value).toBe(PUEBLO);

    // Picking another Cricket park keeps Pueblo listed and counted where the list has it.
    const span = within(row).getByTitle("League min / avg / max").textContent;
    const other = cricket.find((t) => t.id !== PUEBLO && t.config);
    if (!other?.ballparkName) throw new Error("fixture needs a second named, customized Cricket park");
    fireEvent.change(teamSelect, { target: { value: other.id } });
    await screen.findByRole("heading", { level: 2, name: other.ballparkName });
    expect([...teamSelect.options].map((o) => o.value)).toContain(PUEBLO);
    expect(teamSelect.querySelector("optgroup")?.getAttribute("label")).toBe(`Customized parks (${cricket.filter((t) => t.config).length})`);
    const after = screen.getByTestId("range-lighting");
    await waitFor(() => expect(within(after).getByTitle("League min / avg / max").textContent).toBe(span));
  });

  it("reuses a live read for a minute, then reads again, and keeps the last good read if that fails", async () => {
    const pueblo = cricket.find((t) => t.id === PUEBLO);
    const other = cricket.find((t) => t.id !== PUEBLO && t.config);
    if (!pueblo?.config || !other?.ballparkName) throw new Error("fixture needs Pueblo and a second customized park");
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const url = `/pop/api/teams/${PUEBLO}/ballpark`;
    const puebloReads = () => fetchMock.mock.calls.filter(([u]) => u === url).length;
    search.value = `league=${CRICKET}&team=${PUEBLO}`;
    render(<DirtDiaryView />);
    await waitFor(() => expect(screen.getAllByTestId("relic-icon")).toHaveLength(4));
    const select = screen.getByLabelText("Select team ballpark");
    const away = async () => {
      fireEvent.change(select, { target: { value: other.id } });
      await screen.findByRole("heading", { level: 2, name: other.ballparkName ?? "" });
    };
    const lighting = () => within(screen.getByTestId("range-lighting")).getByTestId("park-value").textContent;

    now.mockReturnValue(1_000_000 + 30_000);
    await away();
    fireEvent.change(select, { target: { value: PUEBLO } });
    await screen.findByRole("heading", { level: 2, name: "State Fairgrounds" });
    expect(puebloReads()).toBe(1);

    liveOverrides = { [PUEBLO]: { ...pueblo, config: { ...pueblo.config, lighting: 70000 } } };
    now.mockReturnValue(1_000_000 + 120_000);
    await away();
    fireEvent.change(select, { target: { value: PUEBLO } });
    await waitFor(() => expect(lighting()).toBe("70K"));
    expect(puebloReads()).toBe(2);

    fetchMock.mockImplementation(async (u: string) => (u === url ? { ok: false, status: 500, json: async () => ({}) } : serve(u)));
    now.mockReturnValue(1_000_000 + 240_000);
    await away();
    fireEvent.change(select, { target: { value: PUEBLO } });
    await waitFor(() => expect(puebloReads()).toBe(3));
    // Let the failed read settle before checking that it kept the last good one.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await screen.findByRole("heading", { level: 2, name: "State Fairgrounds" });
    expect(lighting()).toBe("70K");
    expect(screen.getAllByTestId("relic-icon")).toHaveLength(4);
    now.mockRestore();
  });

  it("names the live team in the picker and moves a newly customized park out of the default group", async () => {
    const plain = cricket.find((t) => !t.config);
    if (!plain) throw new Error("fixture needs an uncustomized Cricket park");
    liveOverrides = {
      [plain.id]: { ...plain, name: "Renamed Today", ballparkName: "New Yard", config: { ...PROBABLE_DEFAULT, lighting: 20000 } },
    };
    search.value = `league=${CRICKET}&team=${plain.id}`;
    render(<DirtDiaryView />);
    expect(await screen.findByRole("heading", { level: 2, name: "New Yard" })).toBeTruthy();
    const select = screen.getByLabelText("Select team ballpark");
    if (!(select instanceof HTMLSelectElement)) throw new Error("team picker should be a select");
    const option = [...select.options].find((o) => o.value === plain.id);
    expect(option?.textContent).toContain(`${plain.location} Renamed Today (New Yard)`);
    expect(option?.closest("optgroup")?.getAttribute("label")).toMatch(/^Customized parks/);
  });

  it("tries a failed live read again when the team is picked again", async () => {
    const other = cricket.find((t) => t.id !== PUEBLO && t.config);
    if (!other?.ballparkName) throw new Error("fixture needs a second named, customized Cricket park");
    const url = `/pop/api/teams/${PUEBLO}/ballpark`;
    let failed = false;
    fetchMock.mockImplementation(async (u: string) => {
      if (u !== url || failed) return serve(u);
      failed = true;
      return { ok: false, status: 500, json: async () => ({}) };
    });
    search.value = `league=${CRICKET}&team=${PUEBLO}`;
    render(<DirtDiaryView />);
    expect(await screen.findByText("Relics unavailable right now.")).toBeTruthy();

    const select = screen.getByLabelText("Select team ballpark");
    fireEvent.change(select, { target: { value: other.id } });
    await screen.findByRole("heading", { level: 2, name: other.ballparkName });
    fireEvent.change(select, { target: { value: PUEBLO } });
    await waitFor(() => expect(screen.getAllByTestId("relic-icon")).toHaveLength(4));
    expect(fetchMock.mock.calls.filter(([u]) => u === url)).toHaveLength(2);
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
    // no-cache: a live read must reach the server, never a stale browser copy.
    expect(fetchMock).toHaveBeenCalledWith(`/pop/api/teams/${other.id}/ballpark`, expect.objectContaining({ cache: "no-cache" }));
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
