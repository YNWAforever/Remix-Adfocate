import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CachedBriefDraft } from "./draftCache";
import type { StudioSource } from "./types";
import {
  forgetLastWork,
  lastWorkKey,
  readLastWork,
  recoverBriefDraft,
  rememberLastWork,
  type StudioDraftScope,
} from "./lastWork";

const scope: StudioDraftScope = { workspace: "space", owner: "creator-a", brandId: null };
const source: StudioSource = {
  id: "source", thread_id: "thread-a", title: "Private", content: "Observation", url: null,
  kind: "private", shareable: false, question: "Why", platform: "manual", region: "HK", language: "zh-Hant",
  observed_at: "2026-11-05", revoked_at: null, status: "unverified",
};

describe("last edited Studio work", () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("remembers only a thread id, pane and scope in the tab, not draft text or a title", () => {
    rememberLastWork(scope, "thread-a", "brief");
    expect(readLastWork(scope)).toEqual({ ...scope, threadId: "thread-a", pane: "brief", savedAt: expect.any(String) });
    const raw = sessionStorage.getItem(lastWorkKey(scope)) ?? "";
    expect(JSON.parse(raw)).toEqual({
      version: 1, ...scope, threadId: "thread-a", pane: "brief", savedAt: expect.any(String),
    });
    expect(raw).not.toMatch(/Private observation|Weekend|message|text:/i);
  });

  it("keeps workspaces, creators and the personal or named brand separate", () => {
    const otherBrand = { ...scope, brandId: "brand-2" };
    rememberLastWork(scope, "thread-a", "chat");
    expect(readLastWork({ ...scope, owner: "creator-b" })).toBeNull();
    expect(readLastWork({ ...scope, workspace: "other" })).toBeNull();
    expect(readLastWork(otherBrand)).toBeNull();
    rememberLastWork(otherBrand, "thread-b", "brief");
    expect(readLastWork(scope)).toMatchObject({ threadId: "thread-a", pane: "chat", brandId: null });
    expect(readLastWork(otherBrand)).toMatchObject({ threadId: "thread-b", pane: "brief", brandId: "brand-2" });
  });

  it("rejects a copied or malformed pointer whose scope does not match its key", () => {
    rememberLastWork(scope, "thread-a", "brief");
    const raw = sessionStorage.getItem(lastWorkKey(scope))!;
    const other = { ...scope, owner: "creator-b" };
    sessionStorage.setItem(lastWorkKey(other), raw);
    expect(readLastWork(other)).toBeNull();
    for (const invalid of [
      "{", "null", JSON.stringify({ ...JSON.parse(raw), version: 2 }),
      JSON.stringify({ ...JSON.parse(raw), pane: "settings" }),
      JSON.stringify({ ...JSON.parse(raw), threadId: "../thread" }),
      JSON.stringify({ ...JSON.parse(raw), brandId: "brand-2" }),
    ]) {
      sessionStorage.setItem(lastWorkKey(scope), invalid);
      expect(readLastWork(scope)).toBeNull();
    }
  });

  it("replaces the last pane and only forgets the exact work requested", () => {
    rememberLastWork(scope, "thread-a", "chat");
    rememberLastWork(scope, "thread-a", "brief");
    forgetLastWork(scope, { threadId: "thread-a", pane: "chat" });
    expect(readLastWork(scope)).toMatchObject({ pane: "brief" });
    forgetLastWork(scope, { threadId: "thread-b", pane: "brief" });
    forgetLastWork(scope, { threadId: "thread-a", pane: "brief" });
    expect(readLastWork(scope)).toBeNull();
    rememberLastWork(scope, "thread-a", "chat");
    forgetLastWork(scope);
    expect(readLastWork(scope)).toBeNull();
  });

  it("does nothing without throwing when tab storage is unavailable", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
      removeItem: () => { throw new Error("blocked"); },
    });
    expect(() => rememberLastWork(scope, "thread-a", "brief")).not.toThrow();
    expect(readLastWork(scope)).toBeNull();
    expect(() => forgetLastWork(scope)).not.toThrow();
  });
});

describe("recovering a cached brief from current source permissions", () => {
  const cached: CachedBriefDraft = {
    revision: 2, savedAt: "2026-12-20T00:00:00.000Z",
    sections: [
      { id: "from-source", text: "Private derived text", sourceIds: ["source"] },
      { id: "manual", text: "My own writing", sourceIds: [] },
    ],
  };

  it("keeps an unaffected copy and never changes the stored input", () => {
    const result = recoverBriefDraft(cached.sections, [source], "thread-a");
    expect(result).toEqual({ sections: cached.sections, withheld: 0 });
    expect(result.sections[0]).not.toBe(cached.sections[0]);
    expect(result.sections[0].sourceIds).not.toBe(cached.sections[0].sourceIds);
  });

  it.each([
    ["revoked", [{ ...source, revoked_at: "2026-12-20" }]],
    ["missing", []],
    ["from another thread", [{ ...source, thread_id: "thread-b" }]],
    ["ambiguous", [source, source]],
  ] as [string, StudioSource[]][])("withholds only sections whose source is %s", (_case, sources) => {
    const result = recoverBriefDraft(cached.sections, sources, "thread-a");
    expect(result.sections).toEqual([{ id: "manual", text: "My own writing", sourceIds: [] }]);
    expect(result.withheld).toBe(1);
    expect(JSON.stringify(result)).not.toContain("Private derived text");
  });
});
