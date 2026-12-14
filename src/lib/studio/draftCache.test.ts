import { beforeEach, describe, expect, it } from "vitest";
import { briefDraftKey, clearBriefDraft, readBriefDraft, writeBriefDraft } from "./draftCache";

describe("brief draft autosave", () => {
  beforeEach(() => sessionStorage.clear());

  it("round-trips a valid draft for the matching revision", () => {
    const key = briefDraftKey("space", "owner", "thread");
    writeBriefDraft(key, 2, [{ id: "a", text: "Hello", sourceIds: [] }]);
    expect(readBriefDraft(key, 2)?.sections).toEqual([{ id: "a", text: "Hello", sourceIds: [] }]);
    clearBriefDraft(key);
    expect(readBriefDraft(key, 2)).toBeUndefined();
  });

  it("rejects a stale revision so an older draft cannot overwrite newer work", () => {
    const key = briefDraftKey("space", "owner", "thread");
    writeBriefDraft(key, 2, [{ id: "a", text: "Hello", sourceIds: [] }]);
    expect(readBriefDraft(key, 3)).toBeUndefined();
  });

  it("rejects oversized sections or malformed JSON", () => {
    const key = briefDraftKey("space", "owner", "thread");
    sessionStorage.setItem(key, JSON.stringify({ revision: 2, sections: [{ id: "a", text: "x".repeat(3001), sourceIds: [] }], savedAt: "" }));
    expect(readBriefDraft(key, 2)).toBeUndefined();
    sessionStorage.setItem(key, "{");
    expect(readBriefDraft(key, 2)).toBeUndefined();
  });
});
