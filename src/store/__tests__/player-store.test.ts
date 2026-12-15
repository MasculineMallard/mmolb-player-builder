// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";

// Must mock zustand persist before importing the store
vi.mock("zustand/middleware", async () => {
  const actual = await vi.importActual<typeof import("zustand/middleware")>("zustand/middleware");
  return {
    ...actual,
    persist: (config: unknown) => config, // bypass persist (no localStorage in test)
  };
});

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

// Import after mocks are set up
const { usePlayerStore, forgetRecomposedBuild } = await import("../player-store");

beforeEach(() => {
  mockFetch.mockReset();
  // Reset store state
  act(() => {
    usePlayerStore.setState({
      player: null,
      loading: false,
      error: null,
      archetypeId: null,
      playerArchetypes: {},
      playerTargetOverrides: {},
      playerBuildStamps: {},
      recentPlayers: [],
      lastTeam: null,
      lastRoster: [],
    });
  });
});

const mockPlayer = {
  name: "Test Player",
  firstName: "Test",
  lastName: "Player",
  level: 10,
  teamName: "Bats",
  teamEmoji: null,
  position: "pitcher",
  durability: 5,
  stats: { velocity: 200, control: 150 },
  lesserBoons: [],
  greaterBoons: [],
  mmolbPlayerId: "p1",
  pitches: [],
};

describe("player-store", () => {
  it("initializes with null player and no loading/error", () => {
    const state = usePlayerStore.getState();
    expect(state.player).toBeNull();
    expect(state.loading).toBe(false);
    expect(state.error).toBeNull();
    expect(state.archetypeId).toBeNull();
  });

  it("setPlayer updates player and clears error", () => {
    act(() => {
      usePlayerStore.getState().setError("old error");
      usePlayerStore.getState().setPlayer(mockPlayer);
    });
    const state = usePlayerStore.getState();
    expect(state.player).toEqual(mockPlayer);
    expect(state.error).toBeNull();
  });

  it("setPlayer(null) clears player", () => {
    act(() => {
      usePlayerStore.getState().setPlayer(mockPlayer);
      usePlayerStore.getState().setPlayer(null);
    });
    expect(usePlayerStore.getState().player).toBeNull();
  });

  it("setLoading updates loading state", () => {
    act(() => { usePlayerStore.getState().setLoading(true); });
    expect(usePlayerStore.getState().loading).toBe(true);
    act(() => { usePlayerStore.getState().setLoading(false); });
    expect(usePlayerStore.getState().loading).toBe(false);
  });

  it("setError updates error and clears loading", () => {
    act(() => {
      usePlayerStore.getState().setLoading(true);
      usePlayerStore.getState().setError("something broke");
    });
    const state = usePlayerStore.getState();
    expect(state.error).toBe("something broke");
    expect(state.loading).toBe(false);
  });

  it("setArchetypeId updates archetypeId", () => {
    act(() => { usePlayerStore.getState().setArchetypeId("power_pitcher"); });
    expect(usePlayerStore.getState().archetypeId).toBe("power_pitcher");
    act(() => { usePlayerStore.getState().setArchetypeId(null); });
    expect(usePlayerStore.getState().archetypeId).toBeNull();
  });

  it("setLastTeam stores team and roster", () => {
    const team = { mmolbTeamId: "t1", name: "Bats", emoji: null, location: "Austin" };
    const roster = [
      { mmolbPlayerId: "p1", firstName: "Test", lastName: "Player", name: "Test Player", level: 5, slot: null, position: "pitcher", isBench: false },
    ];
    act(() => { usePlayerStore.getState().setLastTeam(team, roster); });
    const state = usePlayerStore.getState();
    expect(state.lastTeam).toEqual(team);
    expect(state.lastRoster).toEqual(roster);
  });
});

