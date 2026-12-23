import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight, Award, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Coins, Copy, FileText, FolderOpen, Gift, ListChecks, MessageSquarePlus, Search, Wallet } from "lucide-react";
import { apiFetch, ApiError, getWorkspaceSlug } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { LEVELS, levelIndex, progressToNext } from "@/lib/levels";
import { categoryLabelKey } from "@/lib/labels";
import { platformLabelKey } from "@/lib/missionMeta";
import { renderNotification } from "@/lib/notifications";
import { useGifts, useMissions, useNotifications, type Me, type Mission, type MyMission, type SubmissionStatus } from "@/lib/queries/kocmax";
import { useStudioReview } from "@/lib/studio/review";
import { useStudioThread } from "@/lib/studio/queries";
import { inspectSavedBrief } from "@/lib/studio/savedOutputs";
import type { StudioLibraryPage } from "@/lib/studio/types";
import { StudioError, useStudioText } from "./StudioPrimitives";
import type { StudioInsert, StudioPanel } from "./studioActions";

type PanelProps = {
  onInsert: (item: StudioInsert) => boolean;
  onLoginRequired: () => void;
  onShow: (panel: StudioPanel) => void;
};

type ReadState = {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
};

function PanelRead({ query, onLoginRequired, children }: { query: ReadState; onLoginRequired: () => void; children: ReactNode }) {
  const tx = useStudioText();
  const unauthorized = query.error instanceof ApiError && query.error.status === 401;
  useEffect(() => { if (unauthorized) onLoginRequired(); }, [unauthorized, onLoginRequired]);
  if (unauthorized) return null;
  if (query.isPending) return <p role="status" className="hub-empty">{tx("載入中…", "Loading…")}</p>;
  if (query.isError) return <StudioError onRetry={() => void query.refetch()}/>;
  return <>{children}</>;
}

function DateLabel({ value }: {value: string}) {
  const tx = useStudioText();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : <time dateTime={value}>{new Intl.DateTimeFormat(tx("zh-HK","en-HK"),
    { month:"short", day:"numeric", timeZone:"Asia/Hong_Kong" }).format(date)}</time>;
}

