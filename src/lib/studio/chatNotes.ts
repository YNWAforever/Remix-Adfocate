export type StudioChatNote = {
  id: string;
  text: string;
};

export const CHAT_NOTE_LIMIT = 4000;
export const CHAT_NOTES_MAX = 20;
const PREFIX = "studio.chatNotes.";

export function chatNotesKey(workspace: string, owner: string, threadId: string) {
  return `${PREFIX}${workspace}.${owner}.${threadId}`;
}

function validNote(value: unknown): value is StudioChatNote {
  if (!value || typeof value !== "object") return false;
  const note = value as Record<string, unknown>;
  return typeof note.id === "string" && note.id.length > 0 && note.id.length <= 100
    && typeof note.text === "string" && note.text.length <= CHAT_NOTE_LIMIT;
}

/** Tab-scoped private notes. They never outlive the tab or cross owner or thread scope. */
export function readChatNotes(key: string): StudioChatNote[] {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length > CHAT_NOTES_MAX || !parsed.every(validNote)) return [];
    const seen = new Set<string>();
    const notes: StudioChatNote[] = [];
    for (const note of parsed) {
      if (seen.has(note.id)) return [];
      seen.add(note.id);
      if (note.text.trim()) notes.push({ id: note.id, text: note.text });
    }
    return notes;
  } catch { return []; }
}

export function writeChatNotes(key: string, notes: readonly StudioChatNote[]) {
  try {
    const saved = notes
      .filter(note => note.text.trim())
      .slice(0, CHAT_NOTES_MAX)
      .map(note => ({ id: note.id.slice(0, 100), text: note.text.slice(0, CHAT_NOTE_LIMIT) }));
    if (saved.length) sessionStorage.setItem(key, JSON.stringify(saved));
    else sessionStorage.removeItem(key);
  } catch { /* tab storage may be unavailable */ }
}
