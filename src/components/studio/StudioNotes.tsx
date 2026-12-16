import { useEffect, useState } from "react";
import { MessageSquarePlus, Plus, Trash2, Undo2 } from "lucide-react";
import {
  CHAT_NOTE_LIMIT,
  CHAT_NOTES_MAX,
  type StudioChatNote,
} from "@/lib/studio/chatNotes";
import { CopyReply } from "./StudioReplyComparison";
import { useStudioText } from "./StudioPrimitives";
import "./chat-notes.css";

export function StudioNotes({ notes, onChange, onInsert, canInsert }: {
  notes: readonly StudioChatNote[];
  onChange: (notes: StudioChatNote[]) => void;
  onInsert: (text: string) => boolean;
  canInsert: boolean;
}) {
  const tx = useStudioText();
  const [focusId, setFocusId] = useState<string | null>(null);
  const [removed, setRemoved] = useState<{ note: StudioChatNote; index: number } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!focusId) return;
    document.getElementById(`studio-chat-note-${focusId}`)?.focus();
    setFocusId(null);
  }, [focusId, notes]);

  function add() {
    if (notes.length >= CHAT_NOTES_MAX) return;
    const note = { id: crypto.randomUUID(), text: "" };
    setError("");
    setRemoved(null);
    setFocusId(note.id);
    onChange([...notes, note]);
  }
  function update(id: string, text: string) {
    setError("");
    onChange(notes.map(note => note.id === id ? { ...note, text } : note));
  }
  function remove(index: number) {
    const note = notes[index];
    if (!note) return;
    setError("");
    setRemoved({ note, index });
    onChange(notes.filter((_, noteIndex) => noteIndex !== index));
  }
  function undo() {
    if (!removed) return;
    const next = notes.slice();
    next.splice(Math.min(removed.index, next.length), 0, removed.note);
    onChange(next);
    setFocusId(removed.note.id);
    setRemoved(null);
  }
  function insert(note: StudioChatNote) {
    if (!canInsert || !note.text.trim()) return;
    if (onInsert(note.text.trim())) setError("");
    else setError(tx("未能加入：草稿可能已滿或仍在送出。筆記已保留。", "Couldn't add it. The message may be full or still sending. Your note is kept."));
  }

  return <section className="cs-chat-notes" aria-labelledby="studio-chat-notes-title">
    <header className="cs-notes-head">
      <div>
        <h2 id="studio-chat-notes-title">{tx("對話筆記", "Chat notes")}</h2>
        <small>{tx("只存放於此分頁，可加入對話再修改。", "Saved only in this tab. Add a note to your message to edit it.")}</small>
      </div>
      <button type="button" className="s-btn" onClick={add} disabled={notes.length >= CHAT_NOTES_MAX}>
        <Plus aria-hidden="true"/>{tx("新增筆記", "Add note")}
      </button>
    </header>
    {removed && <div className="cs-notes-undo" role="status">
      <span>{tx("已移除一則筆記。", "One note removed.")}</span>
      <button type="button" className="cs-quiet" onClick={undo}><Undo2 aria-hidden="true"/>{tx("復原", "Undo")}</button>
    </div>}
    {error && <p className="cs-notes-error" role="alert">{error}</p>}
    {notes.length === 0
      ? <p className="cs-empty cs-notes-empty">{tx("把想保留的句子放在這裏。", "Keep useful sentences here.")}</p>
      : <ol className="cs-notes-list">
          {notes.map((note, index) => <li className="cs-chat-note" key={note.id}>
            <label htmlFor={`studio-chat-note-${note.id}`}>{tx(`筆記 ${index + 1}`, `Note ${index + 1}`)}</label>
            <textarea id={`studio-chat-note-${note.id}`} rows={3} maxLength={CHAT_NOTE_LIMIT} value={note.text}
              onChange={event => update(note.id, event.target.value)}/>
            <footer>
              <button type="button" className="s-btn s-primary" disabled={!canInsert || !note.text.trim()} onClick={() => insert(note)}>
                <MessageSquarePlus aria-hidden="true"/>{tx("加入對話", "Add to message")}
              </button>
              <CopyReply text={note.text} label={tx("複製筆記", "Copy note")}/>
              <button type="button" className="cs-quiet cs-note-remove" onClick={() => remove(index)}>
                <Trash2 aria-hidden="true"/>{tx("移除", "Remove")}
              </button>
            </footer>
          </li>)}
        </ol>}
  </section>;
}