export function StudioMissions({ onInsert, onLoginRequired }: PanelProps) {
  const tx = useStudioText();
  const { t } = useI18n();
  const review = useStudioReview();
  const missions = useMissions(undefined,review?.request);
  const [search,setSearch] = useState("");
  const matches = (missions.data ?? []).filter(m =>
    [m.title,m.brand,m.category,...(m.platforms ?? [])].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  function plan(m: Mission) {
    const title = m.title;
    const platforms = m.platforms?.join(" / ");
    onInsert({ missionId:m.id, text:tx(
      `幫我為「${title}」${platforms ? "（"+platforms+"）" : ""}構思三個拍攝方向，再整理成腳本。`,
      `Suggest three angles for “${title}”${platforms ? " on "+platforms : ""}, then help me write a script.`,
    ) });
  }
  return <PanelRead query={missions} onLoginRequired={onLoginRequired}>
    <label className="hub-search"><Search/><input type="search" value={search} onChange={event=>setSearch(event.target.value)}
      aria-label={tx("搜尋任務","Search missions")} placeholder={tx("搜尋任務、品牌或平台","Search missions, brands or platforms")}/></label>
    {!matches.length && <p className="hub-empty">{search ? tx("沒有符合的任務","No matching missions") : tx("暫時沒有開放任務","No open missions right now")}</p>}
    {matches.map(m=><article key={m.id} className="hub-mission">
      <div className="hub-kicker"><span>{m.platforms?.map(p => t(platformLabelKey(p))).join(" · ") || (m.category && t(categoryLabelKey(m.category))) || m.brand}</span>
        {typeof m.points_reward === "number" && <strong><Coins/>{m.points_reward.toLocaleString()} {tx("分","pts")}</strong>}
      </div>
      <h3>{m.title}</h3>
      {m.description && <p>{m.description}</p>}
      <div className="hub-meta">
        {m.required_level && <span>{m.required_level}</span>}
        {m.deadline && <span>{tx("截止 ","Due ")}<DateLabel value={m.deadline}/></span>}
        {typeof m.cash_reward==="number" && m.cash_reward>0 && <span>HK$ {m.cash_reward.toLocaleString()}</span>}
      </div>
      <div className="hub-actions">
        <button className="cs-action" onClick={()=>plan(m)}><MessageSquarePlus/>{tx("帶入對話","Plan in chat")}</button>
        {!review && <Link className="cs-action cs-primary" to="/creator/missions/$missionSlug" params={{missionSlug:m.slug}}>{tx("查看任務","View mission")}<ArrowUpRight/></Link>}
      </div>
    </article>)}
    {!review && <Link className="hub-row" to="/creator/missions"><span>{tx("瀏覽全部任務和篩選條件","Browse all missions and filters")}</span><ArrowUpRight/></Link>}
  </PanelRead>;
}

const statuses: Record<SubmissionStatus,[string,string]> = {
  applied:["已申請","Applied"],joined:["進行中","In progress"],submitted:["已提交","Submitted"],under_review:["審核中","In review"],
  approved:["已通過","Approved"], rejected:["未通過","Not approved"],declined:["未獲選","Declined"],expired:["已過期","Expired"],
};
export function activeWork(items: MyMission[]) {
  return items.filter(item=>!item.closed && (item.status==="joined" || (item.status==="rejected" && item.resubmit_available)));
}

export function StudioWork({ mine, onInsert, onShow, onLoginRequired }: PanelProps & {mine: ReadState & {data?:MyMission[]}}) {
  const tx = useStudioText(), review = useStudioReview();
  const active = activeWork(mine.data ?? []);
  const [all, setAll] = useState(!active.length);
  const rows = all ? mine.data ?? [] : active;
  return <PanelRead query={mine} onLoginRequired={onLoginRequired}>
    <div className="hub-filters">
      <button aria-pressed={!all} onClick={()=>setAll(false)}>{tx("待處理","To do")} · {active.length}</button>
      <button aria-pressed={all} onClick={()=>setAll(true)}>{tx("全部","All")} · {mine.data?.length ?? 0}</button>
    </div>
    {rows.map(item=>{
      const m = item.missions;
      const workspace = item.creator_workflow_mode==="active_workspace" || m.creator_workflow_mode==="active_workspace";
      const canWork = active.includes(item);
      return <article key={item.id} className="hub-mission">
        <div className="hub-kicker"><span>{item.status === "rejected" && canWork ? tx("待修改","Needs revision") : tx(...statuses[item.status])}</span>
          <strong><Coins/>{m.points_reward} {tx("分","pts")}</strong>
        </div>
        <h3>{m.title}</h3>
        {item.review_notes && <p>{item.review_notes}</p>}
        <div className="hub-actions">
          <button className="cs-action" onClick={()=>onInsert({missionSlug:m.slug,text:tx(`幫我整理「${m.title}」的任務要求，列出下一步和提交前要檢查的項目。`,
            `Review “${m.title}” and prepare my next step and submission checklist.`)})}>
            <ListChecks/>{tx("整理下一步","Plan next step")}</button>
          {!review && (workspace && item.status==="joined"
            ? <Link className="cs-action cs-primary" to="/creator/my-work/$submissionId" params={{submissionId:item.id}}>{tx("繼續任務","Continue")}<ArrowUpRight/></Link>
            : <Link className="cs-action cs-primary" to="/creator/missions/$missionSlug" params={{missionSlug:m.slug}}>{tx("查看任務","View mission")}<ArrowUpRight/></Link>)}
        </div>
      </article>;
    })}
    {!rows.length && <p className="hub-empty">{tx("暫時沒有待處理的任務","No work waiting for you")}</p>}
    {!review && <Link className="hub-row" to="/creator/my-work"><span>{tx("查看完整任務紀錄","Full mission history")}</span><ArrowUpRight/></Link>}
    <button className="hub-row" onClick={()=>onShow("missions")}><span>{tx("找下一個任務","Find your next mission")}</span><ChevronRight/></button>
  </PanelRead>;
}

export function StudioRewards({ me, balance, onLoginRequired, onInsert }: PanelProps & {me?: Me;balance?:number}) {
  const tx=useStudioText(), {t}=useI18n(), review=useStudioReview();
  const gifts=useGifts(undefined,review?.request);
  const request=review?.request ?? apiFetch;
  const badges=useQuery({queryKey:["studio","badges"],queryFn:()=>request<{badges:{id:string}[]}>("/studio/badges")});
  const progress=me && Number.isFinite(me.xp) ? progressToNext(me.xp) : null;
  const level=me && LEVELS[levelIndex(me.effective_level ?? me.level)];
  const catalogue=(gifts.data ?? []).filter(g=>g.stock_remaining>0 && g.status==="available").sort((a,b)=>a.points_cost-b.points_cost);
  return <>
    <div className="hub-balance">
      <span>{tx("可用積分","Available points")}</span>
      <strong><Coins/>{balance?.toLocaleString() ?? "—"}</strong>
      {progress && level && <div>
        <div className="hub-between"><b>{t(level.labelKey)}</b><span>{me!.xp.toLocaleString()} XP</span></div>
        <progress aria-label={tx("升級進度","Level progress")} value={progress.pct} max={100}/>
        {progress.next && <small>{tx(`距離下一級還差 ${(progress.next.xpRequired-me!.xp).toLocaleString()} XP`,`${(progress.next.xpRequired-me!.xp).toLocaleString()} XP to your next level`)}</small>}
      </div>}
    </div>
    <PanelRead query={badges} onLoginRequired={onLoginRequired}>
      {badges.data && <div className="hub-between"><span><Award/>{tx("已獲徽章","Badges earned")}</span><b>{badges.data.badges.length}</b></div>}
    </PanelRead>
    {!review && <div className="hub-actions">
      <Link className="cs-action" to="/creator/wallet"><Wallet/>{tx("積分錢包","Wallet")}</Link>
      <Link className="cs-action" to="/creator/rewards/history">{tx("兌換紀錄","Redemptions")}</Link>
    </div>}
    <h3>{tx("獎賞商店","Rewards shop")}</h3>
    <PanelRead query={gifts} onLoginRequired={onLoginRequired}>
      {catalogue.slice(0,5).map(gift=><div key={gift.id} className="hub-row">
        <Gift/><span>{gift.name}<small>{gift.points_cost.toLocaleString()} {tx("分","pts")}</small></span>
        {balance !== undefined && <b>{gift.points_cost > balance
          ? tx(`差 ${gift.points_cost - balance} 分`,`${gift.points_cost - balance} pts to go`) : tx("積分足夠","Enough points")}</b>}
      </div>)}
      {!catalogue.length && <p className="hub-empty">{tx("暫時未有可兌換獎賞。","No rewards available right now.")}</p>}
    </PanelRead>
    {review
      ? <button className="cs-action" onClick={()=>onInsert({text:tx("幫我計劃如何賺取下一份獎賞。","Help me plan how to earn my next reward.")})}>{tx("規劃下一份獎賞","Plan my next reward")}</button>
      : <Link to="/creator/rewards" className="cs-action cs-primary">{tx("前往獎賞商店","Open rewards shop")}<ArrowUpRight/></Link>}
  </>;
}

export function StudioInbox({onShow,onLoginRequired}:PanelProps) {
  const review=useStudioReview(), tx=useStudioText(), {t,lang}=useI18n();
  const inbox=useNotifications(review?.request);
  return <PanelRead query={inbox} onLoginRequired={onLoginRequired}>
    {inbox.data?.items.map(item=>{
      const notice=renderNotification(item,t,lang);
      const content=<><notice.icon/><span>{notice.title}<small>{notice.body}</small></span><ChevronRight/></>;
      return review ? <button key={item.id} className="hub-row" onClick={()=>onShow(item.type==="redemption_ready"?"progress":"work")}>{content}</button>
        : <Link key={item.id} className="hub-row" to={notice.href}>{content}</Link>;
    })}
    {!inbox.data?.items.length && <p className="hub-empty">{tx("沒有新通知","You're up to date")}</p>}
    {!review && <Link to="/creator/notifications" className="cs-action">{tx("管理通知","Manage notifications")}<ArrowUpRight/></Link>}
  </PanelRead>;
}

export function StudioLibrary({brandId,owner,inThread,onLoginRequired,onInsert,onClose}:PanelProps & {
  brandId:string|null;owner:string;inThread:boolean;onClose:()=>void;
}) {
  const tx=useStudioText();
  const request=useStudioReview()?.request ?? apiFetch;
  const [page,setPage]=useState(0);
  const [selected,setSelected]=useState("");
  const [searchInput,setSearchInput]=useState("");
  const [query,setQuery]=useState("");
  const [known,setKnown]=useState(false);
  useEffect(()=>{
    const next=searchInput.trim();
    if (next === query) return;
    const timer=window.setTimeout(()=>{setQuery(next);setPage(0);setSelected("");},250);
    return ()=>window.clearTimeout(timer);
  },[searchInput,query]);
  const library=useQuery({
    queryKey:["studio","library",getWorkspaceSlug(),owner,brandId,page,query],
    queryFn:()=>request<StudioLibraryPage>(`/studio/library?page=${page}${brandId ? "&brand="+encodeURIComponent(brandId):""}${query ? "&q="+encodeURIComponent(query) : ""}`),
    enabled:!!owner,
    placeholderData:previous=>previous,
  });
  useEffect(()=>{if(library.data)setKnown(true);},[library.data]);
  const entries=library.data?.entries ?? [];
  return <PanelRead query={library} onLoginRequired={onLoginRequired}>
    {(known || Boolean(library.data) || Boolean(searchInput.trim())) && <label className="hub-search">
      <Search/><input type="search" maxLength={72} aria-label={tx("搜尋已存簡報","Search saved briefs")}
        placeholder={tx("搜尋已存簡報","Search saved briefs")} value={searchInput} onChange={event=>setSearchInput(event.target.value)}/>
    </label>}
    {entries.map(entry=><div className="hub-file" key={entry.id}>
      <button className="hub-row" aria-expanded={entry.id===selected} onClick={()=>setSelected(current=>current===entry.id ? "" : entry.id)}>
        <FileText/><span>{entry.title}<small>v{entry.version} · <DateLabel value={entry.savedAt}/></small></span><ChevronDown/>
      </button>
      {entry.id===selected && <LibraryPreview id={entry.id} owner={owner} brandId={brandId} inThread={inThread}
        onLoginRequired={onLoginRequired} onInsert={onInsert} onClose={onClose}/>}
    </div>)}
    {!entries.length && (query ? <p role="status" className="hub-empty">{tx("沒有符合的已存簡報","No matching saved briefs")}</p> :
      <div className="hub-blank"><FolderOpen/><h3>{tx("尚未儲存簡報","No briefs saved yet")}</h3>
      <button className="cs-action" onClick={()=>onInsert({text:tx("幫我整理一份拍攝簡報。","Help me write a shooting brief.")})}>
        <BookOpen/>{tx("草擬第一份簡報","Start a brief")}</button></div>)}
    {(page>0 || library.data?.nextPage!=null) && <div className="cs-pages">
      <button className="cs-icon" aria-label={tx("上一頁","Previous")} disabled={!page} onClick={()=>{setPage(page-1);setSelected("");}}><ChevronLeft/></button>
      {page+1}
      <button className="cs-icon" aria-label={tx("下一頁","Next")} disabled={library.data?.nextPage==null} onClick={()=>{setPage(page+1);setSelected("");}}><ChevronRight/></button>
    </div>}
  </PanelRead>;
}

function LibraryPreview({ id,owner,brandId,inThread,onLoginRequired,onInsert,onClose }: {
  id:string;owner:string;brandId:string|null;inThread:boolean;onLoginRequired:()=>void;onInsert:(item:StudioInsert)=>boolean;onClose:()=>void;
}) {
  const tx=useStudioText();
  const detail=useStudioThread(id,owner);
  const [version,setVersion]=useState("");
  const [copy,setCopy]=useState<"idle"|"done"|"failed">("idle");
  const data=detail.data;
  const brief=data?.briefs.find(row=>row.id===version) ?? data?.briefs[0];
  const safe=!detail.isFetching && data && data.thread.id===id && (data.thread.brand_id ?? null)===brandId && brief
    ? inspectSavedBrief(brief,id,data.sources) : undefined;
  // Reusing the brief across threads uses the brief's own lineage, not the
  // current thread, so we look up source validity from the brief's own sources.
  const ownInspection=!detail.isFetching && data && brief ? inspectSavedBrief(brief,brief.thread_id,data.sources) : undefined;
  // Reusing across threads must not carry text that depends on a private
  // source. Keep only sections whose sources are declared shareable.
  const reusableSections=ownInspection?.sections.filter(section =>
    section.sourceIds.every(sourceId => data?.sources.find(source => source.id === sourceId)?.shareable === true)) ?? [];
  const canReuse=Boolean(ownInspection?.copyable) && reusableSections.length > 0;
  function reuseText() {
    const list=reusableSections.map((section,index)=>`${index+1}. ${section.text}`).join("\n");
    const dropped=(ownInspection?.sections.length ?? 0)-reusableSections.length;
    const intro=dropped
      ? tx("重用這份簡報的公開段落，保持相同順序。先問我想先改哪一段。","Reuse the shareable sections of this brief in the same order. Ask which section to update first.")
      : tx("重用這份簡報，保持相同段落順序。先問我想先改哪一段。","Reuse this brief and keep the same section order. Ask which section to update first.");
    return `${intro}\n\n${list}`;
  }
  function reuse() {
    if(!canReuse) return;
    try { sessionStorage.setItem("studio.reuseBrief",reuseText()); } catch { /* tab storage may be unavailable */ }
    onClose();
  }
  return <PanelRead query={detail} onLoginRequired={onLoginRequired}>
    {safe && brief ? <div className="hub-preview">
      {data && data.briefs.length>1 && <select aria-label={tx("版本","Version")} value={brief.id} onChange={event=>{setVersion(event.target.value);setCopy("idle");}}>
        {data.briefs.map(b=><option value={b.id} key={b.id}>v{b.version}</option>)}
      </select>}
      {safe.sections.map((s,i)=><p key={i}>{s.text ?? tx("來源不可用","Source unavailable")}</p>)}
      <div className="hub-actions">
        {inThread && canReuse && <button type="button" className="cs-action" onClick={()=>onInsert({text:reuseText()})}>
          <BookOpen/>{tx("加入目前對話草稿","Add to this chat draft")}
        </button>}
        {canReuse && <Link className="cs-action" to="/creator" search={brandId ? {brand: brandId} : {}} onClick={()=>reuse()}>
          <BookOpen/>{tx("以此簡報開始新對話","Start a new chat from this brief")}
        </Link>}
        {safe.copyable && <button type="button" className="cs-action" onClick={async()=>{
          try { await navigator.clipboard.writeText(safe.sections.map(s=>s.text).join("\n\n"));setCopy("done"); }
          catch { setCopy("failed"); }
        }}>{copy==="done"?<Check/>:<Copy/>}{copy==="done"?tx("已複製","Copied"):copy==="failed"?tx("請手動複製","Copy manually"):tx("複製文字","Copy text")}</button>}
        <Link className="cs-action cs-primary" to="/creator" search={{c:id}} onClick={onClose}>{tx("開啟原對話","Open chat")}<ArrowRight/></Link>
      </div>
    </div> : <p role={detail.isFetching ? "status" : "alert"}>{detail.isFetching ? tx("載入中…","Loading…") : tx("暫時無法顯示簡報。","Brief unavailable.")}</p>}
  </PanelRead>;
}
