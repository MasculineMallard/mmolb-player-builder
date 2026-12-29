// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { testSplits, type Split, type TeamSample } from "@/lib/team-splits";
import { TeamRanges } from "../TeamRanges";

class TestWorker {
  onmessage?: (event: { data: Split | null }) => void;
  postMessage({ team, years, expanded }: { team: TeamSample; years: number[]; expanded: boolean }) {
    queueMicrotask(() => this.onmessage?.({ data: testSplits(team, years, expanded) }));
  }
  terminate() { this.onmessage = undefined; }
}

function team(id: string, year: number): TeamSample {
  const home = Array(30).fill(2);
  const road = Array(30).fill(4);
  home[1] = 8;
  const season = { home: 1, away: 1, lastDay: 61, omitted: 0, games: [home, road], record: { home: { w: 1, l: 0 }, away: { w: 0, l: 1 } } };
  return { id, currentSeason: year, seasons: { [year - 1]: season, [year]: season } };
}

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("times out a stalled load without AbortSignal.any and cancels the old timer on team change", () => {
  vi.useFakeTimers();
  vi.stubGlobal("AbortSignal", { timeout: AbortSignal.timeout });
  const signals: AbortSignal[] = [];
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    signals.push(init.signal!);
    return new Promise(() => {});
  });
  const view = render(<TeamRanges teamId="first" />);
  act(() => { vi.advanceTimersByTime(10000); });
  view.rerender(<TeamRanges teamId="second" />);
  expect(signals[0].aborted).toBe(true);
  act(() => { vi.advanceTimersByTime(20000); });
  expect(screen.getByText(/Loading team splits/)).toBeTruthy();
  act(() => { vi.advanceTimersByTime(10000); });
  expect(signals[1].aborted).toBe(true);
  expect(screen.getByText(/Team splits unavailable/)).toBeTruthy();
});

it("collapses zero-width bands and only centers a true zero difference", async () => {
  const data = team("first", 20);
  const game = (runs: number) => [40, runs, 8, 0, 3, 7, 40, 3, 8, 0, 3, 7, ...Array(18).fill(0)];
  // Only 2 of 50 choices for the S20 home game produce a nonzero run gap.
  Object.assign(data.seasons[19], { home: 6, away: 0, games: Array(6).fill(game(3)) });
  data.seasons[20] = { ...data.seasons[20], home: 1, away: 49, games: [game(4), game(2), ...Array(48).fill(game(3))] };
  vi.stubGlobal("Worker", TestWorker);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(data)));
  const view = render(<TeamRanges teamId="first" />);
  await screen.findByText("R/G");
  const track = (i: number) => view.container.querySelector<HTMLElement>(`tr[data-stat="${i}"] [style]`)!.style;
  expect(track(0).getPropertyValue("--inset")).toBe("50%");
  expect(parseFloat(track(0).getPropertyValue("--x"))).toBeGreaterThan(50);
  expect(track(2).getPropertyValue("--inset")).toBe("50%");
  expect(track(2).getPropertyValue("--x")).toBe("50%");
});

