// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSeasonNumber } from "../use-season-number";

function Label({ id }: { id: string }) {
  const season = useSeasonNumber();
  return <span data-testid={id}>{season === null ? "none" : `Season ${season}`}</span>;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// One test on purpose: the season value is shared for the page, so each step builds on the last.
describe("useSeasonNumber", () => {
  it("hides the season while the game is down, then fills every label once any of them loads it", async () => {
    const answers: Array<{ ok: boolean; body: unknown }> = [
      { ok: false, body: {} },
      { ok: true, body: { season: "18" } }, // not a number: still unknown
      { ok: true, body: { season: 18 } },
    ];
    const fetchMock = vi.fn(async () => {
      const next = answers.shift() ?? { ok: false, body: {} };
      return { ok: next.ok, json: async () => next.body };
    });
    vi.stubGlobal("fetch", fetchMock);

    // Header and menu mount together and share the first request, which fails.
    const { unmount } = render(<><Label id="header" /><Label id="menu" /></>);
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("header").textContent).toBe("none");
    expect(screen.getByTestId("menu").textContent).toBe("none");

    // A label that mounts later asks again; a bad answer is ignored.
    const later = render(<Label id="plotter" />);
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("plotter").textContent).toBe("none");
    later.unmount();

    // The next mount's request succeeds, and the header and menu that were already showing update too.
    render(<Label id="plotter-again" />);
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId("header").textContent).toBe("Season 18");
    expect(screen.getByTestId("menu").textContent).toBe("Season 18");
    expect(screen.getByTestId("plotter-again").textContent).toBe("Season 18");

    // Once known, new labels show it at once without another request.
    unmount();
    render(<Label id="fresh" />);
    expect(screen.getByTestId("fresh").textContent).toBe("Season 18");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