describe("importPlayer", () => {
  it("fetches player and sets state on success", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockPlayer),
    });

    await act(async () => {
      await usePlayerStore.getState().importPlayer("p1");
    });

    const state = usePlayerStore.getState();
    expect(state.player).toEqual(mockPlayer);
    expect(state.loading).toBe(false);
    expect(state.error).toBeNull();
    expect(mockFetch.mock.calls[0][0]).toBe("/pop/api/players/p1");
  });

  it("sets error on 404", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 404 });

    await act(async () => {
      await usePlayerStore.getState().importPlayer("missing");
    });

    const state = usePlayerStore.getState();
    expect(state.player).toBeNull();
    expect(state.error).toBe("Player not found");
    expect(state.loading).toBe(false);
  });

  it("sets generic error on 500", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500 });

    await act(async () => {
      await usePlayerStore.getState().importPlayer("p1");
    });

    expect(usePlayerStore.getState().error).toBe("Server error (500)");
  });

  it("handles invalid JSON response", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.reject(new SyntaxError("Unexpected token")),
    });

    await act(async () => {
      await usePlayerStore.getState().importPlayer("p1");
    });

    expect(usePlayerStore.getState().error).toBe("Invalid response from server");
  });

  it("sets loading to true during fetch", async () => {
    let resolveFetch: (v: unknown) => void;
    mockFetch.mockReturnValueOnce(new Promise((r) => { resolveFetch = r; }));

    const importPromise = act(async () => {
      void usePlayerStore.getState().importPlayer("p1");
    });

    // loading should be true while fetch is pending
    expect(usePlayerStore.getState().loading).toBe(true);

    resolveFetch!({ ok: true, json: () => Promise.resolve(mockPlayer) });
    await importPromise;
  });

  it("aborts previous import when a new one starts", async () => {
    let resolveFirst: (v: unknown) => void;
    mockFetch.mockReturnValueOnce(new Promise((r) => { resolveFirst = r; }));
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ ...mockPlayer, name: "Second Player", firstName: "Second" }),
    });

    // Start first import (will be aborted)
    const firstImport = act(async () => {
      void usePlayerStore.getState().importPlayer("p1");
    });

    // Start second import (aborts first)
    await act(async () => {
      await usePlayerStore.getState().importPlayer("p2");
    });

    // Resolve the first fetch after abort
    resolveFirst!({ ok: true, json: () => Promise.resolve(mockPlayer) });
    await firstImport;

    // Second player should win
    const state = usePlayerStore.getState();
    expect(state.loading).toBe(false);
    expect(state.player?.firstName).toBe("Second");
  });

  it("clears loading on abort error", async () => {
    const abortError = new DOMException("The operation was aborted", "AbortError");
    mockFetch.mockRejectedValueOnce(abortError);

    await act(async () => {
      await usePlayerStore.getState().importPlayer("p1");
    });

    const state = usePlayerStore.getState();
    expect(state.loading).toBe(false);
    expect(state.error).toBeNull();
  });

  it("shows friendly message for 422 NO_STATS", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 422 });

    await act(async () => {
      await usePlayerStore.getState().importPlayer("p1");
    });

    expect(usePlayerStore.getState().error).toBe("Player exists but has no stats yet");
  });
});

