import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, ClipboardCopy, Copy, Paperclip, Plus, Sparkles, Trash2, Undo2 } from "lucide-react";
import type { StudioSection, StudioSource } from "@/lib/studio/types";
import { maxBriefSections as maxSections } from "@/lib/studio/revision";
import { sectionLimit } from "@/lib/studio/draftEdit";
import type { Span } from "@/lib/studio/selectionRewrite";
import { DraftEdit, draftSpan } from "./DraftEdit";
import { missingBrandTerms } from "@/lib/studio/brandProtection";
import { useStudioText } from "./StudioPrimitives";
import "./brief-sections.css";

export type RemovedSection = { section: StudioSection; index: number; revision: number };
export type AcceptedDraftEdit = {
  section: StudioSection;
  original: string;
  span: Span;
  threadId: string;
  revision: number;
};

export function BriefSections({ sections, sources, threadId, revision, removed, acceptedEdit, brandTerms, editedIds, onChange, locked, canEdit, onLoginRequired }: {
  sections: StudioSection[];
  sources: StudioSource[];
  threadId: string;
  revision: number;
  removed: RemovedSection | null;
  acceptedEdit: AcceptedDraftEdit | null;
  brandTerms: string[];
  editedIds: ReadonlySet<string>;
  onChange: (next: StudioSection[], removed: RemovedSection | null, edit?: AcceptedDraftEdit | null) => void;
  locked: boolean;
  canEdit: boolean;
  onLoginRequired: () => void;
}) {
  const tx = useStudioText();
  const focus = useRef<string | null>(null);
  const undo = useRef<HTMLButtonElement>(null);
  const [editing,setEditing]=useState<{
    section:StudioSection; threadId:string; revision:number; initial:Span | null;
  } | null>(null);
  const [copied,setCopied]=useState<string | null>(null);
  const highlight = useRef<Span | null>(null);
  const eligible = (section:StudioSection) => canEdit && !locked && !!section.text.trim() &&
    section.sourceIds.every(id=>sources.some(s=>s.id===id && s.thread_id===threadId && !s.integration && !s.revoked_at));
  const activeEdit = editing && editing.threadId===threadId && editing.revision===revision &&
    sections.includes(editing.section) && eligible(editing.section) ? editing : null;
  useEffect(()=>{
    if (editing && !activeEdit) setEditing(null);
  },[editing,activeEdit]);
  useEffect(()=>{
    if (!copied) return;
    const timer=window.setTimeout(()=>setCopied(null),1600);
    return ()=>window.clearTimeout(timer);
  },[copied]);
  useLayoutEffect(() => {
    if (!focus.current) return;
    const target = focus.current === "undo" ? undo.current : document.getElementById(focus.current);
    focus.current = null;
    target?.focus();
    if (highlight.current && target instanceof HTMLTextAreaElement) {
      target.setSelectionRange(highlight.current.start,highlight.current.end);
    }
    highlight.current=null;
  }, [sections]);

  // Recheck source access at render time. Undo must never resurrect revoked text.
  function canRestore(item: RemovedSection) {
    return item.revision === revision && !sections.some(section => section.id === item.section.id) &&
      item.section.sourceIds.every(id => {
        const matches = sources.filter(source => source.id === id);
        return matches.length === 1 && matches[0].thread_id === threadId && !matches[0].revoked_at;
      });
  }
  const restorable = removed && canRestore(removed) ? removed : null;
  const undoableEdit = acceptedEdit && acceptedEdit.threadId === threadId &&
    acceptedEdit.revision === revision && sections.includes(acceptedEdit.section) &&
    eligible(acceptedEdit.section) ? acceptedEdit : null;
  function startEdit(section:StudioSection) {
    const field=document.getElementById("brief-"+section.id);
    if (!(field instanceof HTMLTextAreaElement) || !eligible(section)) return;
    setEditing({section,threadId,revision,initial:draftSpan(section.text,field.selectionStart,field.selectionEnd)});
  }
  function accept(span:Span,replacement:string) {
    if (!activeEdit || !replacement.trim()) return;
    const section=activeEdit.section;
    const text=section.text.slice(0,span.start)+replacement+section.text.slice(span.end);
    if (text.length>sectionLimit || missingBrandTerms(section.text,text,brandTerms).length) return;
    setEditing(null);
    focus.current="brief-"+section.id;
    highlight.current={start:span.start,end:span.start+replacement.length};
    const edited = {...section, text};
    onChange(sections.map(item => item === section ? edited : item), restorable,
      {section: edited, original: section.text, span, threadId, revision});
  }
  function undoEdit() {
    if (!undoableEdit) return;
    const {section, original, span} = undoableEdit;
    focus.current = "brief-" + section.id;
    highlight.current = span;
    onChange(sections.map(item => item === section ? {...item, text: original} : item), restorable, null);
  }
  function move(index: number, direction: -1 | 1) {
    const next = sections.slice();
    const [section] = next.splice(index, 1);
    next.splice(index + direction, 0, section);
    focus.current = "brief-" + section.id;
    onChange(next, restorable);
  }
  function remove(index: number) {
    focus.current = "undo";
    onChange(sections.filter((_, i) => i !== index), { section: sections[index], index, revision });
  }
  function restore(item: RemovedSection) {
    if (locked || !canRestore(item) || sections.length >= maxSections) return;
    const next = sections.slice();
    next.splice(item.index, 0, item.section);
    focus.current = "brief-" + item.section.id;
    onChange(next, null);
  }
  function add() {
    const section = {id: crypto.randomUUID(), text: "", sourceIds: []};
    focus.current = "brief-" + section.id;
    onChange([...sections, section], restorable);
  }
  function duplicate(index: number) {
    if (locked || sections.length >= maxSections) return;
    const copy = {...sections[index], id: crypto.randomUUID()};
    const next = sections.slice();
    next.splice(index + 1, 0, copy);
    focus.current = "brief-" + copy.id;
    onChange(next, restorable);
  }
  async function copySection(section: StudioSection) {
    try {
      await navigator.clipboard.writeText(section.text);
      setCopied(section.id);
    } catch {
      setCopied(null);
    }
  }

  const undoRow = restorable && <div className="cs-section-undo" role="status">
    <span>{tx(`已移除段落 ${restorable.index + 1}`, `Section ${restorable.index + 1} removed`)}</span>
    <button type="button" ref={undo} className="cs-quiet" disabled={locked || sections.length >= maxSections}
      onClick={() => restore(restorable)}><Undo2 aria-hidden="true"/>{tx("復原移除", "Undo removal")}</button>
  </div>;

  return <>
    {activeEdit && <DraftEdit text={activeEdit.section.text} threadId={threadId} revision={revision}
      initial={activeEdit.initial} brandTerms={brandTerms} onClose={()=>setEditing(null)} onAccept={accept} onLoginRequired={onLoginRequired}/>}
    {sections.map((section, i) => {
      const number = i + 1;
      const field = "brief-" + section.id;
      const up = tx(`上移段落 ${number}`, `Move section ${number} up`);
      const down = tx(`下移段落 ${number}`, `Move section ${number} down`);
      const copyLabel = tx(`複製段落 ${number}`, `Duplicate section ${number}`);
      const clipboardLabel = tx(`複製段落 ${number} 文字`, `Copy section ${number} text`);
      const discard = tx(`移除段落 ${number}`, `Remove section ${number}`);
      return <Fragment key={section.id}>
        {restorable?.index === i && undoRow}
        <div className="s-brief-section">
          <div className="cs-section-tools">
            <span className="cs-section-head">
              <label htmlFor={field}>{tx("段落", "Section")} {number}</label>
              <small className="cs-section-count" aria-label={tx(`${section.text.length} 個字，上限 ${sectionLimit}`, `${section.text.length} characters, limit ${sectionLimit}`)}>
                {section.text.length} / {sectionLimit}
              </small>
            </span>
            {editedIds.has(section.id) && <span className="cs-section-edited">{tx("未保存變更","Unsaved change")}</span>}
            <button type="button" className="cs-quiet cs-draft-trigger" disabled={!eligible(section)}
              aria-haspopup="dialog" aria-label={tx(`AI 編輯段落 ${number}`,`AI edit section ${number}`)}
              onClick={()=>startEdit(section)}>
              <Sparkles aria-hidden="true"/>{tx("AI 編輯","AI edit")}
            </button>
            <button type="button" className="cs-icon" title={up} aria-label={up}
              disabled={locked || !i} onClick={() => move(i, -1)}><ArrowUp/></button>
            <button type="button" className="cs-icon" title={down} aria-label={down}
              disabled={locked || number === sections.length} onClick={() => move(i, 1)}><ArrowDown/></button>
            <button type="button" className="cs-icon" title={copyLabel} aria-label={copyLabel}
              disabled={locked || sections.length >= maxSections} onClick={() => duplicate(i)}><Copy size={15}/></button>
            <button type="button" className="cs-icon" title={clipboardLabel} aria-label={clipboardLabel}
              disabled={!section.text.trim()} onClick={() => void copySection(section)}>
              {copied === section.id ? <Check size={15}/> : <ClipboardCopy size={15}/>}
            </button>
            <button type="button" className="cs-icon cs-section-remove" title={discard} aria-label={discard}
              disabled={locked} onClick={() => remove(i)}><Trash2/></button>
          </div>
          <textarea id={field} maxLength={sectionLimit} value={section.text} readOnly={locked}
            onChange={event => onChange(sections.map(s => s.id === section.id ? {...s, text:event.target.value} : s), restorable)}/>
          {undoableEdit?.section === section && <div className="s-row">
            <button type="button" className="cs-quiet" onClick={undoEdit}>
              <Undo2 aria-hidden="true"/>{tx("復原 AI 修改", "Undo AI edit")}
            </button>
          </div>}
          <div className="s-row">
            {section.sourceIds.length ? section.sourceIds.map(id =>
              <span className="s-tag ghost" key={id}><Paperclip size={13} aria-hidden/>
                {sources.find(s => s.id === id)?.title ?? tx("來源未提供", "Source unavailable")}
              </span>) : <small>{tx("創作者自訂內容／構思，並非已驗證數據", "Creator-authored idea, not verified data")}</small>}
          </div>
        </div>
      </Fragment>;
    })}
    {restorable && restorable.index >= sections.length && undoRow}
    <div className="s-safe-actions">
      <button type="button" className="s-btn" disabled={locked || sections.length >= maxSections} onClick={add}>
        <Plus size={16} aria-hidden/>{tx("加入自己的構思", "Add my own idea")}
      </button>
    </div>
  </>;
}
