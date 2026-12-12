import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Bell, ChevronDown, ChevronLeft, ChevronRight, History, LayoutGrid, LockKeyhole, Menu, MessageSquare, PanelLeft, Plus, Settings2, SquarePen, Store, Trophy, UserRound } from "lucide-react";
import { LangToggle } from "@/components/LangToggle";
import type { StudioBrand } from "@/lib/studio/brand";
import type { StudioThread } from "@/lib/studio/types";
import { StudioLogo, useStudioText } from "./StudioPrimitives";
import { destinationGroups } from "./StudioShell";
import { StudioDialog } from "./StudioBrandSettings";
import { StudioHome } from "./StudioHome";
import { useStudioReview } from "@/lib/studio/review";
import "./conversation.css";

type Props = {
  children: ReactNode;
  brands: StudioBrand[]; activeBrand?: StudioBrand; brandId: string | null;
  brandError: boolean; onSettings: (create: boolean) => void; onBrand: (id: string | null) => void;
  thread?: StudioThread; threads?: StudioThread[]; page: number; hasNext: boolean;
  onPage: (page: number) => void; onRetry?: () => void;
};

export function StudioFrame({ children, brands, activeBrand, brandId, brandError, onSettings, onBrand, thread, threads, page, hasNext, onPage, onRetry }: Props) {
  const tx = useStudioText();
  const review = useStudioReview();
  const [collapsed, setCollapsed] = useState(false);
  const hasBrands = brands.length > 0;
  const [panel, setPanel] = useState<"menu" | "progress" | "history" | null>(null);
  const brandName = (b: StudioBrand) => b.profile.name || tx("我的品牌", "My brand");
  const search = brandId ? { brand: brandId } : {};
  const sidebar = <>
    <Link className="cs-new" to="/creator" search={search} onClick={() => setPanel(null)}><Plus/>{tx("新對話", "New chat")}</Link>
    <div className="cs-recents"><History/>{tx("最近對話", "Recent chats")}</div>
    <nav className="cs-history" aria-label={tx("歷史討論串", "Chat history")}>
      {onRetry ? <button className="cs-quiet" onClick={onRetry}>{tx("重新載入對話", "Reload chats")}</button>
        : !threads ? <small role="status">{tx("載入中…", "Loading…")}</small>
        : !threads.length ? <small>{tx("暫時沒有對話", "No chats yet")}</small>
        : threads.map(item => <Link key={item.id} to="/creator" search={{ c: item.id }} onClick={() => setPanel(null)}
            title={item.title} data-current={thread?.id === item.id} activeOptions={{ exact: true }}>
            <MessageSquare/><span>{item.title}</span>
          </Link>)}
      {(page > 0 || hasNext) && <div className="cs-pages">
        <button className="cs-icon" disabled={page === 0} aria-label={tx("上一頁", "Previous")} onClick={() => onPage(page-1)}><ChevronLeft/></button>
        <span>{page+1}</span>
        <button className="cs-icon" disabled={!hasNext} aria-label={tx("更早的討論", "Older chats")} onClick={() => onPage(page+1)}><ChevronRight/></button>
      </div>}
    </nav>
    <footer>
      {!review && <>
        <button onClick={() => setPanel("progress")}><Trophy/>{tx("我的進度與獎賞", "Progress & rewards")}</button>
        <button onClick={() => setPanel("menu")}><LayoutGrid/>{tx("所有功能", "All features")}</button>
      </>}
      {hasBrands && <button onClick={() => { setPanel(null); onSettings(false); }} disabled={!activeBrand && !brandError}>
        <Settings2/>{tx("設定 · 我的品牌", "Settings · My brand")}</button>}
    </footer>
  </>;
  return <div className="cs-frame" data-collapsed={collapsed}>
    <a className="s-skip" href="#main">{tx("跳至主要內容", "Skip to content")}</a>
    {!collapsed && <aside className="cs-rail">
      <div className="cs-logo"><StudioLogo/><button className="cs-icon" aria-label={tx("收起側欄", "Collapse sidebar")} onClick={() => setCollapsed(true)}><PanelLeft/></button></div>
      {sidebar}
    </aside>}
    <div className="cs-space">
      <header className="cs-header">
        <button className="cs-icon cs-mobile" aria-label={tx("開啟選單", "Open menu")} onClick={() => setPanel("history")}><Menu/></button>
        {collapsed && <button className="cs-icon cs-desktop" aria-label={tx("展開側欄", "Open sidebar")} onClick={() => setCollapsed(false)}><PanelLeft/></button>}
        {hasBrands ? <label className="cs-brand">
          <Store/><span>{activeBrand ? brandName(activeBrand) : tx("品牌", "Brand")}</span><ChevronDown/>
          <select aria-label={tx("目前品牌", "Current brand")} value={brandId ?? ""} disabled={!activeBrand}
            onChange={event => {
              const id = event.target.value;
              if (id === "create") onSettings(true);
              else onBrand(id || null);
            }}>
            {brands.map(b => <option key={b.id ?? "default"} value={b.id ?? ""}>{brandName(b)}</option>)}
            <option value="create">{tx("＋ 新增品牌…", "+ Add brand…")}</option>
          </select>
        </label> : <span className="cs-brand">{tx("工作室", "Studio")}</span>}
        <span className="cs-separator">/</span>
        <div className="cs-title">{thread ? <h1 title={thread.title}>{thread.title}</h1> : tx("新對話", "New chat")}</div>
        <div className="cs-account">
          <Link className={`cs-icon ${collapsed ? "" : "cs-mobile"}`} to="/creator" search={search} aria-label={tx("新對話", "New chat")}><SquarePen/></Link>
          {hasBrands && <button className="cs-icon" aria-label={tx("設定", "Settings")} disabled={!activeBrand && !brandError} onClick={() => onSettings(false)}><Settings2/></button>}
          <LangToggle className="cs-lang"/>
          {!review && <>
            <Link className="cs-icon cs-desktop" to="/creator/notifications" aria-label={tx("通知", "Notifications")}><Bell/></Link>
            <Link className="cs-icon cs-profile cs-desktop" to="/creator/profile" aria-label={tx("個人帳號", "Profile")}><UserRound/></Link>
          </>}
        </div>
      </header>
      <main id="main" className="cs-main">{children}</main>
      <div className="cs-private">{review
        ? tx("工作室預覽 · 示例回覆，重新整理後重設", "Studio preview · Sample replies, resets on refresh")
        : <><LockKeyhole/>{tx("私人對話，分享前會先請你確認", "Private chat. You decide what to share.")}</>}</div>
    </div>
    {panel && <StudioDialog className={`cs-${panel}-dialog`} title={panel === "menu" ? tx("所有功能", "All features")
      : panel === "progress" ? tx("我的進度與獎賞", "Progress & rewards") : tx("工作室", "Studio")} onClose={() => setPanel(null)}>
      {panel === "history" ? <aside className="cs-drawer">{sidebar}</aside> :
        panel === "progress" ? <StudioHome progressOnly/> :
        <nav className="cs-destinations">
          {destinationGroups.slice(1).map(([zh, en, links]) => <div key={en}><h3>{tx(zh,en)}</h3>
            {links.map(([to, title, english, Icon]) => <Link to={to} key={to}><Icon/>{tx(title,english)}</Link>)}
          </div>)}
          <Link to="/creator/notifications"><Bell/>{tx("通知", "Notifications")}</Link>
        </nav>}
    </StudioDialog>}
  </div>;
}
