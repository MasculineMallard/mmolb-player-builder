// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  const season = { home: 1, away: 1, lastDay: 61, omitted: 0, games: [home, road] };
  return { id, currentSeason: year, seasons: { [year - 1]: season, [year]: season } };
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("checks fresh data per team, preserves a comparison across parks and defaults to both seasons after reload", async () => {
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
  expect(screen.getByText("S18 + S19")).toBeTruthy();
  expect(screen.getByText("2 home · 2 away")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Standard" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Expanded" }));
  expect(within(await table()).getByText("SB%")).toBeTruthy();
  fireEvent.click(screen.getByText("S18 + S19"));
  fireEvent.click(screen.getByLabelText(/Season 18/));
  expect(await screen.findByText("1 home · 1 away")).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(1);

  view.rerender(panel("second"));
  expect(within(await table()).getByText("Chase%")).toBeTruthy();
  expect(screen.getByText("S19")).toBeTruthy();
  expect(fetcher).toHaveBeenLastCalledWith("/pop/api/teams/second/splits", expect.objectContaining({ cache: "no-store" }));
  view.unmount();
  render(panel("second"));
  expect(within(await table()).getByText("OBP")).toBeTruthy();
  expect(screen.getByText("S19 + S20")).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it("does not render a stale result after switching to a team without data", async () => {
  vi.stubGlobal("Worker", TestWorker);
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json(team("first", 18)))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", fetcher);
  const view = render(<TeamRanges teamId="first" />);
  await screen.findByText("R/G");
  view.rerender(<TeamRanges teamId="unavailable" />);
  expect(screen.queryByText("R/G")).toBeNull();
  await waitFor(() => expect(screen.getByText(/Team splits unavailable/)).toBeTruthy());
});
