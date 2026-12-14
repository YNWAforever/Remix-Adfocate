import { parseEdit, rewriteWindow } from "./selectionRewrite";
import { splitChoices } from "./conversation";
import type { StudioMessage } from "./types";

const revisionPrefixes = ["請調整上一則回覆，", "Revise the previous reply. Please "] as const;

export const revisionOptions = [
  { key: "short", label: ["精簡一點", "Shorter"], instruction: ["精簡內容", "make it shorter"] },
  { key: "natural", label: ["更口語", "More conversational"], instruction: ["改用口語", "use a conversational tone"] },
  { key: "hook", label: ["加強開場", "Stronger opening"], instruction: ["加強開場", "strengthen the opening"] },
  { key: "question", label: ["用問題收尾", "End with a question"], instruction: ["用問題收尾", "end with a question"] },
] as const;

export type Revision = typeof revisionOptions[number]["key"];
type Localize = (zh: string, en: string) => string;

// Reference the last reply through the existing thread. Never copy model output
// into a new user instruction or treat a one-off tone change as brand memory.
export function revisionInstructions(selected: readonly Revision[], tx: Localize) {
  const parts = selected.map(key => {
    const {instruction} = revisionOptions.find(option => option.key === key)!;
    return tx(instruction[0], instruction[1]);
  });
  const instructions = parts.length > 2 ? parts.slice(0, -1).join(", ") + ", and " + parts.at(-1) : parts.join(" and ");
  return tx(parts.join("、"), instructions);
}

export function revisionRequest(selected: readonly Revision[], tx: Localize, custom = "") {
  const instructions = [revisionInstructions(selected,tx), custom.trim()].filter(Boolean).join(tx("。", ". "));
  return tx(
    `${revisionPrefixes[0]}${instructions}。保留已確認的事實，不要新增產品聲稱或優惠。`,
    `${revisionPrefixes[1]}${instructions}. Keep confirmed facts and add no product claims or offers.`,
  );
}

// Only follow consecutive Refine turns. Stop at unrelated requests, missing
// messages or an A/B question. Never stitch together separate conversations.
export function earlierReplies(messages: readonly StudioMessage[]) {
  const versions: StudioMessage[] = [];
  for (let i = messages.length - 1; i >= 2; i -= 2) {
    const request = messages[i - 1], earlier = messages[i - 2];
    if (messages[i].role !== "assistant" || request.role !== "user" || earlier.role !== "assistant") break;
    const edit = parseEdit(request.content);
    if (edit) {
      if (edit.back >= rewriteWindow) break;
      const source = messages[i-2-edit.back*2];
      const latest = messages[i].content;
      if (source?.role !== "assistant" || !source.content.trim() || edit.end > source.content.length ||
        !latest.startsWith(source.content.slice(0,edit.start)) || !latest.endsWith(source.content.slice(edit.end))) break;
      versions.push(source);
      i -= edit.back * 2;
      continue;
    }
    if (!request.content.split("\n").some(line => revisionPrefixes.some(prefix => line.trimStart().startsWith(prefix)))) break;
    if (!earlier.content.trim() || splitChoices(earlier.content).options.length) break;
    versions.push(earlier);
  }
  return versions.reverse();
}

export const maxBriefSections = 12;

// Textareas count UTF-16 code units. Keep whole characters and preserve the
// exact text across at most 12 editable sections, with no silent truncation.
export function replySections(text: string): string[] | null {
  if (!text.trim() || text.length > maxBriefSections * 3000) return null;
  const sections: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + 3000, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    const part = text.slice(start, end);
    if (sections.length === maxBriefSections || !part.trim()) return null;
    sections.push(part);
    start = end;
  }
  return sections;
}
