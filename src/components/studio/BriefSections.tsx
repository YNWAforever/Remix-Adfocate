import { Fragment, useLayoutEffect, useRef } from "react";
import { ArrowDown, ArrowUp, LockKeyhole, Paperclip, Plus, Trash2, Undo2 } from "lucide-react";
import type { StudioSection, StudioSource } from "@/lib/studio/types";
import { maxBriefSections as maxSections } from "@/lib/studio/revision";
import { useStudioText } from "./StudioPrimitives";
import "./brief-sections.css";

export type RemovedSection = { section: StudioSection; index: number; revision: number };

export function BriefSections({ sections, sources, threadId, revision, removed, onChange, locked, canSave, onSave }: {
  sections: StudioSection[];
  sources: StudioSource[];
  threadId: string;
  revision: number;
  removed: RemovedSection | null;
  onChange: (next: StudioSection[], removed: RemovedSection | null) => void;
  locked: boolean;
  canSave: boolean;
  onSave: () => void;
}) {
  const tx = useStudioText();
  const focus = useRef<string | null>(null);
  const undo = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!focus.current) return;
    const target = focus.current === "undo" ? undo.current : document.getElementById(focus.current);
    focus.current = null;
    target?.focus();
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

  const undoRow = restorable && <div className="cs-section-undo" role="status">
    <span>{tx(`已移除段落 ${restorable.index + 1}`, `Section ${restorable.index + 1} removed`)}</span>
    <button type="button" ref={undo} className="cs-quiet" disabled={locked || sections.length >= maxSections}
      onClick={() => restore(restorable)}><Undo2 aria-hidden="true"/>{tx("復原移除", "Undo removal")}</button>
  </div>;

  return <>
    {sections.map((section, i) => {
      const number = i + 1;
      const field = "brief-" + section.id;
      const up = tx(`上移段落 ${number}`, `Move section ${number} up`);
      const down = tx(`下移段落 ${number}`, `Move section ${number} down`);
      const discard = tx(`移除段落 ${number}`, `Remove section ${number}`);
      return <Fragment key={section.id}>
        {restorable?.index === i && undoRow}
        <div className="s-brief-section">
          <div className="cs-section-tools">
            <label htmlFor={field}>{tx("段落", "Section")} {number}</label>
            <button type="button" className="cs-icon" title={up} aria-label={up}
              disabled={locked || !i} onClick={() => move(i, -1)}><ArrowUp/></button>
            <button type="button" className="cs-icon" title={down} aria-label={down}
              disabled={locked || number === sections.length} onClick={() => move(i, 1)}><ArrowDown/></button>
            <button type="button" className="cs-icon cs-section-remove" title={discard} aria-label={discard}
              disabled={locked} onClick={() => remove(i)}><Trash2/></button>
          </div>
          <textarea id={field} maxLength={3000} value={section.text} readOnly={locked}
            onChange={event => onChange(sections.map(s => s.id === section.id ? {...s, text:event.target.value} : s), restorable)}/>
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
      <button type="button" className="s-btn s-primary"
        disabled={!canSave || !sections.length || sections.some(s => !s.text.trim())} onClick={onSave}>
        <LockKeyhole size={15}/>{tx("保存私人簡報", "Save private brief")}
      </button>
    </div>
  </>;
}
