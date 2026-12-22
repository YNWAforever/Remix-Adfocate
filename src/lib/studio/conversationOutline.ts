import { parseEdit, visibleRequest } from "./selectionRewrite";
import type { StudioMessage } from "./types";

export const CONVERSATION_OUTLINE_EXCERPT = 96;

export type ConversationOutlineItem = Readonly<{
  id: string;
  number: number;
  excerpt: string;
}>;

function oneLine(value: string): string {
  let out = "";
  for (const char of value.normalize("NFC")) {
    const code = char.codePointAt(0) ?? 0;
    out += code <= 0x1f || code === 0x7f ? " " : char;
  }
  return out.replace(/\s+/g, " ").trim();
}

/** Saved creator turns only, in conversation order. Internal selection rewrites are omitted. */
export function conversationOutline(messages: readonly StudioMessage[]): ConversationOutlineItem[] {
  const items: ConversationOutlineItem[] = [];
  for (const message of messages) {
    if (message.role !== "user" || parseEdit(message.content)) continue;
    const text = oneLine(visibleRequest(message.content));
    if (!text) continue;
    const characters = Array.from(text);
    const excerpt = characters.slice(0, CONVERSATION_OUTLINE_EXCERPT).join("")
      + (characters.length > CONVERSATION_OUTLINE_EXCERPT ? "…" : "");
    items.push({ id: message.id, number: items.length + 1, excerpt });
  }
  return items;
}
