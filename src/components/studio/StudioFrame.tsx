import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Bell, ChevronDown, ChevronLeft, ChevronRight, Coins, Compass, FolderOpen, Gift, History, LayoutGrid, List as ListIcon, ListChecks, LockKeyhole, Menu, MessageCircle, MessageSquarePlus, PanelLeft, Pencil, Plus, Search, Settings2, Sparkles, SquarePen, Store, UserRound } from "lucide-react";
import { LangToggle } from "@/components/LangToggle";
import { ApiError } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { progressToNext, LEVELS, levelIndex } from "@/lib/levels";
import { useBalance, useMyMissions, useUnreadCount, type Me } from "@/lib/queries/kocmax";
import type { StudioBrand } from "@/lib/studio/brand";
import type { StudioThread } from "@/lib/studio/types";
import { useStudioReview } from "@/lib/studio/review";
import { StudioLogo, useStudioText } from "./StudioPrimitives";
import { destinationGroups } from "./StudioShell";
import { StudioDialog } from "./StudioBrandSettings";
import { StudioChatTitleDialog } from "./StudioChatTitleDialog";
import { GrowthImageWorkspaceEntry } from "./GrowthImageWorkspaceEntry";
import { activeWork, StudioMissions, StudioWork, StudioLibrary, StudioRewards, StudioInbox } from "./StudioPanels";
import { StudioTools } from "./StudioTools";
import { StudioActions, type StudioComposer, type StudioPanel, type StudioInsert } from "./studioActions";
import "./conversation.css";
import "./studio-panels.css";

type Props = {
  children: ReactNode; me?: Me; onLoginRequired: () => void;
  brands: StudioBrand[]; activeBrand?: StudioBrand; brandId: string | null;
  brandError: boolean; onSettings: (create: boolean) => void; onBrand: (id: string | null) => void;
  thread?: StudioThread; threads?: StudioThread[]; page: number; hasNext: boolean;
  historySearch: string; onHistorySearch: (value: string) => void;
  onPage: (page: number) => void; onRetry?: () => void;
  onDescribeThread?: () => void; describePending?: boolean; describeError?: string;
  onRenameThread?: (title: string) => Promise<boolean>;
};
type Destination = { path: string; label: string };
type Screen = StudioPanel | Destination;

const destinations = [
  ["missions","找任務","Find missions",Compass],
  ["work","我的任務","My work",ListChecks],
  ["library","作品庫","My library",FolderOpen],
  ["tools","創作工具","Creative tools",Sparkles],
  ["progress","成長與獎賞","Progress & rewards",Gift],
  ["menu","更多功能","More",LayoutGrid],
] as const;

