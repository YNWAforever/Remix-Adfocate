import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BadgeCheck, Check, Clapperboard, Coins, MessageCircle, Paperclip, ShieldCheck, Target } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { LangToggle } from "@/components/LangToggle";
import { PUBLIC_MISSION_PREVIEW } from "@/lib/features";
import { resolveWorkspace } from "@/lib/workspace";
import type { PublicMission } from "@/lib/studio/types";
import { StudioLogo, useStudioText } from "./StudioPrimitives";
import { AdfocateFooter } from "./AdfocateHome";

export function useSignedIn() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let live = true;
    void supabase.auth.getSession().then(({ data }) => { if (live) setSignedIn(Boolean(data.session)); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  return signedIn;
}

export function StudioPublicShell({ children }: { children: ReactNode }) {
  const tx = useStudioText();
  const signedIn = useSignedIn();
  // Shown in the menu only on mobile, where the header hides these direct links.
  const primary = [["/brands","品牌合作","For brands"],["/creators","創作者","For creators"],["/contact","聯絡我們","Contact"]] as const;
  const more = [["/earn","獎勵方式","Rewards"],["/packages","合作方案","Packages"],["/stories","創作故事","Stories"],["/playbooks","成長指南","Playbooks"],["/brand","品牌入口","Brand workspace"]] as const;
  return <div className="studio a-site"><a href="#main" className="s-skip">{tx("跳至主要內容", "Skip to content")}</a>
    <div className="a-site-header"><header className="s-public-header"><StudioLogo home="/" product={false}/>
      <nav className="s-public-links" aria-label={tx("網站導覽", "Website navigation")}>
        <Link to="/brands">{tx("品牌合作", "For brands")}</Link><Link to="/creators">{tx("創作者", "For creators")}</Link><Link to="/contact">{tx("聯絡我們", "Contact")}</Link>
        <details className="s-public-menu"><summary>{tx("更多", "More")}</summary><nav aria-label={tx("更多網站頁面", "More pages")}>{primary.map(([to,zh,en])=><Link key={to} to={to} className="a-menu-primary" onClick={e=>e.currentTarget.closest("details")?.removeAttribute("open")}>{tx(zh,en)}</Link>)}{more.map(([to,zh,en])=><Link key={to} to={to} onClick={e=>e.currentTarget.closest("details")?.removeAttribute("open")}>{tx(zh,en)}</Link>)}</nav></details>
        <LangToggle/>{signedIn ? <Link to="/login" className="s-btn s-primary">{tx("進入工作室", "Open studio")}</Link> : <Link to="/login" className="s-btn s-primary">{tx("登入", "Sign in")}</Link>}
      </nav></header></div>
    <main id="main">{children}</main><AdfocateFooter/></div>;
}
export function StudioPublicHome({ audience = "creator" }: { audience?: "creator" | "brand" }) {
  const tx = useStudioText(), brand = audience === "brand";
  const preview = useQuery({ queryKey: ["public-mission-preview", resolveWorkspace()], enabled: PUBLIC_MISSION_PREVIEW,
    queryFn: async () => { const response = await fetch(`/api/public/missions?workspace=${encodeURIComponent(resolveWorkspace())}`); if (!response.ok) throw new Error("preview_unavailable"); return response.json() as Promise<{ missions: PublicMission[] }>; } });
  return <div className="s-public-main"><section className="s-hero"><div><span className="s-tag">{brand ? tx("品牌合作", "For brands") : tx("KOCmax 創作者工作室", "KOCmax creator studio")}</span><h1>{brand ? tx("讓好內容，遇上對的創作者。", "Bring your brand to the right creators.") : <>{tx("你的下一個靈感，", "Your next idea,")}<br/><em>{tx("值得被看見。", "deserves to be seen.")}</em></>}</h1><p>{brand ? tx("清楚的任務、可核對的內容、逐步審核的成果。讓每次合作都有依據。", "Clear missions, reviewable content and verified outcomes for each collaboration.") : tx("選任務、聊靈感、完成好作品。每一份核實成果，都讓你離下一份獎賞近一點。", "Pick a mission, explore an idea and create good work. Every verified result brings your next reward closer.")}</p><div className="s-row" style={{ marginTop: 26 }}><Link className="s-btn s-primary" to={brand ? "/brand" : "/creator/login"} search={brand ? {} : { mode: "signup", next: "/creator" }}>{brand ? tx("進入品牌工作區", "Brand workspace") : tx("開始我的創作旅程", "Start creating")}<ArrowRight size={17}/></Link><a className="s-btn" href="#missions">{tx("先看看任務", "Explore missions")}</a></div><div className="s-row" style={{ marginTop: 20 }}><ShieldCheck size={17}/><small>{tx("不用先連接社交帳號 · 自己決定分享內容", "No social connection required · You choose what to share")}</small></div></div><div className="s-hero-art" aria-label={tx("工作室流程示意", "Studio journey illustration")}><div className="s-card s-stack"><span className="s-eyebrow">{tx("創作者任務", "Creator mission")}</span><h2>{tx("把一個真實體驗，", "Turn a real experience")}<br/>{tx("拍成你的故事。", "into your story.")}</h2><div className="s-row"><span className="s-tag peach"><Clapperboard size={13} aria-hidden/> {tx("內容創作", "Creation")}</span><span className="s-tag mint">{tx("獎勵按任務合約", "Mission-based rewards")}</span></div><div className="s-rule"/><div className="s-row"><Check size={17}/>{tx("附上證據，再安心提交", "Add evidence, then submit with confidence")}</div><small>{tx("流程示意，並非真實任務或收益承諾。", "Journey illustration, not a real mission or earnings promise.")}</small></div><div className="s-ask"><MessageCircle size={16} aria-hidden/> {tx("「幫我整理第一份拍攝簡報！」", '“Help me plan my first shooting brief!”')}</div></div></section>
    <section aria-label={tx("如何開始", "How it works")}><span className="s-eyebrow">{tx("如何開始", "How it works")}</span><h2 style={{ marginTop: 10 }}>{tx("不用先學會介面，先說出你的想法。", "Start with an idea. We will take it one step at a time.")}</h2><div className="s-steps">{([["01",MessageCircle,"選任務，聊一聊","Pick a mission and chat","用一張任務卡開始。時間、難度和獎勵都清楚。","Start from a task card with clear effort and reward."],["02",Paperclip,"留下有依據的作品","Make evidence-backed work","查看來源，另存簡報，再選擇要提交的內容。","Check sources, save a brief and choose what to submit."],["03",BadgeCheck,"核實後，收下獎勵","Earn after verification","通過原有審核及結算，積分才成為可用獎勵。","Points become available after review and settlement."]] as const).map(([n,Icon,zh,en,detail,detailEn]) => <article className="s-card s-stack" key={n}><span className="s-step-number">STEP {n} <Icon size={14} aria-hidden/></span><h3>{tx(zh,en)}</h3><p className="s-muted">{tx(detail,detailEn)}</p></article>)}</div></section>
    <section id="missions" className="s-stack"><div className="s-between"><div><span className="s-eyebrow">{tx("公開任務", "Open missions")}</span><h2>{tx("從一件你喜歡的事開始", "Start with something you enjoy")}</h2></div><span className="s-tag">{tx("公開任務預覽", "Public mission preview")}</span></div><div className="s-grid">{preview.data?.missions.map(m => <article className="s-task" key={m.slug}><div className="s-task-icon" aria-hidden><Target size={20}/></div><h3>{m.title}</h3><div className="s-row"><span className="s-tag mint"><Coins size={13} aria-hidden/> {m.points} {tx("積分", "points")}</span><span className="s-tag ghost">{m.level}</span></div><small>{tx("實際資格與要求以任務詳情為準；核實後發獎。", "Check full eligibility and requirements. Rewards follow verification.")}</small><Link to="/creator/login" search={{ mode:"signup", next:`/creator/missions/${m.slug}` }} className="s-btn">{tx("查看並參加", "View & join")}<ArrowRight size={15}/></Link></article>)}</div>{(!preview.data?.missions.length || !PUBLIC_MISSION_PREVIEW) && <div className="s-empty"><h3>{tx("下一個任務正在準備中", "The next mission is on its way")}</h3><p>{tx("公開任務由品牌另行開放。你可以先了解創作流程。", "Brands choose which missions to preview publicly. Explore the journey meanwhile.")}</p>{preview.isError && <small>{tx("暫時無法讀取公開任務，稍後可再試。", "Public previews are temporarily unavailable.")}</small>}</div>}</section>
    <section className="s-card lilac s-between" style={{ marginTop: 42 }}><div className="s-stack"><h2>{tx("按自己的節奏，也能慢慢發光。", "Grow at your own pace.")}</h2><p>{tx("沒有連續登入懲罰。沒有付費抽寶箱。你的成果和分享，由你決定。", "No streak penalties. No paid loot boxes. You control your work and sharing.")}</p><div><Link to="/creator/login" search={{ mode:"signup", next:"/creator" }} className="s-btn s-primary">{tx("一起開始", "Let's begin")}</Link></div></div></section>
  </div>;
}
