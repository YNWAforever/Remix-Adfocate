import { describe, expect, it } from "vitest";
import type { StudioMessage } from "./types";
import { CONVERSATION_OUTLINE_EXCERPT, conversationOutline } from "./conversationOutline";
import { editRequest, parseEdit } from "./selectionRewrite";

const message = (id: string, role: StudioMessage["role"], content: string): StudioMessage => ({
  id,
  role,
  content,
  created_at: "2026-12-16T00:00:00.000Z",
});

describe("Studio conversation outline", () => {
  it("lists only non-empty creator messages in order and omits generated rewrite requests", async () => {
    const source = "Original answer";
    const rewrite = await editRequest(source, 0, { start: 0, end: source.length }, "改短", false);
    expect(parseEdit(rewrite)).toBeDefined();
    const items = conversationOutline([
      message("u1", "user", "幫我寫開張貼文。"),
      message("a1", "assistant", "建議方向："),
      message("rewrite", "user", rewrite),
      message("blank", "user", " \n\t "),
      message("u2", "user", "  改成\n  三十秒短片腳本。 "),
    ]);
    expect(items).toEqual([
      { id: "u1", number: 1, excerpt: "幫我寫開張貼文。" },
      { id: "u2", number: 2, excerpt: "改成 三十秒短片腳本。" },
    ]);
    expect(JSON.stringify(items)).not.toContain("studio-edit");
  });

  it("bounds excerpts by Unicode characters and marks truncation", () => {
    const text = "🎬".repeat(CONVERSATION_OUTLINE_EXCERPT + 4);
    const [item] = conversationOutline([message("long", "user", text)]);
    expect(Array.from(item.excerpt)).toHaveLength(CONVERSATION_OUTLINE_EXCERPT + 1);
    expect(item.excerpt.endsWith("…")).toBe(true);
  });
});
