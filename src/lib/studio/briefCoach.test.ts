import { describe, expect, it } from "vitest";
import type { StudioSection, StudioSource } from "./types";
import { briefCoachIssues } from "./briefCoach";

const source = (overrides: Partial<StudioSource> & Pick<StudioSource, "id">): StudioSource => ({
  thread_id: "thread",
  title: overrides.id,
  content: "Evidence",
  url: null,
  kind: "manual",
  shareable: true,
  question: "What should we learn?",
  platform: "manual",
  region: "HK",
  language: "zh-Hant",
  observed_at: "2026-12-15T00:00:00Z",
  revoked_at: null,
  status: "unverified",
  ...overrides,
});

const section = (id: string, text: string, sourceIds: string[] = []): StudioSection => ({ id, text, sourceIds });

describe("briefCoachIssues", () => {
  it("returns no issues for complete sections with usable shareable sources", () => {
    expect(briefCoachIssues(
      [section("one", "Opening"), section("two", "Closing", ["source"])],
      [source({ id: "source" })],
      "thread",
    )).toEqual([]);
  });

  it("groups empty, unavailable and private-only sections in reading order", () => {
    const issues = briefCoachIssues([
      section("empty", "   "),
      section("revoked", "From revoked", ["revoked"]),
      section("missing", "From missing", ["missing"]),
      section("private-a", "Private A", ["private"]),
      section("private-b", "Private B", ["private", "private"]),
      section("shareable", "Can share", ["shareable"]),
    ], [
      source({ id: "revoked", revoked_at: "2026-12-15T01:00:00Z" }),
      source({ id: "private", shareable: false }),
      source({ id: "shareable", shareable: true }),
    ], "thread");
    expect(issues).toEqual([
      { kind: "empty", sectionIds: ["empty"], sectionNumbers: [1] },
      { kind: "source-unavailable", sectionIds: ["revoked", "missing"], sectionNumbers: [2, 3] },
      { kind: "source-private", sectionIds: ["private-a", "private-b"], sectionNumbers: [4, 5] },
    ]);
  });

  it("treats a source from another thread as unavailable", () => {
    expect(briefCoachIssues(
      [section("one", "Opening", ["foreign"])],
      [source({ id: "foreign", thread_id: "other-thread" })],
      "thread",
    )).toEqual([{ kind: "source-unavailable", sectionIds: ["one"], sectionNumbers: [1] }]);
  });
});
