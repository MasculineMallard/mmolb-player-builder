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

  it("leaves a custom build alone", async () => {
    seed("__custom", { p1: "__custom" });
    const onChange = vi.fn();
    const { container } = render(<ArchetypeSelect playerType="pitcher" onArchetypeChange={onChange} />);
    // Archetype options render only after the archetype list has loaded, i.e. after the restore effect ran.
    await waitFor(() => expect(container.querySelectorAll("option").length).toBeGreaterThan(2));
    expect(onChange).not.toHaveBeenCalled();
  });
});
