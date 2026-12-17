import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check } from "lucide-react";
import { StudioDialog } from "./StudioBrandSettings";
import { useStudioText } from "./StudioPrimitives";
import "./chat-title.css";

export const STUDIO_THREAD_TITLE_MAX = 72;

export function threadTitleProblem(title: string): "empty" | "long" | "control" | null {
  if (!title) return "empty";
  const characters = Array.from(title);
  if (characters.length > STUDIO_THREAD_TITLE_MAX) return "long";
  if (characters.some(character => character.charCodeAt(0) < 32)) return "control";
  return null;
}

export function StudioChatTitleDialog({ title, onSave, onClose }: {
  title: string;
  onSave: (title: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const tx = useStudioText();
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(title);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (!saving && error) field.current?.focus();
  }, [saving, error]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const next = draft.trim();
    const problem = threadTitleProblem(next);
    if (problem) {
      setError(problem === "empty"
        ? tx("請輸入對話標題。", "Enter a title for this chat.")
        : problem === "long"
          ? tx(`標題最多可有 ${STUDIO_THREAD_TITLE_MAX} 個字元。`, `Titles can have up to ${STUDIO_THREAD_TITLE_MAX} characters.`)
          : tx("標題不可包含控制字元。", "Titles cannot contain control characters."));
      field.current?.focus();
      return;
    }
    if (next === title) {
      onClose();
      return;
    }
    setError("");
    setSaving(true);
    const saved = await onSave(next).catch(() => false);
    if (!saved) {
      setSaving(false);
      setError(tx("未能儲存新標題，原標題仍保留。", "Couldn't save the new title. The previous title is kept."));
      return;
    }
    onClose();
  }
  const errorId = `${id}-error`;
  return <StudioDialog className="cs-chat-title-dialog" title={tx("重新命名對話", "Rename chat")} onClose={onClose} closeDisabled={saving}>
    <form onSubmit={submit} aria-busy={saving || undefined}>
      <div className="cs-fields">
        <label htmlFor={`${id}-title`}>{tx("對話標題", "Chat title")}
          <input ref={field} id={`${id}-title`} value={draft} disabled={saving}
            autoComplete="off" aria-invalid={!!error || undefined} aria-describedby={error ? errorId : undefined}
            onChange={event => {
              setDraft(event.target.value);
              if (error) setError("");
            }}/>
        </label>
      </div>
      {error && <p id={errorId} role="alert">{error}</p>}
      <footer>
        <button type="button" className="cs-action" disabled={saving} onClick={onClose}>{tx("取消", "Cancel")}</button>
        <button type="submit" className="cs-action cs-primary" disabled={saving}>
          <Check aria-hidden="true"/>{saving ? tx("儲存中…", "Saving…") : tx("儲存標題", "Save title")}
        </button>
      </footer>
    </form>
  </StudioDialog>;
}
