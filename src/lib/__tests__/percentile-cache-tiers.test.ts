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

function cacheJson(tiersVersion?: string): string {
  return JSON.stringify({
    batting: {}, pitching: {}, attributes: {},
    computedAt: "2026-12-01T00:00:00.000Z",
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
  it("ignores a disk cache built under other tiers, and says why", async () => {
    disk.contents = cacheJson();
    const { getCachedPercentiles } = await freshBuilder();
    expect(getCachedPercentiles().source).toBe("none");
    const logged = vi.mocked(console.log).mock.calls.map((c) => String(c[0]));
    expect(logged.some((m) => m.includes("Ignoring disk cache") && m.includes(STAT_TIERS_VERSION))).toBe(true);
  });

  it("loads a disk cache built under the current tiers", async () => {
    disk.contents = cacheJson(STAT_TIERS_VERSION);
    const { getCachedPercentiles } = await freshBuilder();
    const got = getCachedPercentiles();
    expect(got.source).toBe("live");
  });
});
