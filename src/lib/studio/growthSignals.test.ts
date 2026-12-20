import { describe, expect, it } from "vitest";
import { buildCreatorGrowthSignals, type CreatorGrowthSignals, type GrowthSignalAudience } from "./growthSignals";

const NOW = "2026-12-20T09:10:00.000Z";
const audience: GrowthSignalAudience = { locale: "en-HK", region: "HK", interests: ["coffee"] };
const observation = (overrides: Record<string, unknown> = {}) => ({
  kind: "topic", label: "Weekend café hopping", locale: "en-HK", region: "HK",
  windowStart: "2026-12-14T00:00:00.000Z", windowEnd: "2026-12-20T08:00:00.000Z", observedAt: "2026-12-20T08:15:00.000Z",
  source: { provider: "Approved sample", dataset: "hk-coffee-week", query: "coffee Hong Kong", url: "https://signals.example/data?token=private#fragment" },
  measure: { name: "mention_count", value: 128, unit: "mentions" }, direction: "rising", sampleSize: 420,
  topics: ["coffee", "lifestyle"], limitation: "Sample of public conversations only.", ...overrides,
});
function selected(result: CreatorGrowthSignals) {
  expect(result.state).toBe("available");
  if (result.state !== "available") throw new Error("signals unavailable");
  return result.items;
}

