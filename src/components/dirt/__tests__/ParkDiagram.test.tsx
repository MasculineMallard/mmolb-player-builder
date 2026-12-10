// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PROBABLE_DEFAULT, type ParkConfig } from "@/lib/ballpark";
import { ParkDiagram } from "../ParkDiagram";

afterEach(cleanup);

const PUEBLO: ParkConfig = {
  surface: "Tall Grass",
  leftField: 340,
  centerField: 400,
  rightField: 200,
  wallHeight: 10,
  basepathLength: 100,
  foulTerritoryLine: 60,
  lighting: 50000,
};

describe("ParkDiagram", () => {
  it("renders Pueblo with its distance chips, surface and a labelled drawing", () => {
    const { container } = render(<ParkDiagram config={PUEBLO} isDefault={false} />);
    const svg = screen.getByRole("img", { name: /^Ballpark diagram: Tall Grass, LF 340 ft, CF 400 ft, RF 200 ft/ });
    expect(svg.getAttribute("viewBox")).toMatch(/^-382 -\d+ 764 \d+$/);
    expect(container.querySelector("[data-chip='RF']")?.textContent).toBe("RF200");
    expect(screen.getByText("Tall Grass")).toBeTruthy();
    expect(container.querySelector("[data-testid='fence-line']")?.getAttribute("d")?.match(/M/g)).toHaveLength(1);
    expect(container.querySelectorAll("[data-testid='outfield-circle']")).toHaveLength(3);
  });

  it("labels the default park and dashes its gold lines", () => {
    const { container } = render(<ParkDiagram config={PROBABLE_DEFAULT} isDefault />);
    expect(screen.getByText("Probable default park")).toBeTruthy();
    expect(container.querySelector("[data-testid='fence-line']")?.getAttribute("d")?.match(/M/g)?.length).toBeGreaterThan(10);
  });

  it("draws a curved wall by default and a straight one when asked", () => {
    const { container, rerender } = render(<ParkDiagram config={PUEBLO} isDefault={false} />);
    expect(screen.getByTestId("park-stage").getAttribute("data-fence")).toBe("curved");
    const curved = container.querySelector("[data-testid='fence-line']")!.getAttribute("d");
    rerender(<ParkDiagram config={PUEBLO} isDefault={false} fenceStyle="straight" />);
    expect(screen.getByTestId("park-stage").getAttribute("data-fence")).toBe("straight");
    const straight = container.querySelector("[data-testid='fence-line']")!.getAttribute("d");
    expect(straight).not.toBe(curved);
    expect(straight).toContain("L0 -400");
  });

  it("gives each drawing its own pattern and clip ids", () => {
    const { container } = render(
      <>
        <ParkDiagram config={PUEBLO} isDefault={false} />
        <ParkDiagram config={PUEBLO} isDefault={false} />
      </>,
    );
    const ids = [...container.querySelectorAll("pattern, clipPath")].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
