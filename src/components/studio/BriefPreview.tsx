import { Paperclip, Pencil } from "lucide-react";
import type { StudioSection, StudioSource } from "@/lib/studio/types";
import { useStudioText } from "./StudioPrimitives";
import "./brief-preview.css";

export function BriefPreview({ sections, sources, onEdit }: {
  sections: StudioSection[];
  sources: StudioSource[];
  onEdit: () => void;
}) {
  const tx = useStudioText();
  return <article className="cs-brief-preview" aria-label={tx("簡報預覽", "Brief preview")}>
    {!sections.length && <div className="cs-brief-preview-empty">
      <p>{tx("還沒有可預覽的段落。", "There are no sections to preview yet.")}</p>
      <button type="button" className="s-btn" onClick={onEdit}>
        <Pencil size={16} aria-hidden="true"/>{tx("開始編輯", "Start editing")}
      </button>
    </div>}
    {sections.map((section, index) => {
      const text = section.text.trim();
      return <section className="s-brief-section cs-brief-preview-section" key={section.id}>
        <h3>{tx("段落", "Section")} {index + 1}</h3>
        {text
          ? <p className="cs-brief-preview-text">{text}</p>
          : <p className="cs-brief-preview-placeholder">{tx("尚未填寫內容。", "This section is still empty.")}</p>}
        {section.sourceIds.length > 0 && <div className="cs-brief-preview-sources">
          {section.sourceIds.map(id => <span className="s-tag ghost" key={id}>
            <Paperclip size={13} aria-hidden="true"/>
            {sources.find(source => source.id === id)?.title ?? tx("來源未提供", "Source unavailable")}
          </span>)}
        </div>}
      </section>;
    })}
  </article>;
}