it("checks fresh data per team, preserves a comparison across parks and defaults to Season 19 on after reload", async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json(team("first", 19)))
    .mockResolvedValueOnce(Response.json(team("second", 19)))
    .mockResolvedValueOnce(Response.json(team("second", 20)));
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal("Worker", TestWorker);
  const panel = (id: string) => <TooltipProvider><TeamRanges teamId={id} /></TooltipProvider>;
  const view = render(panel("first"));
  const table = () => screen.findByRole("table", { name: "Batting home and away" });
  expect(within(await table()).getByText("R/G")).toBeTruthy();
  expect(screen.getByText("S19")).toBeTruthy();
  expect(screen.getByText("1 home · 1 away")).toBeTruthy();
  expect(screen.queryByText("Historical data.")).toBeNull();
  expect(screen.getByRole("button", { name: "Standard" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Expanded" }));
  expect(within(await table()).getByText("SB%")).toBeTruthy();
  fireEvent.click(screen.getByText("S19"));
  fireEvent.click(screen.getByLabelText(/Season 18 historical/));
  expect(await screen.findByText("2 home · 2 away")).toBeTruthy();
  expect(screen.getByText("S18 + S19")).toBeTruthy();
  expect(screen.getByText("Historical data.")).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(1);

  view.rerender(panel("second"));
  expect(within(await table()).getByText("Chase%")).toBeTruthy();
  expect(screen.getByText("S18 + S19")).toBeTruthy();
  fireEvent.click(screen.getByLabelText(/Season 19/));
  expect(await screen.findByText("1 home · 1 away")).toBeTruthy();
  expect(screen.getByText("Historical data.")).toBeTruthy();
  expect(fetcher).toHaveBeenLastCalledWith("/pop/api/teams/second/splits", expect.objectContaining({ cache: "no-store" }));
  view.unmount();
  render(panel("second"));
  expect(within(await table()).getByText("OBP")).toBeTruthy();
  expect(screen.getByText("S19 + S20")).toBeTruthy();
  expect(screen.queryByText("Historical data.")).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it("marks only seasons before the rebalance as historical and follows the default into a new season", async () => {
  const at = (id: string, year: number) => {
    const data = team(id, year);
    const last = data.seasons[year - 1];
    data.seasons[year - 1] = { ...last, home: 2, games: [last.games[0], ...last.games] };
    return data;
  };
  vi.stubGlobal("Worker", TestWorker);
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json(at("first", 19)))
    .mockResolvedValueOnce(Response.json(at("second", 20)))
    .mockResolvedValueOnce(Response.json(at("third", 19)))
    .mockResolvedValueOnce(Response.json(at("fourth", 20))));
  const view = render(<TeamRanges teamId="first" />);
  const picker = (label: string) => screen.findByLabelText(label, { selector: "summary" });
  const box = (year: number) => screen.getByLabelText<HTMLInputElement>(new RegExp("Season " + year), { selector: "input" });
  const note = () => screen.queryByText("Historical data.");
  fireEvent.click(await picker("Season 19"));
  expect(box(19).disabled).toBe(true);
  expect(screen.getByText("1 home · 1 away")).toBeTruthy();

  // Peek at Season 18, then put it back: the note goes, and the next season is picked up.
  fireEvent.click(box(18));
  expect(await picker("Seasons 18 and 19")).toBeTruthy();
  expect(screen.getByText("3 home · 2 away")).toBeTruthy();
  expect(document.getElementById(box(18).getAttribute("aria-describedby") ?? "")?.textContent).toContain("Historical data.");
  fireEvent.click(box(18));
  expect(note()).toBeNull();
  view.rerender(<TeamRanges teamId="second" />);
  expect(await picker("Seasons 19 and 20")).toBeTruthy();
  expect(screen.queryByText(/historical/)).toBeNull();
  fireEvent.click(box(20));
  expect(await picker("Season 19")).toBeTruthy();
  expect(note()).toBeNull();
  fireEvent.click(box(20));

  // Season 18 on its own shows its own numbers; once the server drops it, the default takes over.
  view.rerender(<TeamRanges teamId="third" />);
  await picker("Season 19");
  fireEvent.click(box(18));
  fireEvent.click(box(19));
  expect(await picker("Season 18")).toBeTruthy();
  expect(screen.getByText("2 home · 1 away")).toBeTruthy();
  expect(note()).toBeTruthy();
  view.rerender(<TeamRanges teamId="fourth" />);
  expect(await picker("Seasons 19 and 20")).toBeTruthy();
  expect(note()).toBeNull();
});

it("shows the home and away record for the selected seasons, with win percentages", async () => {
  // The Badgers' MMOLDB finals on 2026-12-15 (48-55 home, 43-61 away over two seasons), numbered
  // S19 and S20 so both are in the default.
  const data = team("badgers", 20);
  data.seasons[19] = { ...data.seasons[19], record: { home: { w: 26, l: 34 }, away: { w: 23, l: 37 } } };
  data.seasons[20] = { ...data.seasons[20], record: { home: { w: 22, l: 21 }, away: { w: 20, l: 24 } } };
  vi.stubGlobal("Worker", TestWorker);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(data)));
  render(<TeamRanges teamId="badgers" />);
  const line = (await screen.findByText("Record")).closest("p");
  if (!line) throw new Error("the record should be its own line");
  const shows = (...texts: string[]) => texts.forEach(t => expect(within(line).getByText(t)).toBeTruthy());
  shows("48–55", ".466", "43–61", ".413", "48 wins, 55 losses", "43 wins, 61 losses", "S19 + S20 · completed games in MMOLDB");

  fireEvent.click(screen.getByText("S19 + S20"));
  fireEvent.click(screen.getByLabelText(/Season 19/));
  await waitFor(() => expect(within(line).getByText("22–21")).toBeTruthy());
  shows(".512", "20–24", ".455", "S20 · completed games in MMOLDB");
});