describe("target overrides", () => {
  it("setTargetOverride stores a target keyed by player + archetype", () => {
    act(() => {
      usePlayerStore.getState().setTargetOverride("p1", "power", "batting", 500);
    });
    expect(usePlayerStore.getState().playerTargetOverrides["p1::power"]).toEqual({ batting: 500 });
  });

  it("merges multiple stats under the same player + archetype key", () => {
    act(() => {
      usePlayerStore.getState().setTargetOverride("p1", "power", "batting", 500);
      usePlayerStore.getState().setTargetOverride("p1", "power", "power", 700);
    });
    expect(usePlayerStore.getState().playerTargetOverrides["p1::power"]).toEqual({ batting: 500, power: 700 });
  });

  it("updates an existing stat target in place", () => {
    act(() => {
      usePlayerStore.getState().setTargetOverride("p1", "power", "batting", 500);
      usePlayerStore.getState().setTargetOverride("p1", "power", "batting", 650);
    });
    expect(usePlayerStore.getState().playerTargetOverrides["p1::power"]).toEqual({ batting: 650 });
  });

  it("keeps overrides isolated per player and per archetype", () => {
    act(() => {
      usePlayerStore.getState().setTargetOverride("p1", "power", "batting", 500);
      usePlayerStore.getState().setTargetOverride("p1", "contact", "batting", 300);
      usePlayerStore.getState().setTargetOverride("p2", "power", "batting", 100);
    });
    const all = usePlayerStore.getState().playerTargetOverrides;
    expect(all["p1::power"]).toEqual({ batting: 500 });
    expect(all["p1::contact"]).toEqual({ batting: 300 });
    expect(all["p2::power"]).toEqual({ batting: 100 });
  });

  it("clearTargetOverrides removes only the targeted player + archetype", () => {
    act(() => {
      usePlayerStore.getState().setTargetOverride("p1", "power", "batting", 500);
      usePlayerStore.getState().setTargetOverride("p1", "contact", "batting", 300);
      usePlayerStore.getState().clearTargetOverrides("p1", "power");
    });
    const all = usePlayerStore.getState().playerTargetOverrides;
    expect(all["p1::power"]).toBeUndefined();
    expect(all["p1::contact"]).toEqual({ batting: 300 });
  });

  it("clearTargetOverrides is a no-op for an unknown key", () => {
    act(() => {
      usePlayerStore.getState().setTargetOverride("p1", "power", "batting", 500);
      usePlayerStore.getState().clearTargetOverrides("p1", "missing");
    });
    expect(usePlayerStore.getState().playerTargetOverrides["p1::power"]).toEqual({ batting: 500 });
  });
});

