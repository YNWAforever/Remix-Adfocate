import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ClipboardCopy, Download, FileText, MessageSquare, RotateCcw } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { CreatorGrowthOverview } from "@/lib/studio/growthCoach";
import { buildSponsorKit, sponsorOutreachPrompt } from "@/lib/studio/sponsorKit";
import { useStudioText } from "./StudioPrimitives";
import "./sponsor-kit.css";

const COPY_STATE = { idle: "idle", copied: "copied", error: "error" } as const;

/** Evidence-bounded Sponsor Kit preview. Production omits it unless the disconnected review enables it. */
export function SponsorKitCapsule({ overview, onAsk }: {
  overview: CreatorGrowthOverview;
  onAsk: (prompt: string) => boolean | void;
}) {
  const tx = useStudioText();
  const { lang } = useI18n();
  const en = lang === "en";
  const locale = en ? "en" : "zh-HK";
  const kit = useMemo(() => buildSponsorKit(overview, locale), [overview, locale]);
  const [open, setOpen] = useState(false);
  const [intro, setIntro] = useState(kit.intro);
  const [edited, setEdited] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">(COPY_STATE.idle);

  useEffect(() => { if (!edited) setIntro(kit.intro); }, [kit.intro, edited]);

  async function copy() {
    if (!intro.trim()) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(intro.trim());
      setCopyState("copied");
    } catch { setCopyState("error"); }
  }
  function reset() { setIntro(kit.intro); setEdited(false); setCopyState("idle"); }
  function askStudio() {
    const prompt = sponsorOutreachPrompt(intro, locale, kit.concerns.map(item => item.label));
    if (!prompt) return;
    const accepted = onAsk(prompt);
    if (accepted !== false) setOpen(false);
  }

  const readyCount = kit.evidence.length - kit.concerns.length;
  const downloadHref = "data:text/plain;charset=utf-8," + encodeURIComponent(intro.trim() + "\n");
  return <div className="cs-kit">
    <button type="button" className="cs-kit-toggle" aria-expanded={open} aria-controls="sponsor-kit-panel" onClick={() => { setOpen(value => !value); setCopyState("idle"); }}>
      <span className="cs-kit-icon" aria-hidden="true"><FileText/></span>
      <span className="cs-kit-summary">
        <small>{tx("品牌合作簡介", "Sponsor kit")}</small>
        <strong>{kit.shareReady ? tx(`${readyCount} 項證明已齊備`, `${readyCount} evidence items ready`) : tx(`草稿 · 已齊備 ${readyCount}/${kit.evidence.length} 項證明`, `Draft · ${readyCount}/${kit.evidence.length} evidence items ready`)}</strong>
      </span>
      <ChevronDown className={open ? "cs-kit-chevron open" : "cs-kit-chevron"} aria-hidden="true"/>
    </button>
    {open && <div id="sponsor-kit-panel" className="cs-kit-body">
      {!kit.shareReady && <p className="cs-kit-warning" role="note">{tx("只係草稿。分享前請先處理未齊備嘅證明。", "Draft only. Resolve the missing or stale evidence before sharing this introduction.")}</p>}
      <label className="cs-kit-edit"><span>{tx("品牌合作簡介文字", "Sponsor introduction")}</span>
        <textarea aria-label={tx("品牌合作簡介文字", "Sponsor introduction")} rows={7} maxLength={1200} value={intro}
          onChange={event => { setIntro(event.target.value); setEdited(true); setCopyState("idle"); }}/>
      </label>
      <div className="cs-kit-meta"><small>{edited ? tx("已修改", "Edited") : tx("根據已核實資料整理", "Drafted from verified facts")}</small><small aria-live="polite">{Array.from(intro).length}/1200</small></div>
      <div className="cs-kit-actions">
        <button type="button" className="cs-kit-primary" disabled={!intro.trim()} onClick={askStudio}><MessageSquare aria-hidden="true"/>{tx("請 Studio 幫我寫合作邀請", "Draft outreach in Studio")}</button>
        <button type="button" className="cs-kit-secondary" disabled={!intro.trim()} onClick={() => void copy()}><ClipboardCopy aria-hidden="true"/>{tx("複製簡介", "Copy introduction")}</button>
        {intro.trim() ? <a className="cs-kit-secondary" href={downloadHref} download="creator-sponsor-introduction.txt"><Download aria-hidden="true"/>{tx("下載文字", "Download text")}</a> : null}
        {edited && <button type="button" className="cs-kit-quiet" onClick={reset}><RotateCcw aria-hidden="true"/>{tx("還原建議", "Reset")}</button>}
      </div>
      {copyState === "copied" && <p className="cs-kit-copied" role="status"><Check aria-hidden="true"/>{tx("已複製簡介", "Introduction copied")}</p>}
      {copyState === "error" && <p className="cs-kit-error" role="alert">{tx("未能複製，請選取文字手動複製。", "Could not copy. Select the text and copy it manually.")}</p>}
      <ul className="cs-kit-evidence" aria-label={tx("證明清單", "Evidence list")}>
        {kit.evidence.map(item => <li key={item.id} data-state={item.state}>
          <span className="cs-kit-mark" aria-hidden="true">{item.state === "ready" ? <Check/> : "!"}</span>
          <span><span className="cs-kit-evidence-title"><strong>{item.label}</strong><small>{item.state === "ready" ? tx("已齊備", "Ready") : item.state === "stale" ? tx("需更新", "Update") : tx("待補", "To add")}</small></span><span className="cs-kit-detail">{item.detail}</span></span>
        </li>)}
      </ul>
      <p className="cs-kit-disclaimer">{kit.disclaimer}</p>
    </div>}
  </div>;
}