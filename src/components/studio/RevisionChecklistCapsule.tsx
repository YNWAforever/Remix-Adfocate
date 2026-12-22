import { useEffect, useId, useMemo, useState } from "react";
import { ChevronDown, ListChecks } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { CreatorGrowthOverview } from "@/lib/studio/growthCoach";
import {
  revisionChecklistDeadlineLabel,
  revisionChecklistGroups,
  revisionChecklistPrompt,
  type RevisionChecklistClient,
} from "@/lib/studio/revisionChecklist";
import { useStudioText } from "./StudioPrimitives";
import "./revision-checklist.css";

/** Disconnected preview capability. Production renders nothing unless an approved checklist client is supplied. */
export function RevisionChecklistCapsule({ overview, client, brandId, onAsk, placement = "home" }: {
  overview: CreatorGrowthOverview;
  client: RevisionChecklistClient;
  brandId: string | null;
  onAsk: (prompt: string) => boolean | void;
  placement?: "home" | "thread";
}) {
  const thread = placement === "thread";
  const tx = useStudioText();
  const { lang } = useI18n();
  const en = lang === "en";
  const locale = en ? "en" : "zh-HK";
  const groups = useMemo(() => revisionChecklistGroups(overview, locale), [overview, locale]);
  const items = useMemo(() => groups.flatMap(group => group.items), [groups]);
  const itemIds = useMemo(() => items.map(item => item.id), [items]);
  const itemKey = useMemo(() => itemIds.join("|"), [itemIds]);
  const panelId = useId();
  const [checked, setChecked] = useState<readonly string[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<"load" | "save" | null>(null);

  useEffect(() => {
    let active = true;
    const current = itemKey ? itemKey.split("|") : [];
    if (!current.length) {
      setChecked([]); setLoading(false); setError(null);
      return () => { active = false; };
    }
    const valid = new Set(current);
    setLoading(true); setError(null);
    void client.read(brandId, current).then(next => {
      if (!active) return;
      setChecked(next.filter(id => valid.has(id)));
      setLoading(false);
    }).catch(() => {
      if (!active) return;
      setChecked([]); setLoading(false); setError("load");
    });
    return () => { active = false; };
  }, [brandId, client, itemKey]);

  async function toggle(id: string, next: boolean) {
    if (busyId) return;
    setBusyId(id); setError(null);
    try {
      const saved = await client.setChecked({ brandId, itemId: id, checked: next });
      const valid = new Set(itemIds);
      setChecked(saved.filter(value => valid.has(value)));
    } catch {
      setError("save");
    } finally {
      setBusyId(null);
    }
  }

  function ask(text: string) {
    const accepted = onAsk(text);
    if (accepted !== false) setOpen(false);
  }

  if (!items.length) return null;
  if (loading) return thread ? null : <div className="cs-chk cs-chk-compact" role="status"><ListChecks aria-hidden="true"/><span>{tx("正在整理審核清單…", "Loading review checklist…")}</span></div>;
  if (error === "load") return <div className="cs-chk cs-chk-compact cs-chk-error" role="alert"><ListChecks aria-hidden="true"/><span>{tx("暫時未能載入審核清單。", "The review checklist is unavailable right now.")}</span></div>;

  const valid = new Set(itemIds);
  const done = checked.filter(id => valid.has(id)).length;
  const total = items.length;
  const allDone = done === total;
  const progress = allDone
    ? tx(`已核對全部 ${total} 項修改`, `All ${total} ${total === 1 ? "change" : "changes"} checked`)
    : tx(`已核對 ${done}/${total} 項修改`, `${done} of ${total} ${total === 1 ? "change" : "changes"} checked`);

  return <div className={thread ? "cs-chk cs-chk-thread" : "cs-chk"}>
    <button type="button" className="cs-chk-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(value => !value)}>
      <span className="cs-chk-icon" aria-hidden="true"><ListChecks/></span>
      <span className="cs-chk-summary">
        <small>{tx("重新提交前核對", "Before you resubmit")}</small>
        <strong aria-live="polite">{progress}</strong>
      </span>
      <ChevronDown className={open ? "cs-chk-chevron open" : "cs-chk-chevron"} aria-hidden="true"/>
    </button>
    {open && <div id={panelId} className="cs-chk-body">
      {groups.map(group => {
        const deadline = revisionChecklistDeadlineLabel(overview.generatedAt, group.responseDeadline, locale);
        const round = en ? `Round ${group.roundNumber}` : `第 ${group.roundNumber} 輪`;
        const headingId = `${panelId}-${group.key}`;
        return <section key={group.key} className="cs-chk-group" aria-labelledby={headingId}>
          <header>
            <h3 id={headingId}>{group.workItemTitle}</h3>
            <small>{round}{deadline ? ` · ${deadline}` : ""}</small>
          </header>
          <ul className="cs-chk-items">
            {group.items.map(item => {
              const isChecked = valid.has(item.id) && checked.includes(item.id);
              return <li key={item.id} className="cs-chk-item" data-checked={isChecked}>
                <label className="cs-chk-label">
                  <input type="checkbox" checked={isChecked} disabled={busyId !== null} onChange={event => void toggle(item.id, event.target.checked)}/>
                  <span className="cs-chk-text">{item.text}</span>
                </label>
                <div className="cs-chk-meta">
                  <span className={item.required ? "cs-chk-required" : "cs-chk-optional"}>{item.required ? tx("必須", "Required") : tx("可選", "Optional")}</span>
                  <button type="button" className="cs-chk-ask" disabled={busyId !== null} onClick={() => ask(revisionChecklistPrompt(item, locale))}>{tx("請 Studio 幫我", "Ask Studio for help")}</button>
                </div>
              </li>;
            })}
          </ul>
        </section>;
      })}
      {error === "save" && <p className="cs-chk-error" role="alert">{tx("未能儲存核對狀態，你嘅勾選未有更改。再試一次。", "Could not save your checklist state. Your check is unchanged, so please try again.")}</p>}
      <p className="cs-chk-note">{tx("只供預覽，唔會代你重新提交。", "Preview only. Resubmitting stays in Missions.")}</p>
    </div>}
  </div>;
}