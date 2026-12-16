import { beforeEach, describe, expect, it } from "vitest";
import {
  CHAT_NOTE_LIMIT,
  CHAT_NOTES_MAX,
  chatNotesKey,
  readChatNotes,
  writeChatNotes,
} from "./chatNotes";

beforeEach(() => sessionStorage.clear());

describe("Studio chat notes cache", () => {
  it("keeps notes scoped to workspace, owner and thread and drops blank notes", () => {
    const key = chatNotesKey("workspace", "creator", "thread");
    writeChatNotes(key, [
      { id: "a", text: " Keep this line " },
      { id: "b", text: "   " },
    ]);
    expect(readChatNotes(key)).toEqual([{ id: "a", text: " Keep this line " }]);
    expect(readChatNotes(chatNotesKey("workspace", "other", "thread"))).toEqual([]);
    writeChatNotes(key, []);
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  it("rejects corrupt, duplicate and oversized cached notes", () => {
    const key = chatNotesKey("workspace", "creator", "thread");
    sessionStorage.setItem(key, "not json");
    expect(readChatNotes(key)).toEqual([]);
    sessionStorage.setItem(key, JSON.stringify([{ id: "a", text: "One" }, { id: "a", text: "Two" }]));
    expect(readChatNotes(key)).toEqual([]);
    sessionStorage.setItem(key, JSON.stringify(Array.from({ length: CHAT_NOTES_MAX + 1 }, (_, index) => ({
      id: String(index), text: "Note",
    }))));
    expect(readChatNotes(key)).toEqual([]);
    sessionStorage.setItem(key, JSON.stringify([{ id: "a", text: "x".repeat(CHAT_NOTE_LIMIT + 1) }]));
    expect(readChatNotes(key)).toEqual([]);
  });
});