describe("creator growth signal evidence", () => {
  it("normalizes untrusted observations, removes query secrets and keeps only relevant locale and region matches", () => {
    const result = buildCreatorGrowthSignals([
      observation({ label: "  Weekend\u0000\ncafé hopping  " }),
      observation({ kind: "keyword", label: "pour-over coffee", topics: ["coffee"], measure: { name: "search_volume", value: 880, unit: "queries" } }),
      observation({ kind: "keyword", label: "Dog grooming", topics: ["pets"] }),
      observation({ kind: "question", label: "Where in London?", region: "GB", topics: ["coffee"] }),
      observation({ kind: "question", label: "香港咖啡店推薦", locale: "zh-HK", topics: ["coffee"] }),
    ], [audience], NOW);
    const items = selected(result);
    expect(items.map(item => item.label)).toEqual(["Weekend café hopping", "pour-over coffee"]);
    expect(items[0]).toMatchObject({
      kind: "topic", locale: "en-HK", region: "HK", observedAt: "2026-12-20T08:15:00.000Z", direction: "rising", sampleSize: 420, stale: false,
      source: { provider: "Approved sample", dataset: "hk-coffee-week", query: "coffee Hong Kong", url: "https://signals.example/data" },
    });
    expect(items[0].measure).toEqual({ name: "mention_count", value: 128, unit: "mentions" });
    expect(items[1].measure).toEqual({ name: "search_volume", value: 880, unit: "queries" });
    expect("topics" in items[0]).toBe(false);
  });

  it("keeps search volume, relative interest, rank and mention count distinct with matching units", () => {
    const cases = [
      [{ name: "search_volume", value: 1200, unit: "queries" }, { name: "search_volume", value: 1200, unit: "queries" }],
      [{ name: "relative_interest", value: 72.5, unit: "index" }, { name: "relative_interest", value: 72.5, unit: "index" }],
      [{ name: "rank", value: 4, unit: "position" }, { name: "rank", value: 4, unit: "position" }],
      [{ name: "mention_count", value: 0, unit: "mentions" }, { name: "mention_count", value: 0, unit: "mentions" }],
    ] as const;
    for (const [measure, expected] of cases) {
      const item = selected(buildCreatorGrowthSignals([observation({ measure })], [audience], NOW))[0];
      expect(item.measure).toEqual(expected);
    }
    for (const measure of [
      { name: "search_volume", value: -1, unit: "queries" }, { name: "search_volume", value: 12, unit: "mentions" },
      { name: "relative_interest", value: 101, unit: "index" }, { name: "relative_interest", value: 12, unit: "queries" },
      { name: "rank", value: 0, unit: "position" }, { name: "rank", value: 1.5, unit: "position" },
      { name: "mention_count", value: 2.5, unit: "mentions" }, { name: "impressions", value: 90, unit: "views" },
    ]) {
      expect(buildCreatorGrowthSignals([observation({ measure })], [audience], NOW)).toEqual({ state: "unavailable" });
    }
  });

  it("preserves only a source-provided direction and never infers one from the metric", () => {
    expect(selected(buildCreatorGrowthSignals([observation({ direction: null })], [audience], NOW))[0].direction).toBeNull();
    expect(selected(buildCreatorGrowthSignals([observation({ direction: "surging" })], [audience], NOW))[0].direction).toBeNull();
    expect(selected(buildCreatorGrowthSignals([observation({ direction: "falling", measure: { name: "relative_interest", value: 92, unit: "index" } })], [audience], NOW))[0]).toMatchObject({ direction: "falling", measure: { value: 92 } });
  });

  it("marks old evidence stale and rejects future, inverted or unbounded windows", () => {
    const old = observation({
      windowStart: "2026-12-09T00:00:00.000Z", windowEnd: "2026-12-11T00:00:00.000Z", observedAt: "2026-12-12T09:10:00.000Z",
    });
    expect(selected(buildCreatorGrowthSignals([old], [audience], NOW))[0].stale).toBe(true);
    for (const invalid of [
      observation({ observedAt: "2026-12-20T09:20:00.000Z" }),
      observation({ windowEnd: "2026-12-20T08:30:00.000Z", observedAt: "2026-12-20T08:15:00.000Z" }),
      observation({ windowStart: "2026-12-21T00:00:00.000Z" }),
      observation({ windowStart: "2024-12-01T00:00:00.000Z", observedAt: "2026-12-20T08:15:00.000Z" }),
      observation({ observedAt: "not-a-date" }),
    ]) {
      expect(buildCreatorGrowthSignals([invalid], [audience], NOW)).toEqual({ state: "unavailable" });
    }
    expect(buildCreatorGrowthSignals([observation()], [audience], "not-a-date")).toEqual({ state: "unavailable" });
  });

  it("bounds untrusted text, strips source credentials and requires stated topics, source metadata and valid sample sizes", () => {
    const longLabel = "咖啡".repeat(80);
    const item = selected(buildCreatorGrowthSignals([observation({
      label: "\u202E" + longLabel + "\u0007", source: { provider: " Sample\u0000source ", dataset: " data set ", query: " query ", url: "http://insecure.example/data" },
      limitation: " limit\u0000 text ", sampleSize: 7,
    })], [audience], NOW))[0];
    expect(Array.from(item.label)).toHaveLength(100);
    expect(item.label).not.toContain("\u202E");
    expect(item.label).not.toContain("\u0007");
    expect(item.source).toEqual({ provider: "Sample source", dataset: "data set", query: "query", url: null });
    expect(item.limitation).toBe("limit text");
    for (const invalid of [
      observation({ topics: [] }), observation({ topics: ["pets"] }), observation({ source: { provider: "x", dataset: "y", query: "" } }),
      observation({ provider: undefined, source: null }), observation({ sampleSize: -1 }), observation({ sampleSize: 2.5 }), observation({ locale: "fr-FR" }), observation({ region: "Hong Kong" }),
    ]) {
      expect(buildCreatorGrowthSignals([invalid], [audience], NOW)).toEqual({ state: "unavailable" });
    }
    const credentialed = observation({ source: { provider: "x", dataset: "y", query: "z", url: "https://user:secret@example.com/private" } });
    expect(selected(buildCreatorGrowthSignals([credentialed], [audience], NOW))[0].source.url).toBeNull();
  });

  it("deduplicates equivalent observations, preserves provider order and caps each audience at three", () => {
    const many = ["One", "Two", "Three", "Four", "Five"].map((label, index) => observation({ label, measure: { name: "rank", value: index + 1, unit: "position" } }));
    const items = selected(buildCreatorGrowthSignals([observation(), observation({ label: " weekend café hopping " }), ...many], [audience], NOW));
    expect(items.map(item => item.label)).toEqual(["Weekend café hopping", "One", "Two"]);
    const bilingual = buildCreatorGrowthSignals([observation({ kind: "keyword", label: "咖啡" }), observation({ kind: "keyword", label: "咖啡", locale: "zh-HK" }), observation({ kind: "keyword", label: "手沖咖啡", locale: "zh-HK", topics: ["coffee"] })], [audience, { locale: "zh-HK", region: "HK", interests: ["coffee"] }], NOW);
    expect(selected(bilingual).map(item => [item.locale, item.label])).toEqual([["en-HK", "咖啡"], ["zh-HK", "咖啡"], ["zh-HK", "手沖咖啡"]]);
    expect(buildCreatorGrowthSignals([], [audience], NOW)).toEqual({ state: "unavailable" });
    expect(buildCreatorGrowthSignals("not-an-array", [audience], NOW)).toEqual({ state: "unavailable" });
  });
});