describe("saved build after a recompose", () => {
  // Parallax Wolfbox -> Marilyn Curtis (2026-12-01): same player ID, new player.
  // Second recompose 34 s after the first, both in the S17 Offseason.
  const FIRST = "2026-12-01T21:41:30.379294+00:00";
  const SECOND = "2026-12-01T21:42:04.921532+00:00";
  const parallax = { ...mockPlayer, name: "Parallax Wolfbox", recomposedAt: null };
  const marilyn = { ...mockPlayer, name: "Marilyn Curtis", recomposedAt: SECOND, recomped: true };
  // Every piece saved while Parallax (never recomposed) was loaded.
  const stampedAll = (stamp: string) => ({
    p1: stamp, "p1::power::velocity": stamp, p2: "never", "p2::contact::contact": "never",
  });
  const saved = {
    archetypeId: "power",
    playerArchetypes: { p1: "power", p2: "contact" },
    playerTargetOverrides: { "p1::power": { velocity: 600 }, "p2::contact": { contact: 400 } },
    playerBuildStamps: stampedAll("never"),
  };
  const dropped = {
    archetypeId: null,
    playerArchetypes: { p2: "contact" },
    playerTargetOverrides: { "p2::contact": { contact: 400 } },
    playerBuildStamps: { p2: "never", "p2::contact::contact": "never" },
  };

  it("drops pieces saved for the old player once a recompose appears", () => {
    expect(forgetRecomposedBuild(saved, marilyn)).toEqual(dropped);
  });

  it("drops pieces saved between two recomposes in the same phase", () => {
    expect(forgetRecomposedBuild({ ...saved, playerBuildStamps: stampedAll(FIRST) }, marilyn)).toEqual({
      ...dropped,
      playerBuildStamps: { p2: "never", "p2::contact::contact": "never" },
    });
  });

  it("keeps pieces saved for the current player, even after a rename", () => {
    expect(forgetRecomposedBuild({ ...saved, playerBuildStamps: stampedAll(SECOND) }, { ...marilyn, name: "Someone Else" }))
      .toEqual({});
    expect(forgetRecomposedBuild(saved, { ...parallax, name: "Someone Else" })).toEqual({});
  });

  it("ignores a stale response with an older recompose or none", () => {
    const current = { ...saved, playerBuildStamps: stampedAll(SECOND) };
    expect(forgetRecomposedBuild(current, { ...marilyn, recomposedAt: FIRST })).toEqual({});
    expect(forgetRecomposedBuild(current, { ...marilyn, recomposedAt: null })).toEqual({});
  });

  it("does nothing while the feed is unavailable", () => {
    const unknown = { ...marilyn };
    delete (unknown as { recomposedAt?: string | null }).recomposedAt;
    expect(forgetRecomposedBuild(saved, unknown)).toEqual({});
  });

  it("never drops unstamped pieces (saved before stamps existed, or while the feed was down)", () => {
    expect(forgetRecomposedBuild({ ...saved, playerBuildStamps: {} }, marilyn)).toEqual({});
  });

  it("drops only the stamped pieces of a partly stamped build", () => {
    const partly = {
      ...saved,
      playerTargetOverrides: { "p1::power": { velocity: 650, control: 300 } },
      playerBuildStamps: { "p1::power::velocity": "never" },
    };
    expect(forgetRecomposedBuild(partly, marilyn)).toEqual({
      playerArchetypes: saved.playerArchetypes,
      playerTargetOverrides: { "p1::power": { control: 300 } },
      playerBuildStamps: {},
    });
  });

  it("leaves the last-used archetype alone when it isn't the dropped pick", () => {
    const result = forgetRecomposedBuild({ ...saved, archetypeId: "contact" }, marilyn);
    expect(result.playerArchetypes).toEqual({ p2: "contact" });
    expect(result).not.toHaveProperty("archetypeId");
  });

  describe("stamping pieces when they are saved", () => {
    it("stamps the archetype pick and each target with the loaded player's recompose time", () => {
      act(() => { usePlayerStore.setState({ player: marilyn }); });
      act(() => { usePlayerStore.getState().setPlayerArchetype("p1", "control"); });
      expect(usePlayerStore.getState().playerBuildStamps).toEqual({ p1: SECOND });

      act(() => { usePlayerStore.setState({ player: parallax, playerBuildStamps: {} }); });
      act(() => { usePlayerStore.getState().setTargetOverride("p1", "control", "velocity", 500); });
      expect(usePlayerStore.getState().playerBuildStamps).toEqual({ "p1::control::velocity": "never" });

      act(() => { usePlayerStore.getState().clearTargetOverrides("p1", "control"); });
      expect(usePlayerStore.getState().playerBuildStamps).toEqual({});
    });

    it("an edit during a stale response touches only that piece and never moves its stamp backwards", async () => {
      // velocity + archetype saved for Marilyn; control saved while the feed was down.
      act(() => {
        usePlayerStore.setState({
          ...saved,
          playerTargetOverrides: { "p1::power": { velocity: 600, control: 300 } },
          playerBuildStamps: { p1: SECOND, "p1::power::velocity": SECOND },
          player: { ...marilyn, recomposedAt: FIRST },
        });
      });
      act(() => {
        usePlayerStore.getState().setTargetOverride("p1", "power", "velocity", 650);
        usePlayerStore.getState().setTargetOverride("p1", "power", "stamina", 200);
      });
      expect(usePlayerStore.getState().playerBuildStamps).toEqual({
        p1: SECOND, "p1::power::velocity": SECOND, "p1::power::stamina": SECOND,
      });

      mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(marilyn) });
      await act(async () => {
        await usePlayerStore.getState().refreshPlayer();
      });
      const state = usePlayerStore.getState();
      expect(state.playerArchetypes.p1).toBe("power");
      // Nothing goes: the new piece took the newest known stamp; unstamped control is never dropped.
      expect(state.playerTargetOverrides["p1::power"]).toEqual({ velocity: 650, control: 300, stamina: 200 });
    });

    it("leaves a piece saved while the feed was down unstamped, so a later recompose time can't drop it", async () => {
      const feedDown = { ...marilyn };
      delete (feedDown as { recomposedAt?: string | null }).recomposedAt;
      act(() => { usePlayerStore.setState({ ...saved, player: feedDown }); });
      act(() => { usePlayerStore.getState().setPlayerArchetype("p1", "control"); });
      expect(usePlayerStore.getState().playerBuildStamps.p1).toBeUndefined();

      mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(marilyn) });
      await act(async () => {
        await usePlayerStore.getState().refreshPlayer();
      });
      expect(usePlayerStore.getState().playerArchetypes.p1).toBe("control");
    });
  });

  it("refreshPlayer applies the recompose and renames the recent-players entry", async () => {
    act(() => {
      usePlayerStore.setState({
        ...saved,
        player: parallax,
        recentPlayers: [{
          mmolbPlayerId: "p1", name: "Parallax Wolfbox", level: 10,
          teamName: "Bats", teamEmoji: null, position: "pitcher", viewedAt: 0,
        }],
      });
    });
    mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(marilyn) });

    await act(async () => {
      await usePlayerStore.getState().refreshPlayer();
    });

    const state = usePlayerStore.getState();
    expect(mockFetch.mock.calls[0][0]).toBe("/pop/api/players/p1?fresh=1");
    expect(state.player?.name).toBe("Marilyn Curtis");
    expect(state.archetypeId).toBeNull();
    expect(state.playerArchetypes).toEqual({ p2: "contact" });
    expect(state.playerBuildStamps).toEqual({ p2: "never", "p2::contact::contact": "never" });
    expect(state.recentPlayers.map((r) => r.name)).toEqual(["Marilyn Curtis"]);
  });

  it("importPlayer applies the recompose, then a shared link's archetype wins", async () => {
    act(() => { usePlayerStore.setState({ ...saved }); });
    mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(marilyn) });

    await act(async () => {
      await usePlayerStore.getState().importPlayer("p1", "power");
    });

    const state = usePlayerStore.getState();
    expect(state.playerTargetOverrides).toEqual({ "p2::contact": { contact: 400 } });
    // The link's pick is saved as the new player's own pick, stamped for the new player.
    expect(state.playerArchetypes).toEqual({ p1: "power", p2: "contact" });
    expect(state.playerBuildStamps).toEqual({ p1: SECOND, p2: "never", "p2::contact::contact": "never" });
    expect(state.archetypeId).toBe("power");
  });

  it("importPlayer saves a shared link's archetype as that player's pick", async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(parallax) });
    await act(async () => {
      await usePlayerStore.getState().importPlayer("p1", "arsenal_sage");
    });
    const state = usePlayerStore.getState();
    expect(state.archetypeId).toBe("arsenal_sage");
    expect(state.playerArchetypes).toEqual({ p1: "arsenal_sage" });
    expect(state.playerBuildStamps).toEqual({ p1: "never" });
  });

  it("a link never overwrites the player's own saved pick, so reloading the link URL keeps the user's choice", async () => {
    // Open the link (no pick yet: the link's pick is saved), then the user picks something else.
    mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(parallax) });
    await act(async () => {
      await usePlayerStore.getState().importPlayer("p1", "power_pitcher");
    });
    act(() => { usePlayerStore.getState().setPlayerArchetype("p1", "control_artist"); });

    // Reload: the same link import runs again.
    mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(parallax) });
    await act(async () => {
      await usePlayerStore.getState().importPlayer("p1", "power_pitcher");
    });
    const state = usePlayerStore.getState();
    expect(state.playerArchetypes).toEqual({ p1: "control_artist" });
    expect(state.archetypeId).toBe("power_pitcher"); // last-used only; the saved pick wins on restore
  });

  it("a custom-build link is not saved as the player's pick", async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(parallax) });
    await act(async () => {
      await usePlayerStore.getState().importPlayer("p1", "__custom");
    });
    const state = usePlayerStore.getState();
    expect(state.playerArchetypes).toEqual({});
    expect(state.playerBuildStamps).toEqual({});
  });

  it("importPlayer without a link leaves the saved picks alone", async () => {
    act(() => { usePlayerStore.setState({ archetypeId: "power", playerArchetypes: { p2: "contact" } }); });
    mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(parallax) });
    await act(async () => {
      await usePlayerStore.getState().importPlayer("p1");
    });
    const state = usePlayerStore.getState();
    expect(state.archetypeId).toBe("power");
    expect(state.playerArchetypes).toEqual({ p2: "contact" });
  });
});