it("keeps the table space during tab and season changes without exposing outdated results", async () => {
  const pending: Array<() => void> = [];
  class PausedWorker extends TestWorker {
    postMessage(input: Parameters<TestWorker["postMessage"]>[0]) {
      pending.push(() => super.postMessage(input));
    }
  }
  vi.stubGlobal("Worker", PausedWorker);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(team("first", 19))));
  render(<TeamRanges teamId="first" />);
  await waitFor(() => expect(pending).toHaveLength(1));
  const finish = () => act(async () => { pending.shift()!(); });
  await finish();
  const table = screen.getByRole("table", { name: "Batting home and away" });
  const expectPending = () => {
    expect(table.isConnected).toBe(true);
    expect(table.closest('[aria-hidden="true"]')).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Comparing");
  };
  fireEvent.click(screen.getByRole("button", { name: "Expanded" }));
  expectPending();
  await finish();
  expect(within(table).getByText("SB%")).toBeTruthy();
  fireEvent.click(screen.getByText("S19"));
  fireEvent.click(screen.getByLabelText(/Season 18/));
  expectPending();
  await finish();
  expect(screen.getByText("2 home · 2 away")).toBeTruthy();
  expect(screen.getByRole("table", { name: "Batting home and away" })).toBe(table);
});

it("keeps the comparison layout when the selected season has no usable games", async () => {
  const data = team("first", 19);
  data.seasons[19] = { home: 0, away: 0, lastDay: 0, omitted: 0, games: [], record: { home: { w: 0, l: 0 }, away: { w: 0, l: 0 } } };
  vi.stubGlobal("Worker", TestWorker);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(data)));
  render(<TeamRanges teamId="first" />);
  // A season that just started: nothing in the default, so add last season, then drop it again.
  await screen.findByText(/No complete home and away sample/);
  fireEvent.click(screen.getByText("S19"));
  fireEvent.click(screen.getByLabelText(/Season 18/));
  const table = await screen.findByRole("table", { name: "Pitching home and away" });
  fireEvent.click(screen.getByLabelText(/Season 18/));
  await screen.findByText(/No complete home and away sample/);
  expect(table.isConnected).toBe(true);
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByText("1 home · 1 away")).toBeNull();
  // A season with no finals reads 0–0 with no win percentage.
  expect(screen.getAllByText("0–0")).toHaveLength(2);
  expect(screen.queryByText(/NaN/)).toBeNull();
  fireEvent.click(screen.getByLabelText(/Season 18/));
  expect(await screen.findByRole("table", { name: "Pitching home and away" })).toBe(table);
});

it("does not render a stale result after switching to a team without data", async () => {
  vi.stubGlobal("Worker", TestWorker);
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json(team("first", 19)))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", fetcher);
  const view = render(<TeamRanges teamId="first" />);
  await screen.findByText("R/G");
  view.rerender(<TeamRanges teamId="unavailable" />);
  expect(screen.queryByText("R/G")).toBeNull();
  await waitFor(() => expect(screen.getByText(/Team splits unavailable/)).toBeTruthy());
});
