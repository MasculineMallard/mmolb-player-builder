// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { AttributeBreakdown } from "../attribute-breakdown";

afterEach(cleanup);

const STATS: Record<string, number> = {
  velocity: 200, control: 180, rotation: 160, stuff: 150, presence: 140,
  accuracy: 120, deception: 100, persuasion: 90, guts: 80, stamina: 110,
  intuition: 300, defiance: 70,
};

// Row markup: <div row className> <div> <div> <span tier/> <span name/> </div> ... </div> ... </div>
function row(stat: string) {
  const name = screen.getByText(stat);
  const tier = name.previousElementSibling?.textContent;
  const rowEl = name.parentElement?.parentElement?.parentElement;
  if (!rowEl) throw new Error(`no row for ${stat}`);
  return { tier, dimmed: rowEl.classList.contains("opacity-40") };
}

describe("AttributeBreakdown conditional Intuition tier", () => {
  it("labels Intuition T2 and does not dim it at 4 pitch types", () => {
    render(<AttributeBreakdown stats={STATS} role="pitcher" pitchCount={4} />);
    expect(row("intuition")).toEqual({ tier: "T2", dimmed: false });
    expect(row("defiance")).toEqual({ tier: "T3", dimmed: true });
  });

  it("labels Intuition T3 and dims it at 3 pitch types", () => {
    render(<AttributeBreakdown stats={STATS} role="pitcher" pitchCount={3} />);
    expect(row("intuition")).toEqual({ tier: "T3", dimmed: true });
  });

  it("defaults to 0 pitch types when no pitchCount is passed", () => {
    render(<AttributeBreakdown stats={STATS} role="pitcher" />);
    expect(row("intuition")).toEqual({ tier: "T3", dimmed: true });
    expect(row("velocity")).toEqual({ tier: "T2", dimmed: false });
  });
});

describe("AttributeBreakdown S17 run-value tiers", () => {
  it("shows Velocity at T2 and Guts and Persuasion at T3 (dimmed)", () => {
    render(<AttributeBreakdown stats={STATS} role="pitcher" pitchCount={4} />);
    expect(row("velocity")).toEqual({ tier: "T2", dimmed: false });
    expect(row("control")).toEqual({ tier: "T1", dimmed: false });
    expect(row("guts")).toEqual({ tier: "T3", dimmed: true });
    expect(row("persuasion")).toEqual({ tier: "T3", dimmed: true });
  });

  it("shows Cunning at T1 for batters", () => {
    render(<AttributeBreakdown stats={{ cunning: 150, wisdom: 100 }} role="batter" />);
    expect(row("cunning")).toEqual({ tier: "T1", dimmed: false });
    expect(row("wisdom")).toEqual({ tier: "T3", dimmed: true });
  });
});

describe("AttributeBreakdown conditional-tier star", () => {
  const RULE = "Tier depends on pitch types: T2 with 4+ pitch types, T3 below";

  it("stars Intuition only, as a button described by its pitch-type rule", () => {
    render(<AttributeBreakdown stats={STATS} role="pitcher" pitchCount={3} />);
    const stars = screen.getAllByText("★");
    expect(stars).toHaveLength(1);
    expect(stars[0].previousElementSibling?.textContent).toBe("intuition");
    expect(screen.getByRole("button", { name: "intuition tier rule", description: RULE })).toBe(stars[0]);
  });

  it("shows the rule outside the dimmed row on press and hides it on a second press", () => {
    render(<AttributeBreakdown stats={STATS} role="pitcher" pitchCount={3} />);
    const star = screen.getByRole("button", { name: "intuition tier rule" });
    const rule = screen.getByText(RULE);
    expect(rule.hidden).toBe(true);
    expect(star.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(star);
    expect(rule.hidden).toBe(false);
    expect(star.getAttribute("aria-expanded")).toBe("true");
    expect(rule.closest(".opacity-40")).toBeNull();
    fireEvent.click(star);
    expect(rule.hidden).toBe(true);
  });

  it("shows no star for batters", () => {
    render(<AttributeBreakdown stats={{ cunning: 150 }} role="batter" />);
    expect(screen.queryByText("★")).toBeNull();
  });
});
