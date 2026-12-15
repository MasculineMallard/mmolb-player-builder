// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PreseasonPlayerData } from "@/lib/preseason-data";
import { PreseasonView } from "../PreseasonView";

vi.mock("@/hooks/use-team-search", () => ({
  useTeamSearch: () => ({
    results: [{ mmolbTeamId: "fixture", location: "Fixture", name: "Foxes", emoji: "🦊" }],
    loading: false,
    error: null,
  }),
}));

vi.mock("@/lib/evaluator-data", async () => {
  const actual = await vi.importActual<typeof import("@/lib/evaluator-data")>("@/lib/evaluator-data");
  return {
    ...actual,
    loadPositionDefense: vi.fn().mockResolvedValue({
      C: { stat_weights: { awareness: 1 }, primary_stats: ["awareness"], secondary_stats: [] },
      "1B": { stat_weights: { reaction: 1 }, primary_stats: ["reaction"], secondary_stats: [] },
      "2B": { stat_weights: { reaction: 1 }, primary_stats: ["reaction"], secondary_stats: [] },
      "3B": { stat_weights: { reaction: 1 }, primary_stats: ["reaction"], secondary_stats: [] },
      SS: { stat_weights: { reaction: 1 }, primary_stats: ["reaction"], secondary_stats: [] },
      LF: { stat_weights: { acrobatics: 1 }, primary_stats: ["acrobatics"], secondary_stats: [] },
      CF: { stat_weights: { acrobatics: 1 }, primary_stats: ["acrobatics"], secondary_stats: [] },
      RF: { stat_weights: { acrobatics: 1 }, primary_stats: ["acrobatics"], secondary_stats: [] },
    }),
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function pitcher(id: string, index: number): PreseasonPlayerData {
  const outs = id === "tiny" ? 0 : 30;
  return {
    name: id,
    firstName: id,
    lastName: "Player",
    level: 20,
    teamName: "Fixture Foxes",
    teamEmoji: "🦊",
    position: "SP",
    durability: 5,
    stats: { velocity: 200 - index },
    lesserBoons: [],
    greaterBoons: [],
    mmolbPlayerId: id,
    pitches: [],
    isBench: false,
    preseasonBatting: null,
    preseasonPitching: {
      outs,
      IP: outs / 3,
      earnedRuns: index,
      hitsAllowed: index,
      walks: 0,
      strikeouts: 10,
      homeRunsAllowed: index,
      ERA: outs ? index : null,
      WHIP: outs ? 1 + (index / 10) : null,
      K9: outs ? 9 : null,
      HR9: outs ? index * 0.9 : null,
    },
    sampleSize: { PA: 0, outs },
    dataWarnings: [],
  };
}

function batter(id: string, index: number): PreseasonPlayerData {
  const PA = 40;
  return {
    name: id,
    firstName: id,
    lastName: "Player",
    level: 20,
    teamName: "Fixture Foxes",
    teamEmoji: "🦊",
    position: index === 0 ? "C" : "CF",
    durability: 5,
    stats: {
      awareness: 200 - index,
      reaction: 140 + index,
      acrobatics: 130 + index,
    },
    lesserBoons: [],
    greaterBoons: [],
    mmolbPlayerId: id,
    pitches: [],
    isBench: false,
    preseasonBatting: {
      PA,
      AB: PA,
      H: 10,
      singles: 10,
      doubles: 0,
      triples: 0,
      homeRuns: 0,
      walks: 2,
      hitByPitch: 0,
      sacrificeFlies: 0,
      strikeouts: 5,
      totalBases: 10,
      OBP: 0.4 - (index * 0.01),
      SLG: 0.5 - (index * 0.01),
      OPS: 0.9 - (index * 0.02),
      SO_PCT: 0.125,
    },
    preseasonPitching: null,
    sampleSize: { PA, outs: 0 },
    dataWarnings: [],
  };
}

/** A PreseasonView with its own copy of the page-wide season value, so no earlier test's season leaks in. */
async function freshPreseasonView() {
  vi.resetModules();
  return (await import("../PreseasonView")).PreseasonView;
}

describe("PreseasonView tabs", () => {
  it("says This season when neither the game nor the roster names one", async () => {
    const players = Array.from({ length: 9 }, (_, index) => batter(`b${index + 1}`, index));
    vi.stubGlobal("fetch", vi.fn().mockImplementation((input: RequestInfo | URL) => Promise.resolve(
      String(input).endsWith("/api/season")
        ? { ok: false, json: async () => ({}) }
        : { ok: true, json: async () => players, headers: { get: () => null } },
    )));

    const FreshView = await freshPreseasonView();
    render(<FreshView />);
    fireEvent.click(screen.getByRole("button", { name: /Fixture Foxes/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Current Season" }));
    expect(await screen.findByText(/This season Regular Season uses higher minimums of/)).toBeTruthy();
    expect(screen.queryByText(/Season 1\d|S1\d/)).toBeNull();
  });

  it("switches to the regular window, keeps the active tab, and explains the higher thresholds", async () => {
    const offseasonPlayers = Array.from({ length: 9 }, (_, index) => batter(`b${index + 1}`, index));
    const regularPlayers = offseasonPlayers.map((entry) => ({
      ...entry,
      preseasonBatting: entry.preseasonBatting ? { ...entry.preseasonBatting, PA: 100, AB: 100 } : null,
      sampleSize: { ...entry.sampleSize, PA: 100 },
    }));
    // The game says 18 but the roster's records say 16: the roster's season wins for its own data.
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL) => Promise.resolve(
      String(input).endsWith("/api/season") ? { ok: true, json: async () => ({ season: 18 }) } : {
        ok: true,
        json: async () => String(input).includes("window=regular") ? regularPlayers : offseasonPlayers,
        headers: { get: (name: string) => name === "X-MMOLB-Season-Number" ? "16" : "Offseason" },
      },
    ));
    vi.stubGlobal("fetch", fetchMock);

    render(<PreseasonView />);
    fireEvent.click(screen.getByRole("button", { name: /Fixture Foxes/ }));
    await waitFor(() => expect(screen.getByTestId("pitching-staff-card")).toBeTruthy());
    const plotterRequests = () => fetchMock.mock.calls
      .map((call) => String(call[0]))
      .filter((url) => url.includes("/preseason?"));
    expect(plotterRequests()[0]).toContain("window=offseason");

    fireEvent.click(screen.getByRole("tab", { name: /Batting Order/ }));
    fireEvent.click(screen.getByRole("button", { name: "Current Season · S16" }));

    await waitFor(() => expect(plotterRequests()).toHaveLength(2));
    await waitFor(() => expect(screen.getByRole("tab", { name: /Batting Order/ }).getAttribute("aria-selected")).toBe("true"));
    expect(plotterRequests()[1]).toContain("window=regular");
    expect(screen.getByText(/Season 16 Regular Season uses higher minimums of/).textContent).toContain("25 IP");
    expect(screen.getByText(/Season 16 Regular Season uses higher minimums of/).textContent).toContain("100 PA");
  });

  it("labels the Current Season with the live season when the roster response doesn't name one", async () => {
    const players = Array.from({ length: 9 }, (_, index) => batter(`b${index + 1}`, index));
    vi.stubGlobal("fetch", vi.fn().mockImplementation((input: RequestInfo | URL) => Promise.resolve(
      String(input).endsWith("/api/season")
        ? { ok: true, json: async () => ({ season: 18 }) }
        : { ok: true, json: async () => players, headers: { get: () => null } },
    )));

    const FreshView = await freshPreseasonView();
    render(<FreshView />);
    fireEvent.click(screen.getByRole("button", { name: /Fixture Foxes/ }));
    expect(await screen.findByRole("button", { name: "Current Season · S18" })).toBeTruthy();
    expect(screen.queryByText(/S17|Season 17/)).toBeNull();
  });

  it("supports arrow navigation and preserves a forced starter across tabs", async () => {
    const players = [
      ...Array.from({ length: 9 }, (_, index) => pitcher(`p${index + 1}`, index)),
      pitcher("tiny", 10),
    ];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => players,
      headers: { get: () => "Offseason" },
    }));

    render(<PreseasonView />);
    fireEvent.click(screen.getByRole("button", { name: /Fixture Foxes/ }));
    await waitFor(() => expect(screen.getByTestId("pitching-staff-card")).toBeTruthy());
    expect(screen.getByText(/^Small Offseason sample:/)).toBeTruthy();

    const tiny = screen.getByTestId("pitcher-tile-tiny");
    fireEvent.click(within(tiny).getByRole("button", { name: "Force as SP" }));

    const pitchingTab = screen.getByRole("tab", { name: /Pitching Staff/ });
    const battingTab = screen.getByRole("tab", { name: /Batting Order/ });
    pitchingTab.focus();
    fireEvent.keyDown(pitchingTab, { key: "ArrowRight" });
    expect(battingTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(battingTab);
    expect(screen.queryByText(/^Small Offseason sample:/)).toBeNull();

    fireEvent.click(pitchingTab);
    expect(screen.getByText(/^Small Offseason sample:/)).toBeTruthy();
    expect(within(screen.getByTestId("pitcher-tile-tiny")).getByRole("button", { pressed: true })).toBeTruthy();
  });

  it("locks a starter to a field position and exposes a reset control", async () => {
    const players = Array.from({ length: 9 }, (_, index) => batter(`b${index + 1}`, index));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => players,
      headers: { get: () => "Offseason" },
    }));

    render(<PreseasonView />);
    fireEvent.click(screen.getByRole("button", { name: /Fixture Foxes/ }));
    await waitFor(() => expect(screen.getByTestId("pitching-staff-card")).toBeTruthy());
    fireEvent.click(screen.getByRole("tab", { name: /Position Fit/ }));

    fireEvent.change(screen.getAllByLabelText(/^Player assignment for CF;/)[0], { target: { value: "b1" } });
    await waitFor(() => {
      const centerField = screen.getAllByTestId("fielder-node")
        .find((node) => node.getAttribute("data-position") === "CF");
      expect(centerField?.getAttribute("data-locked")).toBe("true");
      expect((within(centerField!).getByLabelText(/^Player assignment for CF;/) as HTMLSelectElement).value).toBe("b1");
    });

    const rightField = screen.getAllByTestId("fielder-node")
      .find((node) => node.getAttribute("data-position") === "RF");
    fireEvent.change(within(rightField!).getByLabelText(/^Player assignment for RF;/), { target: { value: "b1" } });
    await waitFor(() => {
      const fielders = screen.getAllByTestId("fielder-node");
      expect(fielders.find((node) => node.getAttribute("data-position") === "CF")?.getAttribute("data-locked")).toBe("false");
      expect(fielders.find((node) => node.getAttribute("data-position") === "RF")?.getAttribute("data-locked")).toBe("true");
    });

    const lockedRightField = screen.getAllByTestId("fielder-node")
      .find((node) => node.getAttribute("data-position") === "RF");
    fireEvent.change(within(lockedRightField!).getByLabelText(/^Player assignment for RF;/), { target: { value: "" } });
    await waitFor(() => expect(screen.queryByRole("button", { name: /Reset 1 lock/ })).toBeNull());

    fireEvent.change(screen.getAllByLabelText(/^Player assignment for CF;/)[0], { target: { value: "b1" } });
    const reset = await screen.findByRole("button", { name: "Reset 1 lock" });
    fireEvent.click(reset);
    await waitFor(() => {
      expect(screen.getAllByTestId("fielder-node").every((node) => node.getAttribute("data-locked") === "false")).toBe(true);
      expect(screen.queryByRole("button", { name: /Reset 1 lock/ })).toBeNull();
    });
  });

  it("keeps the planner open on attributes when every sampled player was recomposed", async () => {
    const recomposed = (id: string, index: number): PreseasonPlayerData => ({
      ...pitcher(id, index),
      preseasonPitching: null,
      sampleSize: { PA: 0, outs: 0 },
      recomped: true,
    });
    const players = [recomposed("r1", 0), { ...pitcher("tiny", 1) }];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => players,
      headers: { get: () => "Offseason" },
    }));

    render(<PreseasonView />);
    fireEvent.click(screen.getByRole("button", { name: /Fixture Foxes/ }));
    await waitFor(() => expect(screen.getByTestId("pitching-staff-card")).toBeTruthy());
    expect(screen.queryByText("No current Offseason sample")).toBeNull();
    expect(screen.getByTestId("recomposed-notice").textContent).toContain("r1");
    expect(within(screen.getByTestId("pitcher-tile-r1")).getByText(/Recomposed · old stats hidden/)).toBeTruthy();
  });
});
