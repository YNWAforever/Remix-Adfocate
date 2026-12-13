import { useState } from "react";
import {
  ArrowRight, Check, ChevronRight, ImagePlus, ListChecks, MessageSquarePlus,
  PenLine, Plus, Search, TrendingUp, X, type LucideIcon,
} from "lucide-react";
import { GROWTH_SKILLS, type GrowthSkillId } from "@/lib/creatorGrowth/skillManifest";
import { STUDIO_TEMPLATES } from "@/lib/studio/templates";
import { useStudioText } from "./StudioPrimitives";
import type { StudioInsert } from "./studioActions";

type TextSkill = Exclude<GrowthSkillId, "image_diagnosis">;
type Tool = {
  id: string;
  title: [string, string];
  prompt: [string, string];
  icon: LucideIcon;
};
const growth: Record<TextSkill, Pick<Tool, "prompt" | "icon">> = {
  post_review: {
    icon: TrendingUp,
    prompt: ["幫我檢討這篇貼文，先問我有哪些成效數據。", "Review my post. Ask what metrics I have first."],
  },
  next_caption: {
    icon: PenLine,
    prompt: ["幫我把描述整理成一篇貼文，保留我的語氣。", "Turn my description into a caption in my own voice."],
  },
  next_growth_step: {
    icon: ArrowRight,
    prompt: ["根據已確認的檢討，安排下一步可以實行的成長行動。", "Turn the confirmed review into one practical next step."],
  },
};
const skills = GROWTH_SKILLS.flatMap<Tool>(skill => skill.id === "image_diagnosis" ? [] : [{
  id: skill.id,
  title: [skill.titleZh, skill.id === "post_review" ? "Review post metrics" : skill.titleEn],
  ...growth[skill.id],
}]);
const image = GROWTH_SKILLS.find(skill => skill.id === "image_diagnosis");

export function StudioTools({ onInsert, onImages, onSelectionChange }: {
  onInsert: (item: StudioInsert) => boolean;
  onImages: () => void;
  onSelectionChange: () => void;
}) {
  const tx = useStudioText();
  const [query, setQuery] = useState("");
  // null keeps the original one-click workflow. Selections are local to this panel.
  const [picks, setPicks] = useState<Tool[] | null>(null);
  const search = query.trim().toLowerCase();
  const matches = (labels: string[]) => labels.some(label => label.toLowerCase().includes(search));
  const visible = (tool: Tool) => matches([...tool.title, ...tool.prompt]);
  const filteredSkills = skills.filter(visible);
  const templates = STUDIO_TEMPLATES.filter(visible);
  const showImage = !picks && image && matches([image.titleZh, image.titleEn, image.summaryZh, image.summaryEn]);

  function change(next: Tool[] | null) {
    setPicks(next);
    onSelectionChange();
  }

  function row(tool: Tool) {
    const order = picks?.findIndex(pick => pick.id === tool.id) ?? -1;
    const selected = order >= 0;
    return <button type="button" key={tool.id} className="hub-row" aria-pressed={picks ? selected : undefined}
      onClick={() => {
        if (!picks) onInsert({ text: tx(...tool.prompt) });
        else change(selected ? picks.filter(item => item.id !== tool.id) : [...picks, tool]);
      }}>
      <tool.icon aria-hidden="true"/>
      <span>{tx(...tool.title)}</span>
      {!picks ? <MessageSquarePlus aria-hidden="true"/> : selected
        ? <b className="hub-tool-number" aria-hidden="true">{order + 1}</b> : <Plus aria-hidden="true"/>}
    </button>;
  }

  return <>
    <div className="hub-tool-controls">
      <label className="hub-search">
        <Search aria-hidden="true"/>
        <input type="search" aria-label={tx("搜尋創作工具", "Search creative tools")}
          placeholder={tx("搜尋工具或提問", "Search tools or prompts")}
          value={query} onChange={event => setQuery(event.target.value)}/>
      </label>
      <button type="button" className="cs-action" aria-pressed={picks !== null}
        onClick={() => change(picks ? null : [])}>
        <ListChecks aria-hidden="true"/>{tx("多選", "Combine")}
      </button>
    </div>
    <div className="hub-body hub-tool-list">
      {showImage && <button type="button" className="hub-row" onClick={onImages}>
        <ImagePlus aria-hidden="true"/><span>{tx(image.titleZh, image.titleEn)}</span><ChevronRight aria-hidden="true"/>
      </button>}
      {filteredSkills.map(row)}
      {templates.length > 0 && <h3>{tx("提問靈感", "Prompt ideas")}</h3>}
      {templates.map(row)}
      {!showImage && !filteredSkills.length && !templates.length && <p className="hub-empty" role="status">
        {tx("沒有符合的工具", "No matching tools")}
      </p>}
    </div>
    {picks && <footer className="hub-tool-footer">
      {picks.length > 0 && <ol aria-label={tx("已選提問", "Selected prompts")}>
        {picks.map((tool, index) => <li key={tool.id}>
          <button type="button" className="cs-chip" aria-label={tx("移除" + tool.title[0], "Remove " + tool.title[1])}
            onClick={() => change(picks.filter(item => item.id !== tool.id))}>
            <b>{index + 1}</b>{tx(...tool.title)}<X aria-hidden="true"/>
          </button>
        </li>)}
      </ol>}
      <div>
        <button type="button" className="cs-quiet" disabled={!picks.length}
          onClick={() => change([])}>{tx("清除選擇", "Clear selection")}</button>
        <button type="button" className="cs-action cs-primary" disabled={!picks.length}
          onClick={() => onInsert({text: picks.map(tool => tx(...tool.prompt)).join("\n")})}>
          <Check aria-hidden="true"/>{tx("加入草稿", "Add to draft")} ({picks.length})
        </button>
      </div>
    </footer>}
  </>;
}
