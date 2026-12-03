// @vitest-environment jsdom

import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StatBarPanel } from "../StatBarPanel";
import { withIntuitionSupport } from "@/lib/intuition-support";
import type { SlotRecommendation } from "@/lib/item-advisor";
import type { Archetype } from "@/lib/types";

afterEach(() => { cleanup(); });

const recommendation: SlotRecommendation = {
  slot: "head",
  label: "Helmet",
  emoji: "helmet",
  priority: 1,
  offensivePicks: [{ stat: "velocity", score: 10, reason: "test", category: "archetype" }],
  defensivePicks: [],
  allOffensive: ["velocity"],
  allDefensive: [],
};

const archetype: Archetype = {
  name: "Test Pitcher",
  description: "Test",
  priority_stats: ["velocity", "control", "stuff"],
  secondary_stats: ["accuracy", "presence", "stamina"],
  stat_weights: {},
};

describe("StatBarPanel responsive layout", () => {
  it("keeps the projection bounded and presents stats as one vertical sequence", () => {
    render(
      <StatBarPanel
        recommendations={[recommendation]}
        effectBaseStats={{}}
        playerStats={{}}
        boonMultipliers={{}}
        flatMax={13}
        pctMax={6}
        archetype={archetype}
        playerType="pitcher"
      />,
    );

    const rows = screen.getByTestId("projected-build-primary-rows");
    expect(screen.getByTestId("projected-build-panel").className).toContain("max-w-[680px]");
    expect(rows.className).toContain("space-y-0.5");
    expect(rows.className).not.toContain("grid-cols");
    expect(screen.getByTestId("projected-column-headings").textContent).toBe("NowGoalFlatPct");
    expect(screen.getByTestId("projected-column-headings").className).toContain("grid-cols-4");
    expect(screen.getByTestId("projected-column-headings").className).toContain("text-left");
    expect(screen.getAllByTestId("projected-values").every((values) => values.className.includes("grid-cols-4"))).toBe(true);
    expect(screen.getAllByTestId("projected-values").every((values) => values.className.includes("text-left"))).toBe(true);
  });
});

describe("StatBarPanel with Intuition support (4+ pitch types)", () => {
  const goalFor = (stat: string) =>
    screen.getByTitle(stat).closest("div")!.querySelector('[data-testid="projected-values"]')!.children[1].textContent;

  it("shows an Intuition bar with the supporting goal 115, and other goals unchanged", () => {
    render(
      <StatBarPanel
        recommendations={[recommendation]}
        effectBaseStats={{}}
        playerStats={{ intuition: 40 }}
        boonMultipliers={{}}
        flatMax={13}
        pctMax={6}
        archetype={withIntuitionSupport(archetype, "pitcher", 4)}
        playerType="pitcher"
      />,
    );
    expect(goalFor("intuition")).toBe("115");
    expect(goalFor("stamina")).toBe("115");
    expect(goalFor("velocity")).toBe("191");
  });

  it("has no Intuition bar at 3 pitch types", () => {
    render(
      <StatBarPanel
        recommendations={[recommendation]}
        effectBaseStats={{}}
        playerStats={{ intuition: 40 }}
        boonMultipliers={{}}
        flatMax={13}
        pctMax={6}
        archetype={withIntuitionSupport(archetype, "pitcher", 3)}
        playerType="pitcher"
      />,
    );
    expect(screen.queryByTitle("intuition")).toBeNull();
  });
});
