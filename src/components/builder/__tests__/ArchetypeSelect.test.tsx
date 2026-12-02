// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, waitFor, act } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ArchetypeSelect } from "../ArchetypeSelect";
import { usePlayerStore } from "@/store/player-store";
import type { PlayerData } from "@/lib/types";

const archetypesData = JSON.parse(
  readFileSync(join(process.cwd(), "public/data/archetypes/pitcher_archetypes.json"), "utf-8"),
);

const marilyn: PlayerData = {
  name: "Marilyn Curtis",
  firstName: "Marilyn",
  lastName: "Curtis",
  level: 23,
  teamName: null,
  teamEmoji: null,
  position: "SP",
  durability: 5,
  stats: { velocity: 85, control: 104 },
  lesserBoons: [],
  greaterBoons: [],
  mmolbPlayerId: "p1",
  pitches: [],
};

function seed(archetypeId: string | null, playerArchetypes: Record<string, string>) {
  act(() => { usePlayerStore.setState({ player: marilyn, archetypeId, playerArchetypes }); });
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => archetypesData })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("ArchetypeSelect restore on load", () => {
  it("restores the pick saved for this player", async () => {
    seed(null, { p1: "power_pitcher" });
    const onChange = vi.fn();
    render(<ArchetypeSelect playerType="pitcher" onArchetypeChange={onChange} />);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(archetypesData.power_pitcher));
    expect(usePlayerStore.getState().archetypeId).toBe("power_pitcher");
  });

  it("tells the page there is no archetype when nothing is saved (e.g. cleared after a recompose)", async () => {
    seed(null, {});
    const onChange = vi.fn();
    render(<ArchetypeSelect playerType="pitcher" onArchetypeChange={onChange} />);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(null));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("prefers the player's saved pick over a different last-used archetype (e.g. reloading a link page)", async () => {
    seed("power_pitcher", { p1: "control_artist" });
    const onChange = vi.fn();
    render(<ArchetypeSelect playerType="pitcher" onArchetypeChange={onChange} />);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(archetypesData.control_artist));
    expect(onChange).not.toHaveBeenCalledWith(archetypesData.power_pitcher);
    expect(usePlayerStore.getState().archetypeId).toBe("control_artist");
  });

  it("treats a saved pick that is not an archetype (stale link key) as no pick and falls back", async () => {
    seed("power_pitcher", { p1: "old_renamed_key" });
    const onChange = vi.fn();
    render(<ArchetypeSelect playerType="pitcher" onArchetypeChange={onChange} />);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(archetypesData.power_pitcher));
  });

  it("never treats an Object.prototype name from a link (constructor) as an archetype", async () => {
    seed("constructor", { p1: "toString" });
    const onChange = vi.fn();
    const { container } = render(<ArchetypeSelect playerType="pitcher" onArchetypeChange={onChange} />);
    await waitFor(() => expect(container.querySelectorAll("option").length).toBeGreaterThan(2));
    // Nothing valid to restore: the parent is never handed Object or Function.prototype.toString.
    for (const [arg] of onChange.mock.calls) expect(arg === null || typeof arg === "object").toBe(true);
    expect(onChange).not.toHaveBeenCalledWith(Object);
    expect(container.querySelector("select")!.value).toBe("");
  });

  it("treats a saved Object.prototype name (toString) as no pick and falls back to the last-used archetype", async () => {
    seed("power_pitcher", { p1: "toString" });
    const onChange = vi.fn();
    render(<ArchetypeSelect playerType="pitcher" onArchetypeChange={onChange} />);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(archetypesData.power_pitcher));
  });

  it("leaves a custom build alone", async () => {
    seed("__custom", { p1: "__custom" });
    const onChange = vi.fn();
    const { container } = render(<ArchetypeSelect playerType="pitcher" onArchetypeChange={onChange} />);
    // Archetype options render only after the archetype list has loaded, i.e. after the restore effect ran.
    await waitFor(() => expect(container.querySelectorAll("option").length).toBeGreaterThan(2));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("ArchetypeSelect Arsenal Sage gate (4+ pitch types)", () => {
  const optionValues = (container: HTMLElement) =>
    [...container.querySelectorAll("option")].map((o) => o.getAttribute("value"));
  const loaded = (container: HTMLElement) =>
    waitFor(() => expect(container.querySelectorAll("option").length).toBeGreaterThan(2));

  it("hides Arsenal Sage from a 3-pitch pitcher", async () => {
    seed(null, {});
    const { container } = render(
      <ArchetypeSelect playerType="pitcher" onArchetypeChange={vi.fn()} playerPitches={["sl", "fs", "ch"]} />,
    );
    await loaded(container);
    expect(optionValues(container)).not.toContain("arsenal_sage");
    expect(optionValues(container)).toContain("power_pitcher");
  });

  it("shows Arsenal Sage to a 4-pitch pitcher", async () => {
    seed(null, {});
    const { container } = render(
      <ArchetypeSelect playerType="pitcher" onArchetypeChange={vi.fn()} playerPitches={["sl", "fs", "ch", "cu"]} />,
    );
    await loaded(container);
    expect(optionValues(container)).toContain("arsenal_sage");
  });

  it("reads the stored player's pitches when no playerPitches prop is given (shop)", async () => {
    act(() => {
      usePlayerStore.setState({
        player: { ...marilyn, pitches: ["sl", "fs", "ch", "cu"].map((name) => ({ name, frequency: 0.25 })) },
        archetypeId: null,
        playerArchetypes: {},
      });
    });
    const { container } = render(<ArchetypeSelect playerType="pitcher" onArchetypeChange={vi.fn()} />);
    await loaded(container);
    expect(optionValues(container)).toContain("arsenal_sage");
  });

  it("keeps a restored Arsenal Sage pick listed and selected for a 3-pitch pitcher", async () => {
    seed(null, { p1: "arsenal_sage" });
    const onChange = vi.fn();
    const { container } = render(
      <ArchetypeSelect playerType="pitcher" onArchetypeChange={onChange} playerPitches={["sl", "fs", "ch"]} />,
    );
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(archetypesData.arsenal_sage));
    expect(usePlayerStore.getState().archetypeId).toBe("arsenal_sage");
    expect(optionValues(container)).toContain("arsenal_sage");
    expect(container.querySelector("select")!.value).toBe("arsenal_sage");
  });

  it("shows an Intuition chip under the dropdown for a 4-pitch pitcher's pick, not a 3-pitch one's", async () => {
    seed(null, { p1: "power_pitcher" });
    const four = render(
      <ArchetypeSelect playerType="pitcher" onArchetypeChange={vi.fn()} playerPitches={["sl", "fs", "ch", "cu"]} />,
    );
    await waitFor(() => expect(four.getByText("intuition")).toBeTruthy());
    expect(four.getByText("stamina")).toBeTruthy();
    four.unmount();

    seed(null, { p1: "power_pitcher" });
    const three = render(
      <ArchetypeSelect playerType="pitcher" onArchetypeChange={vi.fn()} playerPitches={["sl", "fs", "ch"]} />,
    );
    await loaded(three.container);
    await waitFor(() => expect(three.getByText("stamina")).toBeTruthy());
    expect(three.queryByText("intuition")).toBeNull();
  });

  it("does not carry a last-used Arsenal Sage to a 3-pitch pitcher with no saved pick", async () => {
    // Sage picked for a 5-pitch pitcher (p9), then a 3-pitch pitcher with no pick of their own loads.
    seed("arsenal_sage", { p9: "arsenal_sage" });
    const onChange = vi.fn();
    const { container } = render(
      <ArchetypeSelect playerType="pitcher" onArchetypeChange={onChange} playerPitches={["sl", "fs", "ch"]} />,
    );
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(null));
    expect(onChange).not.toHaveBeenCalledWith(archetypesData.arsenal_sage);
    expect(usePlayerStore.getState().archetypeId).toBeNull();
    await loaded(container);
    expect(optionValues(container)).not.toContain("arsenal_sage");
    expect(container.querySelector("select")!.value).toBe("");
    expect(usePlayerStore.getState().playerArchetypes).toEqual({ p9: "arsenal_sage" });
  });

  it("gates a last-used Arsenal Sage when the 3-pitch pitcher's saved pick is another page's key", async () => {
    // power_slugger was picked for this player on /batter; it is not a pitcher archetype, so it counts as no pick.
    seed("arsenal_sage", { p1: "power_slugger" });
    const onChange = vi.fn();
    render(
      <ArchetypeSelect playerType="pitcher" onArchetypeChange={onChange} playerPitches={["sl", "fs", "ch"]} />,
    );
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(null));
    expect(onChange).not.toHaveBeenCalledWith(archetypesData.arsenal_sage);
    expect(usePlayerStore.getState().archetypeId).toBeNull();
    // The other page's pick is left for that page.
    expect(usePlayerStore.getState().playerArchetypes).toEqual({ p1: "power_slugger" });
  });

  it("still carries a last-used Arsenal Sage to a 4-pitch pitcher with no saved pick", async () => {
    seed("arsenal_sage", { p9: "arsenal_sage" });
    const onChange = vi.fn();
    render(
      <ArchetypeSelect playerType="pitcher" onArchetypeChange={onChange} playerPitches={["sl", "fs", "ch", "cu"]} />,
    );
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(archetypesData.arsenal_sage));
    expect(usePlayerStore.getState().archetypeId).toBe("arsenal_sage");
  });

  it("still carries any other last-used archetype to a 3-pitch pitcher", async () => {
    seed("power_pitcher", {});
    const onChange = vi.fn();
    render(
      <ArchetypeSelect playerType="pitcher" onArchetypeChange={onChange} playerPitches={["sl", "fs", "ch"]} />,
    );
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(archetypesData.power_pitcher));
  });
});
