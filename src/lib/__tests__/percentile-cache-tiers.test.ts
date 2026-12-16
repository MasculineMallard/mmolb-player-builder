import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { STAT_TIERS_VERSION } from "../evaluator-data";

// The disk cache is mocked so these tests never read or write .cache/percentiles.json.
const disk = vi.hoisted(() => ({ contents: null as string | null }));

vi.mock("fs", () => ({
  readFileSync: vi.fn(() => {
    if (disk.contents == null) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return disk.contents;
  }),
  writeFileSync: vi.fn(),
  renameSync: vi.fn(),
  mkdirSync: vi.fn(),
}));

const TABLE = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map((pct) => ({ pct, value: pct / 100 }));

function cacheJson(tiersVersion?: string, computedAt = "2026-12-01T00:00:00.000Z"): string {
  return JSON.stringify({
    batting: { OPS: TABLE }, pitching: { ERA: TABLE },
    attributes: { BATTER_ATTR: TABLE, PITCHER_ATTR: TABLE },
    computedAt,
    playerCount: { batters: 0, pitchers: 0, attrSampled: 0 },
    ...(tiersVersion !== undefined ? { tiersVersion } : {}),
  });
}

async function freshBuilder() {
  vi.resetModules();
  return import("../percentile-builder");
}

beforeEach(() => {
  disk.contents = null;
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("isCacheForCurrentTiers", () => {
  it("accepts a cache stamped with the current tiers version", async () => {
    const { isCacheForCurrentTiers } = await freshBuilder();
    expect(isCacheForCurrentTiers({ tiersVersion: STAT_TIERS_VERSION })).toBe(true);
  });

  it("rejects a cache with no stamp (written before the conditional tiers)", async () => {
    const { isCacheForCurrentTiers } = await freshBuilder();
    expect(isCacheForCurrentTiers({})).toBe(false);
  });

  it("rejects a cache stamped with a different version", async () => {
    const { isCacheForCurrentTiers } = await freshBuilder();
    expect(isCacheForCurrentTiers({ tiersVersion: "s15-old" })).toBe(false);
  });
});

describe("percentile disk cache loader", () => {
  it("keeps batting/pitching but drops the attribute tables of a cache built under other tiers, and says why", async () => {
    disk.contents = cacheJson();
    const { getCachedPercentiles } = await freshBuilder();
    const got = getCachedPercentiles();
    expect(got.source).toBe("live");
    if (got.source !== "live") return;
    expect(got.batting.OPS).toEqual(TABLE);
    expect(got.pitching.ERA).toEqual(TABLE);
    expect(got.attributes).toEqual({});
    const logged = vi.mocked(console.log).mock.calls.map((c) => String(c[0]));
    expect(logged.some((m) => m.includes("Dropping disk cache attribute tables") && m.includes(STAT_TIERS_VERSION))).toBe(true);
  });

  it("loads a disk cache built under the current tiers, attribute tables included", async () => {
    disk.contents = cacheJson(STAT_TIERS_VERSION);
    const { getCachedPercentiles } = await freshBuilder();
    const got = getCachedPercentiles();
    expect(got.source).toBe("live");
    if (got.source !== "live") return;
    expect(got.attributes.PITCHER_ATTR).toEqual(TABLE);
    expect(got.tiersVersion).toBe(STAT_TIERS_VERSION); // the client checks this stamp
  });
});

describe("loadLivePercentiles (client): attribute tables only under the bundle's tiers", () => {
  function serve(tiersVersion?: string) {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(cacheJson(tiersVersion).replace("{", '{"source":"live",'))));
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the attribute tables when the response's stamp matches", async () => {
    serve(STAT_TIERS_VERSION);
    const { loadLivePercentiles } = await import("../evaluator-data");
    const got = await loadLivePercentiles();
    expect(got?.attributes?.PITCHER_ATTR).toEqual(TABLE);
  });

  it("drops the attribute tables but keeps batting/pitching when the stamp differs (tab open across a deploy)", async () => {
    serve("s17-intuition-4pitch-1");
    const { loadLivePercentiles } = await import("../evaluator-data");
    const got = await loadLivePercentiles();
    expect(got?.batting.OPS).toEqual(TABLE);
    expect(got?.pitching.ERA).toEqual(TABLE);
    expect(got?.attributes).toBeUndefined();
  });

  it("drops the attribute tables when the response has no stamp", async () => {
    serve();
    const { loadLivePercentiles } = await import("../evaluator-data");
    const got = await loadLivePercentiles();
    expect(got?.attributes).toBeUndefined();
  });
});

describe("startup refresh (production scheduler)", () => {
  const NOW = "2026-12-01T01:00:00.000Z"; // one hour after the cache was computed
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
    vi.stubEnv("NODE_ENV", "production");
    // Every fetch fails fast, so the refresh only shows up as a call to the state URL.
    fetchMock = vi.fn(async () => { throw new Error("offline"); });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const stateFetched = () => fetchMock.mock.calls.some((c) => String(c[0]).includes("/api/state"));

  it("refreshes on startup when the fresh cache was built under other tiers", async () => {
    disk.contents = cacheJson("s15-old");
    const { startPercentileScheduler } = await freshBuilder();
    startPercentileScheduler();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(stateFetched()).toBe(true);
  });

  it("does not refresh on startup when the fresh cache matches the current tiers", async () => {
    disk.contents = cacheJson(STAT_TIERS_VERSION);
    const { startPercentileScheduler } = await freshBuilder();
    startPercentileScheduler();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(stateFetched()).toBe(false);
  });

  it("refreshes on startup when there is no cache", async () => {
    const { startPercentileScheduler } = await freshBuilder();
    startPercentileScheduler();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(stateFetched()).toBe(true);
  });
});
