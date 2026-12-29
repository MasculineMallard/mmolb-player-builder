import { existsSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { RELICS, RELIC_FALLBACK_ICON, buildRelicReport } from "../relics";

describe("relic lookup", () => {
  it("covers all 19 Lesser and 36 Greater relics known in Season 19", () => {
    const tiers = Object.values(RELICS).map((r) => r.tier);
    expect(tiers.filter((t) => t === "Lesser")).toHaveLength(19);
    expect(tiers.filter((t) => t === "Greater")).toHaveLength(36);
  });

  it("names relics the way the game does and serves icons under the basePath", () => {
    expect(RELICS["greater-shining"]).toEqual({
      tier: "Greater",
      name: "Greater Shining Relic",
      icon: "/pop/images/dirt/relics/shining.png",
      effect: "Sunny Weather has 200% increased effect.",
    });
    expect(RELICS["lesser-joyful"].effect).toBeNull();
  });

  it("has an icon file for every relic", () => {
    for (const icon of [RELIC_FALLBACK_ICON, ...Object.values(RELICS).map((r) => r.icon)]) {
      expect(icon.startsWith("/pop/images/"), icon).toBe(true);
      expect(existsSync(`public${icon.slice("/pop".length)}`), icon).toBe(true);
    }
  });

  it("lists the Blizzard relics by name, with no effect until the game text is known", () => {
    expect(RELICS["lesser-snowbound"]).toMatchObject({ tier: "Lesser", name: "Lesser Snowbound Relic", icon: "/pop/images/dirt/relics/snowbound.png", effect: null });
    expect(RELICS["greater-packed"]).toMatchObject({ tier: "Greater", name: "Greater Packed Relic", icon: "/pop/images/dirt/relics/packed.png", effect: null });
  });
});

describe("buildRelicReport", () => {
  it("groups duplicate Lesser relics with a count and keeps Greater relics in equip order", () => {
    const r = buildRelicReport(["greater-shining", "greater-joyful", "lesser-joyful", "lesser-shining", "lesser-joyful"]);
    expect(r.lesser.map((x) => [x.name, x.count])).toEqual([
      ["Lesser Joyful Relic", 2],
      ["Lesser Shining Relic", 1],
    ]);
    expect(r.greater.map((x) => x.name)).toEqual(["Greater Shining Relic", "Greater Joyful Relic"]);
  });

  it("names unknown ids and gives them the fallback icon", () => {
    const r = buildRelicReport(["lesser-mystery-box", "", "weird"]);
    expect(r.lesser[0]).toMatchObject({ name: "Lesser Mystery Box Relic", icon: RELIC_FALLBACK_ICON, count: 1 });
    expect(r.greater[0]).toMatchObject({ name: "Greater Weird Relic", tier: "Greater", effect: null });
  });

  it("returns empty lists for no relics", () => {
    expect(buildRelicReport(null)).toEqual({ lesser: [], greater: [] });
  });
});
