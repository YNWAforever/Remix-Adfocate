import { StudioJourney } from "./StudioJourney";
import { Link } from "@tanstack/react-router";
import { Bell, BookOpen, Compass, Gift, Home, IdCard, Lightbulb, ListChecks, Menu, MessageCircle, Plug, Sparkles, Trophy, UserRound, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { LangToggle } from "@/components/LangToggle";
import { StudioLogo, Sprout, useStudioText } from "./StudioPrimitives";

// Grouped so the rail reads as five areas instead of one long list of fourteen links.
export const destinationGroups = [
  ["創作", "Create", [["/creator", "工作室", "Studio", Home], ["/creator/chats", "討論與成果", "Chats & briefs", MessageCircle]]],
  ["任務", "Missions", [["/creator/missions", "找任務", "Find missions", Compass], ["/creator/my-work", "我的任務", "My missions", ListChecks], ["/creator/campaigns", "活動與挑戰", "Challenges", Trophy], ["/creator/match", "品牌配對", "Brand match", Sparkles]]],
  ["獎賞", "Rewards", [["/creator/rewards", "獎賞商店", "Rewards", Gift], ["/creator/wallet", "積分錢包", "Wallet", Wallet]]],
  ["學習與動態", "Learn & updates", [["/creator/academy", "成長學院", "Academy", BookOpen], ["/creator/explore", "探索", "Explore", Lightbulb], ["/creator/news", "最新消息", "News", Bell]]],
  ["帳戶", "Account", [["/creator/passport", "創作者護照", "Passport", IdCard], ["/creator/connections", "已連接帳號", "Connected accounts", Plug], ["/creator/profile", "個人與隱私", "Profile & privacy", UserRound]]],
] as const;
export function StudioShell({ children }: { children: ReactNode }) {
  const tx = useStudioText();
  return <div className="studio"><a className="s-skip" href="#main">{tx("跳至主要內容", "Skip to content")}</a>
    <aside className="s-rail"><StudioLogo /><nav className="s-rail-links" aria-label={tx("主要導覽", "Main navigation")}>{destinationGroups.map(([groupZh, groupEn, links]) => <div className="s-rail-group" key={groupEn} role="group" aria-label={tx(groupZh, groupEn)}><span className="s-rail-label" aria-hidden="true">{tx(groupZh, groupEn)}</span>{links.map(([to, zh, en, Icon]) => <Link key={to} to={to} activeOptions={{ exact: to === "/creator" }}><Icon size={18} aria-hidden/>{tx(zh, en)}</Link>)}</div>)}</nav><div className="s-rail-foot"><Sprout small/><strong>{tx("照自己的節奏成長", "Grow at your own pace")}</strong><p>{tx("休息不會扣積分，回來再繼續。", "Take a break. Your progress stays.")}</p></div></aside>
    <div className="s-app-body"><header className="s-top"><StudioLogo/><span className="s-top-note">{tx("創作者對話工作室 / 一次完成一件好作品", "Creator studio / One good creation at a time")}</span><div className="s-row"><LangToggle/><Link className="s-icon-btn" to="/creator/notifications" aria-label={tx("通知", "Notifications")}><Bell size={19}/></Link><Link className="s-icon-btn" to="/creator/profile" aria-label={tx("個人帳號", "Profile")}><UserRound size={19}/></Link></div></header><main id="main" className="s-content"><StudioJourney />{children}</main></div>
    <nav className="s-bottom" aria-label={tx("手機導覽", "Mobile navigation")}>{[["/creator", "工作室", "Studio", Home], ["/creator/missions", "找任務", "Missions", Compass], ["/creator/my-work", "我的任務", "My work", ListChecks], ["/creator/rewards", "獎賞", "Rewards", Gift], ["/creator/more", "更多", "More", Menu]].map(([to, zh, en, Icon]) => { const I = Icon as typeof Home; return <Link key={String(to)} to={String(to)} activeOptions={{ exact: to === "/creator" }}><I size={21} aria-hidden/><span>{tx(String(zh), String(en))}</span></Link>; })}</nav>
  </div>;
}
