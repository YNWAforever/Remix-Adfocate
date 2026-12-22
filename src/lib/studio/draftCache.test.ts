import { beforeEach, describe, expect, it } from "vitest";
import {
  briefDraftKey,
  clearBriefDraft,
  clearComposerDraft,
  composerDraftKey,
  readBriefDraft,
  readCachedBriefDraft,
  readComposerDraft,
  writeBriefDraft,
  writeComposerDraft,
} from "./draftCache";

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

  it("reads a well-formed older draft without authorizing it for the current revision", () => {
    const key = briefDraftKey("space", "owner", "thread");
    writeBriefDraft(key, 1, [{ id: "a", text: "Earlier draft", sourceIds: [] }]);
    expect(readCachedBriefDraft(key)).toMatchObject({ revision: 1, sections: [{ id: "a", text: "Earlier draft" }] });
    expect(readBriefDraft(key, 2)).toBeUndefined();
    for (const invalid of [
      { revision: 1.5, sections: [{ id: "a", text: "x", sourceIds: [] }] },
      { revision: -1, sections: [{ id: "a", text: "x", sourceIds: [] }] },
      { revision: 1, sections: [{ id: "a", text: "one", sourceIds: [] }, { id: "a", text: "two", sourceIds: [] }] },
    ]) {
      sessionStorage.setItem(key, JSON.stringify(invalid));
      expect(readCachedBriefDraft(key)).toBeUndefined();
    }
  });
});

describe("composer draft autosave", () => {
  beforeEach(() => sessionStorage.clear());

  it("round-trips an unsent note within the composer limit and clears it explicitly", () => {
    const key = composerDraftKey("space", "owner", "thread");
    const note = "  保留這段未送出的想法\n第二行  ";
    writeComposerDraft(key, note);
    expect(readComposerDraft(key)).toBe(note);
    clearComposerDraft(key);
    expect(readComposerDraft(key)).toBeUndefined();
  });

  it("keeps notes isolated by workspace, owner and thread", () => {
    const first = composerDraftKey("space", "owner-a", "thread-a");
    const second = composerDraftKey("space", "owner-b", "thread-a");
    const third = composerDraftKey("other", "owner-a", "thread-a");
    writeComposerDraft(first, "Owner A note");
    expect(readComposerDraft(first)).toBe("Owner A note");
    expect(readComposerDraft(second)).toBeUndefined();
    expect(readComposerDraft(third)).toBeUndefined();
  });

  it("rejects empty, whitespace-only and oversized stored notes", () => {
    const key = composerDraftKey("space", "owner", "thread");
    writeComposerDraft(key, "Keep this");
    writeComposerDraft(key, "   ");
    expect(readComposerDraft(key)).toBeUndefined();
    writeComposerDraft(key, "x".repeat(4001));
    expect(readComposerDraft(key)).toBeUndefined();
    sessionStorage.setItem(key, "x".repeat(4001));
    expect(readComposerDraft(key)).toBeUndefined();
  });
});
