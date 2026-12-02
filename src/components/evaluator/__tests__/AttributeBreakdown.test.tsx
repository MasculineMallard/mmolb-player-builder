// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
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
    expect(row("velocity")).toEqual({ tier: "T1", dimmed: false });
  });
});
