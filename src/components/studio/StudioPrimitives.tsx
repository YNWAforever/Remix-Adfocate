import { BadgeCheck, Check, WandSparkles } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { taskProgress } from "@/lib/studio/policy";
import "./studio.css";
import "./adfocate-brand.css";

export function useStudioText() { const { lang } = useI18n(); return (zh: string, en: string) => lang === "en" ? en : zh; }
export function StudioToolButton({ onOpen, disabled }: { onOpen: () => void; disabled: boolean }) {
  const tx = useStudioText();
  return <button type="button" className="cs-quiet cs-compose-tools"
    aria-label={tx("在對話中加入工具", "Add tools to chat")} aria-haspopup="dialog"
    aria-keyshortcuts="Control+/ Meta+/" title={tx("創作工具", "Creative tools") + " (Ctrl+/ · ⌘+/)"}
    disabled={disabled} onClick={onOpen}>
    <WandSparkles aria-hidden="true"/><span>{tx("工具", "Tools")}</span>
  </button>;
}

/** Official adFocate artwork (never retyped). Inside the creator app KOCmax follows as a subordinate typographic lockup (Brand Guideline v1.5 p.22). */
export function StudioLogo({ home = "/creator", product = home !== "/" }: { home?: string; product?: boolean }) { return <Link to={home} className="s-logo" aria-label={product ? "Adfocate KOCmax" : "Adfocate"}><img className="s-logo-img" src="/brand/adfocate-logo-color.png" alt="" width={124} height={32}/>{product && <span className="s-kocmax" aria-hidden>KOC<b>max</b></span>}</Link>; }
// Brand Guideline v1.5 allows one motif: the Adfocate ring and disc. It replaces the old sprout mascot.
export function Sprout({ small = false }: { small?: boolean }) { return <svg className={`s-mascot a-motif${small ? " small" : ""}`} viewBox="0 0 140 140" aria-hidden="true"><circle cx="58" cy="76" r="44" fill="none" stroke="#8CC63F" strokeWidth="9"/><circle cx="92" cy="50" r="30" fill="#EC008C"/></svg>; }
export function StudioError({ children, onRetry }: { children?: ReactNode; onRetry?: () => void }) { const tx = useStudioText(); return <div role="alert" className="s-error">{children ?? tx("暫時讀取不到資料，已保存的內容不受影響。", "We could not load this. Saved work is safe.")}{onRetry && <button className="s-btn" onClick={onRetry}>{tx("再試一次", "Try again")}</button>}</div>; }
export function StudioLoginRequired({ context = "studio" }: { context?: "studio" | "connections" } = {}) {
  const tx = useStudioText();
  return <StudioError>
    <h1>{tx("請重新登入，再繼續創作", "Sign in again to continue creating")}</h1>
    <p>{context === "connections" ? tx("目前無法確認登入狀態，帳號資料與操作已隱藏。同步、撤權或清除結果須在重新登入後核對。", "We could not verify your session, so account details and controls are hidden. Check sync, revocation or deletion outcomes after signing in again.") : tx("目前無法確認登入狀態，私人討論已隱藏。未保存的內容不會自動提交。", "We could not verify your session, so private chats are hidden. Unsaved work will not be submitted automatically.")}</p>
    <Link to="/creator/login" className="s-btn">{tx("前往登入", "Go to sign in")}</Link>
  </StudioError>;
}
export function StudioProgress({ state, reward }: { state: string; reward?: string | null }) {
  const tx = useStudioText(), progress = taskProgress(state, reward ?? null);
  return <section className="s-card s-stack" aria-label={tx("任務進度", "Mission progress")}><div className="s-between"><h3>{tx("每一步，都算數", "Every step counts")}</h3><span className="s-tag">{tx("原任務記錄", "Mission record")}</span></div>
    <ol className="s-progress">{[tx("整理與提交", "Draft & submit"), tx("審核作品", "Review"), tx("獲准發佈", "Publish approval"), tx("提交證明", "Proof"), tx("核實成果", "Verified"), tx("等待結算", "Pending reward"), tx("獎勵入帳", "Credited")].map((label, i) => <li key={label} className={i <= progress.step ? "done" : ""}><span aria-hidden>{i < progress.step ? <Check size={13}/> : i + 1}</span>{label}</li>)}</ol>
    {progress.earned ? <div role="status" className="s-achievement"><BadgeCheck size={18} aria-hidden/> <strong>{tx("成果獲核實！", "Your work is verified!")}</strong><p>{tx("獎勵已記入原有帳本。你完成了這一站。", "Your reward is recorded in the original ledger.")}</p></div> : <small>{tx("通過發佈不等於完成或入帳。獎勵以核實及結算記錄為準。", "Publish approval is not completion or credit. Rewards follow verified settlement.")}</small>}
  </section>;
}