export function StudioFrame({ children, me, onLoginRequired, brands, activeBrand, brandId, brandError, onSettings, onBrand, thread, threads, page, hasNext, historySearch, onHistorySearch, onPage, onRetry, onDescribeThread, describePending, describeError, onRenameThread }: Props) {
  const tx = useStudioText(), {t} = useI18n();
  const review = useStudioReview();
  const [collapsed, setCollapsed] = useState(false);
  const [screens, setScreens] = useState<Screen[]>([]);
  const [note, setNote] = useState("");
  const [historyKnown, setHistoryKnown] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const titleTrigger = useRef<HTMLButtonElement>(null);
  const composer = useRef<StudioComposer>(null);
  const imageDirty = useRef(false);
  const screen = screens.at(-1);
  const mine = useMyMissions(undefined,review?.request);
  const balance = useBalance(review?.request);
  const unread = useUnreadCount(review?.request);
  const denied = [mine,balance,unread].some(q=>q.isError && q.error instanceof ApiError && q.error.status===401);
  useEffect(()=>{ if(denied) onLoginRequired(); },[denied,onLoginRequired]);
  useEffect(()=>{ setEditingTitle(false); },[thread?.id]);
  useEffect(()=>{ if(threads) setHistoryKnown(true); },[threads]);
  if (denied) return null;
  const work = activeWork(mine.isError ? [] : mine.data ?? []);
  const points = balance.isError ? undefined : balance.data?.balance;
  const count = unread.isError ? 0 : unread.data ?? 0;
  const hasBrands = brands.length > 0;
  const level = me?.level && LEVELS[levelIndex(me.effective_level ?? me.level)];
  const progress = me && Number.isFinite(me.xp) ? progressToNext(me.xp) : null;
  const brandName = (b: StudioBrand) => b.profile.name || tx("我的品牌", "My brand");
  const search = brandId ? { brand: brandId } : {};
  const labels: Record<StudioPanel,string> = {
    missions:tx("找任務","Find missions"), work:tx("我的任務","My work"), library:tx("作品庫","My library"),
    tools:tx("創作工具","Creative tools"), menu:tx("更多功能","All features"), progress:tx("成長與獎賞","Progress & rewards"),
    history:tx("對話紀錄","Chat history"), images:tx("圖片與文案","Image & caption"),
    notifications:tx("通知","Notifications"), profile:tx("我的帳戶","My account"),
  };
  function close() {
    if (screen==="images" && imageDirty.current && !window.confirm(tx("離開並放棄圖片草稿？","Discard your local image draft?"))) return;
    setScreens([]); setNote("");
  }
  function show(target: Screen) {
    setNote("");
    if (target==="images" && thread && composer.current?.open) {
      setScreens([]);
      composer.current.open("skill");
      return;
    }
    setScreens(previous=>[...previous,target]);
  }
  function closeTitleEditor() {
    setEditingTitle(false);
    requestAnimationFrame(()=>titleTrigger.current?.focus({ preventScroll: true }));
  }
  function insert(item: StudioInsert) {
    if (!composer.current?.insert(item)) {
      setNote(tx("請等待目前的要求完成，或縮短訊息後再試。","Finish the pending request or shorten your draft and try again."));
      return false;
    }
    setScreens([]); setNote("");
    requestAnimationFrame(()=>document.getElementById(thread ? "thread-question" : "studio-question")?.focus());
    return true;
  }
  function settings() { close(); onSettings(false); }
  const panelProps = { onInsert:insert, onShow:show, onLoginRequired };
  const query = historySearch.trim();
  const history = <>
    <div className="cs-recents"><History/>{tx("最近對話","Recent chats")}</div>
    {(historyKnown || Boolean(threads) || Boolean(query)) && <label className="hub-search hub-history-search">
      <Search/><input type="search" maxLength={72} aria-label={tx("搜尋對話","Search chats")} placeholder={tx("搜尋對話","Search chats")}
        value={historySearch} onChange={event=>onHistorySearch(event.target.value)}/>
    </label>}
    <nav className="cs-history" aria-label={tx("歷史討論串","Chat history")}>
      {onRetry ? <button className="cs-quiet" onClick={onRetry}>{tx("重新載入對話","Reload chats")}</button>
        : !threads ? <small role="status">{tx("載入中…","Loading…")}</small>
        : !threads.length ? <small>{query ? tx("沒有符合的對話","No matches") : tx("暫時沒有對話","No chats yet")}</small>
        : threads.map(item=><Link key={item.id} to="/creator" search={{c:item.id}} onClick={close}
            title={item.title} data-current={thread?.id===item.id} activeOptions={{exact:true}}>
            <MessageCircle/><span>{item.title}</span>
          </Link>)}
      {(page>0 || hasNext) && <div className="cs-pages">
        <button className="cs-icon" disabled={page===0} aria-label={tx("上一頁","Previous")} onClick={()=>onPage(page-1)}><ChevronLeft/></button>
        <span>{page+1}</span>
        <button className="cs-icon" disabled={!hasNext} aria-label={tx("更早的討論","Older chats")} onClick={()=>onPage(page+1)}><ChevronRight/></button>
      </div>}
    </nav>
  </>;
  const mobileNav = <nav className="hub-bottom" aria-label={tx("手機導覽","Mobile navigation")}>
    <button type="button" aria-current="page" onClick={()=>{
      composer.current?.open?.("chat");
      document.getElementById(thread ? "thread-question" : "studio-question")?.focus();
    }}><MessageCircle/>{tx("工作室","Studio")}</button>
    {destinations.filter(([id])=>id!=="tools" && id!=="progress").map(([id,zh,en,Icon])=>
      <button type="button" key={id} aria-label={id==="menu"?labels.menu:undefined} onClick={()=>show(id)}><Icon/>{id==="missions"?tx(zh,"Missions"):id==="library"?tx(zh,"Library"):id==="menu"?tx("更多",en):tx(zh,en)}</button>)}
  </nav>;
  const menu = <nav className="hub-menu" aria-label={tx("所有功能","All features")}>
    {screen==="menu" && <section><h3>{tx("創作","Create")}</h3>
      {destinations.filter(([id])=>id==="tools" || id==="library" || id==="progress").map(([id,zh,en,Icon])=><button key={id} onClick={()=>show(id)}><Icon/>{tx(zh,en)}<ChevronRight/></button>)}
      <button onClick={()=>show("images")}><MessageSquarePlus/>{labels.images}<ChevronRight/></button>
    </section>}
    {destinationGroups.slice(1).map(([zh,en,links])=>{
      if (screen==="profile" && en!=="Account") return null;
      return <section key={en}><h3>{tx(zh,en)}</h3>
        {links.map(([path,title,english,Icon])=>{
          const label=tx(title,english);
          if (!review) return <Link to={path} key={path}><Icon/>{label}<ArrowUpRight/></Link>;
          const destination = path==="/creator/missions" ? "missions" : path==="/creator/my-work" ? "work"
            : path==="/creator/rewards" ? "progress" : {path,label};
          if (typeof destination==="string") return null;
          if (!review.examples?.[path]) return null;
          return <button key={path} onClick={()=>show(destination)}><Icon/>{label}<ChevronRight/></button>;
        })}
      </section>;
    })}
    <section>
      <button onClick={()=>show("notifications")}><Bell/>{labels.notifications}<ChevronRight/></button>
      {hasBrands && <button onClick={settings} disabled={!activeBrand && !brandError}><Settings2/>{tx("設定 · 我的品牌","Settings · My brand")}<ChevronRight/></button>}
    </section>
  </nav>;
  const sample = typeof screen==="object" ? review?.examples?.[screen.path] : undefined;
  return <StudioActions.Provider value={{ composer,show,resume:work[0] }}>
    <div className="cs-frame" data-collapsed={collapsed}>
      <a className="s-skip" href="#main">{tx("跳至主要內容","Skip to content")}</a>
      {!collapsed && <aside className="cs-rail">
        <div className="cs-logo"><StudioLogo/><button className="cs-icon" aria-label={tx("收起側欄","Collapse sidebar")} onClick={()=>setCollapsed(true)}><PanelLeft/></button></div>
        <Link className="cs-new" to="/creator" search={search}><Plus/>{tx("新對話","New chat")}</Link>
        <nav className="hub-nav" aria-label={tx("創作者工具","Creator tools")}>
          {destinations.map(([id,zh,en,Icon])=><button type="button" key={id} onClick={()=>show(id)}>
            <Icon/>{tx(zh,en)}{id==="work" && work.length>0 && <b>{work.length}</b>}
          </button>)}
        </nav>
        {history}
        <footer>
          {hasBrands && <button onClick={settings} disabled={!activeBrand && !brandError}><Settings2/>{tx("設定 · 我的品牌","Settings · My brand")}</button>}
          <button type="button" className="hub-person" onClick={()=>show("profile")}>
            <span className="hub-avatar"><UserRound/></span>
            <span>{level ? t(level.labelKey) : labels.profile}
              {progress && <progress value={progress.pct} max={100} aria-label={tx("升級進度","Level progress")}/>}
            </span>
            {progress && <small>{me!.xp.toLocaleString()} XP</small>}
          </button>
        </footer>
      </aside>}
      <div className="cs-space">
        <header className="cs-header" data-thread={!!thread}>
          <button className="cs-icon cs-mobile" aria-label={tx("開啟選單","Open menu")} title={labels.history} onClick={()=>show("history")}><Menu/></button>
          {collapsed && <>
            <button className="cs-icon cs-desktop" aria-label={tx("展開側欄","Open sidebar")} onClick={()=>setCollapsed(false)}><PanelLeft/></button>
            <button className="cs-icon cs-desktop" aria-label={labels.menu} onClick={()=>show("menu")}><LayoutGrid/></button>
          </>}
          <div className="hub-context" data-thread={!!thread}>
          {hasBrands ? <label className="cs-brand">
            <Store/><span>{activeBrand ? brandName(activeBrand) : tx("品牌","Brand")}</span><ChevronDown/>
            <select aria-label={tx("目前品牌","Current brand")} value={brandId ?? ""} disabled={!activeBrand}
              onChange={event=>{
                const id=event.target.value;
                if(id==="create") onSettings(true);
                else onBrand(id||null);
              }}>
              {brands.map(b=><option key={b.id ?? "default"} value={b.id ?? ""}>{brandName(b)}</option>)}
              <option value="create">{tx("＋ 新增品牌…","+ Add brand…")}</option>
            </select>
          </label> : <span className="cs-brand">{tx("工作室","Studio")}</span>}
          <span className="cs-separator">/</span>
          <div className="cs-title">{thread?<><h1 title={thread.title}>{onRenameThread
            ? <button ref={titleTrigger} type="button" className="cs-title-edit" disabled={describePending}
                aria-label={tx(`重新命名對話：${thread.title}`, `Rename chat: ${thread.title}`)}
                aria-haspopup="dialog" title={tx("重新命名對話", "Rename chat")} onClick={()=>setEditingTitle(true)}>
                <span>{thread.title}</span><Pencil aria-hidden="true"/>
              </button>
            : thread.title}</h1><button type="button" className="cs-icon cs-describe"
            aria-label={describePending ? tx("重新命名中…","Renaming…") : tx("依對話重新命名","Describe this thread")}
            title={describeError || (describePending ? tx("重新命名中…","Renaming…") : tx("依對話重新命名","Describe this thread"))}
            aria-busy={describePending || undefined} disabled={describePending} onClick={()=>onDescribeThread?.()}><Sparkles aria-hidden="true"/></button>
            {describeError && <small role="status" className="cs-title-error">{describeError}</small>}</>:tx("新對話","New chat")}</div>
          </div>
          <div className="cs-account">
            {thread && <button type="button" className="cs-icon cs-outline-open"
              aria-label={tx("對話大綱", "Conversation outline")} title={tx("對話大綱", "Conversation outline")}
              onClick={event => composer.current?.outline?.(event.currentTarget)}><ListIcon aria-hidden="true"/></button>}
            {thread && <button type="button" className="cs-icon cs-find-open"
              aria-label={tx("搜尋這段對話", "Find in chat")} title={tx("搜尋這段對話", "Find in chat")}
              onClick={event => composer.current?.find?.(event.currentTarget)}><Search aria-hidden="true"/></button>}
            <Link className={`cs-icon ${collapsed ? "" : "cs-mobile"}`} to="/creator" search={search} aria-label={tx("新對話","New chat")}><SquarePen/></Link>
            {hasBrands && <button className="cs-icon cs-desktop" aria-label={tx("設定","Settings")} disabled={!activeBrand && !brandError} onClick={settings}><Settings2/></button>}
            <LangToggle className="cs-lang"/>
            <button className="cs-icon hub-bell" aria-label={labels.notifications} title={labels.notifications} onClick={()=>show("notifications")}>
              <Bell/>{count>0 && <span>{count>99?"99+":count}</span>}
            </button>
            <button className="hub-points" aria-label={tx(`可用積分 ${points ?? "—"}`,`Available points ${points ?? "—"}`)}
              title={labels.progress} onClick={()=>show("progress")}><Coins/>{points?.toLocaleString() ?? "—"}</button>
          </div>
        </header>
        <main id="main" className="cs-main">{children}</main>
        <div className="cs-private">{review ? tx("工作室預覽 · 示例資料，重新整理後重設","Studio preview · Sample data resets on refresh")
          : <><LockKeyhole/>{tx("私人對話，分享前會先請你確認","Private chat. You decide what to share.")}</>}</div>
        {mobileNav}
      </div>
      {screen && <StudioDialog key={typeof screen==="string"?screen:screen.path}
        className={`hub-sheet ${screen==="images"?"hub-image-sheet":""}`}
        title={typeof screen==="string"?labels[screen]:screen.label} onClose={close}
        onBack={screens.length>1?()=>{
          if (screen==="images" && imageDirty.current && !window.confirm(tx("放棄圖片草稿？","Discard the image draft?"))) return;
          setNote("");setScreens(items=>items.slice(0,-1));
        }:undefined}>
        {screen === "tools" ? <StudioTools onInsert={insert} onImages={() => show("images")}
          onSelectionChange={() => setNote("")}/> : <div className="hub-body">
          {screen==="history" && <div className="hub-history">
            <Link className="cs-new" to="/creator" search={search} onClick={close}><Plus/>{tx("新對話","New chat")}</Link>
            {history}
            {hasBrands && <button className="hub-row" onClick={settings}><Settings2/>{tx("設定 · 我的品牌","Settings · My brand")}</button>}
          </div>}
          {screen==="missions" && <StudioMissions {...panelProps}/>}
          {screen==="work" && <StudioWork mine={mine} {...panelProps}/>}
          {screen==="library" && <StudioLibrary brandId={brandId} owner={me?.id ?? ""} inThread={Boolean(thread)} onClose={close} {...panelProps}/>}
          {screen==="progress" && <StudioRewards me={me} balance={points} {...panelProps}/>}
          {screen==="notifications" && <StudioInbox {...panelProps}/>}
          {screen==="images" && <GrowthImageWorkspaceEntry threadId="unsent" identityKey={me?.id ?? "pending"} skillId="image_diagnosis"
            onChooseImage={()=>undefined} onDescribeImage={()=>undefined} onSaveDraft={()=>undefined}
            onDirtyChange={dirty=>{imageDirty.current=dirty;}} onUseText={text=>insert({text})}/>}
          {(screen==="menu" || screen==="profile") && menu}
          {sample && <>
            {sample.items.map(item=><article className="hub-mission" key={item.title[1]}><h3>{tx(...item.title)}</h3><p>{tx(...item.body)}</p></article>)}
            {sample.prompt && <button className="cs-action cs-primary" onClick={()=>insert({text:tx(...sample.prompt!)})}>
              <MessageSquarePlus/>{tx("帶入對話","Plan in chat")}</button>}
          </>}
        </div>}
        {note && <div role="alert" className="hub-alert">{note}</div>}
      </StudioDialog>}
      {editingTitle && thread && onRenameThread && <StudioChatTitleDialog key={thread.id} title={thread.title}
        onSave={onRenameThread} onClose={closeTitleEditor}/>}
    </div>
  </StudioActions.Provider>;
}
