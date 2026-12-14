import { Library, Paperclip } from "lucide-react";
import type { StudioBrief, StudioSource } from "@/lib/studio/types";
import { compareBriefSections, inspectSavedBrief } from "@/lib/studio/savedOutputs";
import { useStudioText } from "./StudioPrimitives";

export function SavedOutputCards({ threadId, briefs, sources, disabledReason, onCopy, notice }: {
  threadId: string; briefs: StudioBrief[]; sources: StudioSource[];
  notice?: string; disabledReason?: string; onCopy: (briefId: string) => void;
}) {
  const tx = useStudioText();
  const latest = Math.max(...briefs.map(b => b.version));
  return <section className="s-card s-stack s-saved-outputs" aria-label={tx("已保存成果", "Saved outputs")}>
    <h3 className="s-icon-title"><Library size={18} aria-hidden/>{tx("已保存成果", "Saved outputs")}</h3>
    <small>{notice ?? tx("這裡顯示最近 20 個版本及 100 則訊息；完整記錄可從個人頁匯出。", "Showing the latest 20 versions and 100 messages. Export your full record from your profile.")}</small>
    {disabledReason && <p className="s-note">{disabledReason}</p>}
    {!briefs.length && <p className="s-muted">{tx("保存後會在這裡找到成果。", "Saved briefs will appear here.")}</p>}
    {briefs.map(brief => {
      const inspected = inspectSavedBrief(brief, threadId, sources);
      const previous = briefs.find(item => item.version === brief.version - 1);
      const previousInspected = previous ? inspectSavedBrief(previous, threadId, sources) : undefined;
      const comparison = previous && previousInspected ? compareBriefSections(previous.sections, brief.sections) : undefined;
      const sourceIds = [...new Set(brief.sections.flatMap(s => s.sourceIds))];
      const unavailable = tx("來源不可用，相關內容已隱藏。", "Source unavailable; related content is hidden.");
      const date = new Date(brief.created_at);
      return <article className="s-saved-output s-stack" key={brief.id}>
        <div className="s-between"><strong>Brief v{brief.version}</strong><span className="s-tag">{tx("私人", "Private")}</span></div>
        {brief.version === latest && <span className="s-tag mint">{tx("最新版本", "Latest version")}</span>}
        <small>{Number.isNaN(date.getTime()) ? tx("保存時間未提供", "Save time unavailable") : `${new Intl.DateTimeFormat("zh-HK", {dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Hong_Kong"}).format(date)} HKT`}</small>
        <p className="s-saved-snippet">{inspected.sections[0]?.text?.slice(0,100) ?? unavailable}</p>
        <small>{sourceIds.length ? tx(`引用 ${sourceIds.length} 項來源`, `${sourceIds.length} sources cited`) : tx("創作者自訂構思", "Creator-authored idea")}</small>
        <details><summary>{tx(`預覽簡報 v${brief.version}`, `Preview Brief v${brief.version}`)}</summary>
          {inspected.sections.map((section,index) => <div className="s-stack" key={`${section.id}:${index}`}>
            <p className="s-saved-text">{section.text ?? unavailable}</p>
            {section.text !== null && section.sourceIds.map(id => <span key={id} className="s-tag ghost"><Paperclip size={13} aria-hidden/> {sources.find(s=>s.id===id)?.title} · {sources.find(s=>s.id===id)?.shareable ? tx("已聲明有分享權", "Sharing rights declared") : tx("只限私人整理", "Private use only")}</span>)}
          </div>)}
        </details>
        {comparison && previous && <details className="s-saved-diff">
          <summary>{tx(`比較 v${previous.version} 與 v${brief.version}`, `Compare v${previous.version} with v${brief.version}`)}</summary>
          {comparison.identical
            ? <p className="s-muted">{tx("兩個版本內容相同。", "No content changes between these versions.")}</p>
            : <>
              <small>{[
                comparison.added.length && tx(`新增 ${comparison.added.length} 段`, `${comparison.added.length} added`),
                comparison.removed.length && tx(`移除 ${comparison.removed.length} 段`, `${comparison.removed.length} removed`),
                comparison.changed.length && tx(`修改 ${comparison.changed.length} 段`, `${comparison.changed.length} changed`),
                comparison.moved.length && tx(`移動 ${comparison.moved.length} 段`, `${comparison.moved.length} moved`),
              ].filter(Boolean).join(" · ")}</small>
              {comparison.changed.map(({ before, after }) => <div className="s-stack" key={after.id}>
                <strong>{tx("已修改", "Changed")}</strong>
                <del className="s-saved-text">{previousInspected!.sections.find(section => section.id === before.id)?.text ?? tx("來源不可用，相關內容已隱藏。", "Source unavailable; related content is hidden.")}</del>
                <ins className="s-saved-text">{inspected.sections.find(section => section.id === after.id)?.text ?? ""}</ins>
              </div>)}
              {comparison.added.map(section => <div className="s-stack" key={section.id}>
                <strong>{tx("新增", "Added")}</strong>
                <p className="s-saved-text">{inspected.sections.find(item => item.id === section.id)?.text ?? tx("來源不可用，相關內容已隱藏。", "Source unavailable; related content is hidden.")}</p>
              </div>)}
              {comparison.removed.map(section => <div className="s-stack" key={section.id}>
                <strong>{tx("移除", "Removed")}</strong>
                <del className="s-saved-text">{previousInspected!.sections.find(item => item.id === section.id)?.text ?? tx("來源不可用，相關內容已隱藏。", "Source unavailable; related content is hidden.")}</del>
              </div>)}
            </>}
        </details>}
        {!inspected.copyable && <small>{tx("來源或版本不可用，暫不能複製。", "Source or version unavailable; copying is disabled.")}</small>}
        <button data-copy-brief={brief.id} className="s-btn s-lime-btn" aria-label={tx(`複製簡報 v${brief.version} 成新草稿`, `Copy Brief v${brief.version} to a new draft`)} disabled={Boolean(disabledReason) || !inspected.copyable} onClick={()=>onCopy(brief.id)}>{tx("複製成新草稿", "Copy to a new draft")}</button>
      </article>;
    })}
  </section>;
}
