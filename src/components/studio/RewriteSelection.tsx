import { useEffect, useRef, useState } from "react";
import { PenLine } from "lucide-react";
import { editRequest, validSpan, type Span } from "@/lib/studio/selectionRewrite";
import { StudioDialog } from "./StudioBrandSettings";
import { useI18n } from "@/lib/i18n";
import { useStudioText } from "./StudioPrimitives";
import "./rewrite-selection.css";

function trimmed(text: string, start: number, end: number) {
  const value = text.slice(start, end);
  const span = { start: end - value.trimStart().length, end: start + value.trimEnd().length };
  return validSpan(text, span) ? span : null;
}

// An occurrence in rendered Markdown must have an unambiguous counterpart in
// the saved string. If formatting intervenes, let the creator select the source.
export function selectedSpan(root: Element | null, text: string): Span | null {
  const selection = window.getSelection();
  if (!root || !selection || selection.rangeCount !== 1 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  const visible = root.textContent ?? "";
  const selected = range.toString();
  if (!selected.trim()) return null;
  const prefix = range.cloneRange();
  prefix.selectNodeContents(root);
  prefix.setEnd(range.startContainer, range.startOffset);
  const offset = prefix.toString().length;
  if (visible.slice(offset, offset + selected.length) !== selected) return null;
  if (visible === text) return trimmed(text, offset, offset + selected.length);
  // Count overlapping occurrences as well. Do not guess between repeated phrases.
  let start = -1, i = -1, j = -1;
  do {
    i = visible.indexOf(selected, i + 1);
    j = text.indexOf(selected, j + 1);
    if ((i < 0) !== (j < 0)) return null;
    if (i === offset) start = j;
  } while (i >= 0);
  return start < 0 ? null : trimmed(text, start, start + selected.length);
}

type Props = { text: string; back: number; onRewrite: (request:string) => void };

export function RewriteSelection({ text, back, onRewrite }: Props) {
  const tx = useStudioText();
  const {lang} = useI18n();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open,setOpen] = useState(false);
  const [span,setSpan] = useState<Span | null>(null);
  const [instruction,setInstruction] = useState("");
  const [pending,setPending] = useState(false);
  const [error,setError] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const captured = useRef<Span | null>(null);
  const current = useRef(0);
  useEffect(() => () => { current.current++; }, []);
  // Mobile selection handles and keyboard selection can update independently
  // of React's onSelect. Read the input's own native range.
  useEffect(() => {
    const el = editor.current;
    if (!open || !el) return;
    function update() {
      if (!el || document.activeElement !== el) return;
      const next = trimmed(text,el.selectionStart,el.selectionEnd);
      setSpan(old => old?.start === next?.start && old?.end === next?.end ? old : next);
    }
    el.addEventListener("select",update);
    el.addEventListener("selectionchange",update);
    return () => {
      el.removeEventListener("select",update);
      el.removeEventListener("selectionchange",update);
    };
  }, [open,text]);
  function capture() {
    const root = trigger.current?.closest(".cs-answer")?.querySelector(".cs-markdown");
    return selectedSpan(root ?? null,text);
  }
  function close() {
    current.current++;
    setPending(false);
    setOpen(false);
    trigger.current?.focus({preventScroll:true});
  }
  async function submit() {
    if (!span || !instruction.trim() || pending) return;
    const token = ++current.current;
    setPending(true);
    try {
      const request = await editRequest(text,back,span,instruction,lang === "en");
      if (token !== current.current) return;
      setOpen(false);
      setPending(false);
      onRewrite(request);
    } catch {
      if (token !== current.current) return;
      setError(true);
      setPending(false);
    }
  }
  return <>
    <button ref={trigger} type="button" className="cs-quiet" aria-haspopup="dialog"
      onPointerDown={() => { captured.current = capture(); }}
      onClick={event => {
        const initial = (event.detail ? captured.current : null) ?? capture();
        captured.current = null;
        if (initial) requestAnimationFrame(() => editor.current?.setSelectionRange(initial.start,initial.end));
        setSpan(initial);
        setInstruction("");
        setError(false);
        setOpen(true);
      }}>
      <PenLine aria-hidden="true"/>{tx("局部改寫","Rewrite part")}
    </button>
    {open && <StudioDialog className="cs-rewrite" title={tx("局部改寫","Rewrite part")} onClose={close}>
      <div className="cs-rewrite-body">
        <label>{tx("選取要改寫的文字","Highlight the text to rewrite")}
          <textarea readOnly value={text} rows={5} dir="auto" ref={editor}
            onSelect={event => {
              const el = event.currentTarget;
              if (document.activeElement === el) setSpan(trimmed(text,el.selectionStart,el.selectionEnd));
            }}/>
        </label>
        {span && <blockquote dir="auto">{text.slice(span.start,span.end)}</blockquote>}
        <label>{tx("想怎樣改？","What should change?")}
          <textarea rows={2} maxLength={500} value={instruction} disabled={pending}
            placeholder={tx("例如：保留意思，改用廣東話","For example, make this sound more casual")}
            onChange={event => setInstruction(event.target.value)}/>
        </label>
        <div className="cs-rewrite-presets">
          {[tx("精簡一點","Shorter"),tx("更口語","More conversational"),tx("改成問句","Make it a question")].map(label =>
            <button className="cs-chip" type="button" key={label} aria-pressed={instruction === label}
              disabled={pending} onClick={() => setInstruction(label)}>{label}</button>)}
        </div>
        {error && <p role="alert">{tx("未能準備改寫，請重新選取。","Couldn't prepare the edit. Select the text again.")}</p>}
      </div>
      <footer>
        <button type="button" className="cs-quiet" onClick={close}>{tx("取消","Cancel")}</button>
        <button type="button" className="cs-action cs-primary" disabled={!span || !instruction.trim() || pending}
          onClick={() => void submit()}>{tx("改寫成新版本","Rewrite as new version")}</button>
      </footer>
    </StudioDialog>}
  </>;
}
