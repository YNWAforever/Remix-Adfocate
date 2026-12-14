// Only a reference and the creator's instruction travel as a user turn. The
// server resolves the text against its own authorized conversation history.
export const rewriteWindow = 12;
export type Span = { start: number; end: number };
type Mode = "selection" | "regenerate";
type Target = Span & { mode: Mode; back: number; digest: string; instruction: string };
const marker = /\n\[studio-edit:1:(\d{1,2}):(\d{1,4}):(\d{1,4}):([0-9a-f]{64})\]$/;
const labels = ["改寫選取內容 · ", "Rewrite selection · "];
const regenerateLabels = ["重新生成 · ", "Regenerate reply · "];

export function parseEdit(value: string): Target | undefined {
  const label = [...labels,...regenerateLabels].find(prefix => value.startsWith(prefix));
  const match = label && marker.exec(value);
  if (!match) return;
  const instruction = value.slice(label.length, match.index).trim();
  if (!instruction || instruction.length > 500) return;
  const mode = regenerateLabels.includes(label) ? "regenerate" : "selection";
  return { mode, back: Number(match[1]), start: Number(match[2]), end: Number(match[3]), digest:match[4], instruction };
}

export function visibleRequest(value: string) {
  return parseEdit(value) ? value.replace(marker, "") : value;
}

export function validSpan(text: string, {start, end}: Span) {
  const boundary = (i:number) => !/[\uDC00-\uDFFF]/.test(text.charAt(i));
  return start >= 0 && end <= text.length && start < end && boundary(start) && boundary(end)
    && text.slice(start,end).trim().length > 0;
}

async function fingerprint(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function editRequest(text: string, back: number, span: Span, instruction: string, english: boolean, mode: Mode = "selection") {
  if (!validSpan(text,span) || !Number.isInteger(back) || back < 0 || back >= rewriteWindow
    || !instruction.trim() || instruction.length > 500 || text.length > 6000) throw new Error("Invalid selection");
  if (mode === "regenerate" && (span.start !== 0 || span.end !== text.length || back !== 0)) throw new Error("Invalid full reply");
  return (mode === "regenerate" ? regenerateLabels : labels)[english ? 1 : 0] + instruction.trim() + "\n[studio-edit:1:" +
    [back,span.start,span.end,await fingerprint(text)].join(":") + "]";
}

export async function resolveEdit(history: readonly {role:string;content:string}[], target: Target) {
  if (target.back >= rewriteWindow) return;
  const original = history.at(-1 - target.back * 2);
  if (original?.role !== "assistant" || original.content.length > 6000 || !validSpan(original.content,target)
    || await fingerprint(original.content) !== target.digest) return;
  const {start,end} = target;
  if (target.mode === "regenerate" && (target.back || start || end !== original.content.length)) return;
  return {before:original.content.slice(0,start), passage:original.content.slice(start,end), after:original.content.slice(end)};
}

export function applyEdit(source: {before:string;passage:string;after:string}, replacement:string) {
  const fragment = replacement.trim();
  if (!fragment) return;
  // A provider can return an entire revised reply despite the fragment prompt.
  // Never insert the unchanged surroundings twice.
  if ((source.before.length || source.after.length) && replacement.startsWith(source.before)
    && replacement.endsWith(source.after) && replacement.length > source.before.length + source.after.length) {
    return replacement.length <= 6000 ? replacement : undefined;
  }
  const result = source.before + fragment + source.after;
  if (result.length > 6000) return;
  return result;
}
