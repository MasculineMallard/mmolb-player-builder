// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NavLinks } from "../NavLinks";
import { SeasonLabel } from "../SeasonLabel";

vi.mock("next/navigation", () => ({
  usePathname: () => "/preseason",
}));

afterEach(cleanup);

const EXPECTED_ORDER = [
  "Perfunctory Preseason Plotter",
  "Mulch-o-Meter",
  "Perfect Pitcher Planner",
  "Better Batter Builder",
  "Super Slugger Sartoria",
  "Heroic Hurler Haberdashery",
  "Debonair DIRT Diary",
];

describe("NavLinks", () => {
  it("keeps Plotter and Mulch first in both navigation surfaces", () => {
    render(<NavLinks />);

    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(EXPECTED_ORDER);

    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const allLabels = screen.getAllByRole("link").map((link) => link.textContent);
    expect(allLabels.slice(0, EXPECTED_ORDER.length)).toEqual(EXPECTED_ORDER);
    expect(allLabels.slice(EXPECTED_ORDER.length)).toEqual(EXPECTED_ORDER);
  });

  it("links the Debonair DIRT Diary to /dirt", () => {
    render(<NavLinks />);
    expect(screen.getByRole("link", { name: "Debonair DIRT Diary" }).getAttribute("href")).toBe("/dirt");
  });

  it("shows the live season in the phone menu and the header label", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ season: 18 }) }));
    vi.stubGlobal("fetch", fetchMock);
    render(<><NavLinks /><SeasonLabel /></>);
    expect(await screen.findByText("Season 18")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    expect(screen.getAllByText("Season 18")).toHaveLength(2);
    // One request serves every label on the page.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/pop/api/season");
    vi.unstubAllGlobals();
  });
});
