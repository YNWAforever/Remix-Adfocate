import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { Link, useBlocker } from "@tanstack/react-router";
import { ArrowRight, ArrowUp, ChevronDown, ClipboardList, ImagePlus, ListChecks, Undo2 } from "lucide-react";
import { extendDraft, isToolShortcut, useStudioActions } from "./studioActions";
import { useBalance, useMe, useMissions } from "@/lib/queries/kocmax";
import { ApiError } from "@/lib/api";
import { STUDIO_THREADS } from "@/lib/features";
import { STUDIO_TEMPLATES } from "@/lib/studio/templates";
import { useStudioBadges, useStudioCommand, useStudioThreads } from "@/lib/studio/queries";
import { useI18n } from "@/lib/i18n";
import { trackActivationEvent } from "@/lib/activationAnalytics";
import type { StudioThread } from "@/lib/studio/types";
import type { GrowthSkillId } from "@/lib/creatorGrowth/skillManifest";
import { conversationSubject, inferTopic } from "@/lib/studio/conversation";
import { useStudioReview } from "@/lib/studio/review";
import { GrowthSkillCards } from "./GrowthSkillCards";
import { GrowthCoachCard, GrowthCoachStateCard, type GrowthCoachCardState } from "./GrowthCoachCard";
import { GrowthExperimentCapsule } from "./GrowthExperimentCapsule";
import { RevisionChecklistCapsule } from "./RevisionChecklistCapsule";
import { SponsorKitCapsule } from "./SponsorKitCapsule";
import type { CreatorGrowthOverview } from "@/lib/studio/growthCoach";
import { StudioContinueCard } from "./StudioContinueCard";
import { StudioRecentThreads } from "./StudioRecentThreads";
import { StudioRewardCard } from "./StudioRewardCard";
import { StudioStats } from "./StudioStats";
import { StudioTodayStep } from "./StudioTodayStep";
import { Sprout, StudioToolButton, StudioError, StudioLoginRequired, useStudioText } from "./StudioPrimitives";
import { CampaignCapsule } from "./CampaignCapsule";

export function StudioHome({ progressOnly = false }: { progressOnly?: boolean } = {}) {
  const tx = useStudioText(), me = useMe(), balance = useBalance();
  const history = useStudioThreads(0, STUDIO_THREADS && !progressOnly);
  const badges = useStudioBadges();
  // An unset profile name can fall back to the sign-in email; never greet anyone by their address.
  const rawName = me.data?.display_name?.trim();
  const name = rawName && !rawName.includes("@") ? rawName : undefined;
  const [loginRequired, setLoginRequired] = useState(false);
  const sessionQueries = STUDIO_THREADS ? [me, balance, history] : [me, balance];
  const readLoginRequired = sessionQueries.some(query => query.isError && query.error instanceof ApiError && query.error.status === 401);
  // A later refetch failure must not uncover cached data after a 401.
  useEffect(() => { if (readLoginRequired) setLoginRequired(true); }, [readLoginRequired]);
  if (loginRequired || readLoginRequired) return <StudioLoginRequired/>;
  if (progressOnly) return <div className="s-stack cs-progress"><StudioStats me={me} balance={balance}/><StudioContinueCard/><StudioTodayStep/><StudioRewardCard/></div>;
  return <div className="s-stack">
    <StudioStats me={me} balance={balance}/>
    {me.isError && <StudioError onRetry={() => void me.refetch()}/>}
    <div className="s-home-grid">
      <div className="s-stack">
        <div className="s-between s-welcome">
          <div>
            <span className="s-eyebrow">{tx("今日的一小步", "Your next small win")}</span>
            <h1>{name ? tx(`${name}，今天想創作些甚麼？`, `What will you create today, ${name}?`) : tx("今天，想創作些甚麼？", "What will you create today?")}</h1>
            <p>{tx("問一句，我們一起把靈感變成成果。", "Ask a question. Turn your idea into something real.")}</p>
          </div>
          <Sprout/>
        </div>
        <StudioContinueCard/>
        {STUDIO_THREADS
          ? <StudioStarter onLoginRequired={() => setLoginRequired(true)}/>
          : <div className="s-card">
              <h2>{tx("先挑一個任務開始", "Start with a mission")}</h2>
              <p>{tx("工作室對話尚未開放，你仍可完成所有原有任務。", "Studio chat is not enabled yet. All missions remain available.")}</p>
              <Link className="s-btn s-primary" to="/creator/missions">{tx("找任務", "Find missions")}</Link>
            </div>}
      </div>
      <aside className="s-stack">
        <StudioTodayStep/>
        {STUDIO_THREADS && <StudioRecentThreads badgeCount={badges.data?.badges.length ?? 0}/>}
        <StudioRewardCard/>
      </aside>
    </div>
  </div>;
}

export function StudioStarter({ onLoginRequired, brandId, onCreate, growth, growthState, growthRetrying, onRetryGrowth }: {
  onLoginRequired?: () => void; brandId?: string | null; onCreate?: (thread: StudioThread) => void; growth?: CreatorGrowthOverview | null;
  growthState?: GrowthCoachCardState | null; growthRetrying?: boolean; onRetryGrowth?: () => void;
} = {}) {
  const review = useStudioReview();
  const actions = useStudioActions();
  const tx = useStudioText(), missions = useMissions(undefined, review?.request);
  const { lang } = useI18n();
  const [missionId, setMissionId] = useState("");
  const [showAllTemplates, setShowAllTemplates] = useState(false);
  const [draft, setDraft] = useState("");
  const [picks, setPicks] = useState<{ id: string; text: string }[]>([]);
  const [beforeAddition, setBeforeAddition] = useState<{
    draft: string; picks: typeof picks; priorMission?: string;
  } | null>(null);
  const [tooLong, setTooLong] = useState(false);
  // Keep the original note intact. After a manual edit the whole text belongs to the creator.
  const prompt = [draft, ...picks.map(pick => pick.text)].filter(Boolean).join("\n");
  function edit(text: string) {
    setDraft(text);
    setBeforeAddition(null);
    setPicks([]);
    setTooLong(false);
  }
  function askCoach(text: string) {
    if (command.isPending) return false;
    const alreadyAdded = prompt === text || prompt.startsWith(text + "\n")
      || prompt.endsWith("\n" + text) || prompt.includes("\n" + text + "\n");
    if (alreadyAdded) {
      setTooLong(false);
      questionRef.current?.focus();
      return true;
    }
    const next = extendDraft(prompt, text);
    if (next === null) {
      setTooLong(true);
      questionRef.current?.focus();
      return false;
    }
    setBeforeAddition({ draft, picks, priorMission: missionId });
    setDraft(next);
    setPicks([]);
    setTooLong(false);
    requestAnimationFrame(() => {
      const field = questionRef.current;
      if (!field) return;
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    });
    return true;
  }
  const command = useStudioCommand<StudioThread>();
  const intent = useRef<{ fingerprint: string; id: string } | null>(null);
  const submitting = useRef(false);
  const [loginRequired, setLoginRequired] = useState(false);
  const questionRef = useRef<HTMLTextAreaElement>(null);
  // A saved brief can pre-fill the composer when a creator opens a fresh chat
  // from the library. The storage is tab-local and cleared once consumed.
  useEffect(() => {
    let carried = "";
    try {
      carried = sessionStorage.getItem("studio.reuseBrief") ?? "";
      if (carried) sessionStorage.removeItem("studio.reuseBrief");
    } catch { carried = ""; }
    if (!carried) return;
    setDraft(carried); setBeforeAddition(null); setPicks([]); setTooLong(false);
    requestAnimationFrame(() => questionRef.current?.focus());
    // Read on mount only. The sessionStorage key is removed immediately.
  }, []);
  const selected = missions.data?.find(mission => mission.id === missionId);
  useImperativeHandle(actions?.composer, () => ({
    insert(item) {
      const next = extendDraft(prompt, item.text);
      if (next === null || command.isPending) return false;
      const linkedId = item.missionId ?? (item.missionSlug && missions.data?.find(m=>m.slug===item.missionSlug)?.id);
      if (item.missionSlug || item.missionId) setMissionId(linkedId ?? "");
      edit(next);
      setBeforeAddition({ draft, picks, priorMission: item.missionSlug || item.missionId ? missionId : undefined });
      return true;
    },
  }));
  const created = useRef(false);
  useBlocker({
    enableBeforeUnload: !!prompt.trim(),
    shouldBlockFn: () => !!prompt.trim() && !created.current &&
      !window.confirm(tx("離開並放棄這段未送出的文字？", "Discard this unsent message and leave?")),
  });

  async function start() {
    if (!prompt.trim() || submitting.current || command.isPending || loginRequired) return;
    const initialPrompt = prompt.trim();
    const title = selected?.title || conversationSubject(initialPrompt) || tx("新對話", "New chat");
    const payload = { title: [...title].slice(0, 72).join(""), initialPrompt,
      topic: !draft.trim() && picks.length === 1
        ? STUDIO_TEMPLATES.find(t => t.id === picks[0].id)?.topic ?? inferTopic(initialPrompt)
        : inferTopic(initialPrompt),
      missionId: missionId || null, ...(brandId ? { brandId } : {}) };
    const fingerprint = JSON.stringify(payload);
    if (intent.current?.fingerprint !== fingerprint) intent.current = { fingerprint, id: crypto.randomUUID() };
    submitting.current = true;
    try {
      const response = await command.mutateAsync({ action: "create_thread", requestId: intent.current.id, payload });
      created.current = true;
      onCreate?.(response.result);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        intent.current = null; setLoginRequired(true); onLoginRequired?.();
      }
      submitting.current = false;
    }
  }
  function toggle(text: string, id: string) {
    const adding = !picks.some(pick => pick.id === id);
    if (adding && prompt.length + (prompt ? 1 : 0) + text.length > 4000) {
      setTooLong(true);
      questionRef.current?.focus();
      return false;
    }
    setTooLong(false);
    setPicks(adding ? [...picks, { id, text }] : picks.filter(pick => pick.id !== id));
    questionRef.current?.focus();
    return adding;
  }
  function undoAddition() {
    if (picks.length) {
      setPicks(picks.slice(0, -1));
    } else if (beforeAddition) {
      setDraft(beforeAddition.draft);
      setPicks(beforeAddition.picks);
      if (beforeAddition.priorMission !== undefined) setMissionId(beforeAddition.priorMission);
      setBeforeAddition(null);
    }
    setTooLong(false);
    questionRef.current?.focus();
  }
  function chooseSkill(skillId: GrowthSkillId) {
    const prompts: Record<GrowthSkillId, [string, string]> = {
      image_diagnosis: [
        "幫我看這張圖，指出構圖、文字和可改善的地方。",
        "Review this image for composition, visible text and improvements.",
      ],
      post_review: [
        "幫我檢討這篇貼文；缺少的數字要清楚標示。",
        "Review this post and clearly mark unavailable metrics.",
      ],
      next_caption: [
        "根據這張圖，替我整理一篇真實、不誇大的下一篇文案。",
        "Draft a truthful next-post caption from this image.",
      ],
      next_growth_step: [
        "根據已確認的檢討，安排下一步可以實行的成長行動。",
        "Turn confirmed findings into one practical next growth step.",
      ],
    };
    toggle(tx(...prompts[skillId]), skillId);
  }
  if (loginRequired) return <StudioLoginRequired/>;
  return <div className="cs-start">
    {growth ? <GrowthCoachCard overview={growth} onAsk={askCoach} footer={review?.revisionChecklist || review?.growthExperiment || review?.sponsorKit ? <>
      {review.revisionChecklist && <RevisionChecklistCapsule overview={growth} client={review.revisionChecklist} brandId={brandId ?? null} onAsk={askCoach}/>}
      {review.growthExperiment && <GrowthExperimentCapsule overview={growth} client={review.growthExperiment} brandId={brandId ?? null} onAsk={askCoach} memory={review.memory}/>}
      {review.sponsorKit && <SponsorKitCapsule overview={growth} onAsk={askCoach}/>}
    </> : undefined}/> : growthState ? <GrowthCoachStateCard state={growthState} onRetry={onRetryGrowth} retrying={growthRetrying}/> : null}
    <form className="cs-composer" onSubmit={event => { event.preventDefault(); void start(); }}>
      {review?.campaign && <CampaignCapsule client={review.campaign} brandId={brandId ?? null}/>}
      <textarea id="studio-question" ref={questionRef} rows={3}
        aria-label={tx("想問甚麼？", "What would you like to ask?")} disabled={command.isPending}
        value={prompt} maxLength={4000}
        onChange={event => edit(event.target.value)}
        onKeyDown={event => {
          if (isToolShortcut(event) && actions && !command.isPending) {
            event.preventDefault();
            actions.show("tools");
            return;
          }
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
            event.preventDefault(); void start();
          }
        }}
        placeholder={tx("問問你的表現、品牌評語或下一個想法…", "Ask about your results, brand feedback or an idea…")}
      />
      {tooLong && <p role="alert" className="cs-overflow">
        {tx("請先縮短草稿，再加入內容。原文已保留。", "Shorten your draft to add this idea. Your text is unchanged.")}
      </p>}
      {prompt.length > 3600 && <small className="cs-count" aria-live="polite">{prompt.length}/4000</small>}
      <div className="cs-controls">
        {actions && <StudioToolButton disabled={command.isPending} onOpen={() => actions.show("tools")}/>}
        {actions && <button type="button" className="cs-icon cs-image-launch" aria-label={tx("圖片與文案", "Image & caption")} title={tx("圖片與文案", "Image & caption")} onClick={() => actions.show("images")}><ImagePlus/></button>}
        <label className="cs-mission"><ClipboardList/><span>{selected?.title || tx("選擇任務", "Mission")}</span><ChevronDown/>
          <select aria-label={tx("任務（可選）", "Mission (optional)")} value={missionId} disabled={command.isPending} onChange={event => {
            setMissionId(event.target.value);
            setBeforeAddition(current => current ? { ...current, priorMission: undefined } : null);
          }}>
            <option value="">{tx("自由討論", "No mission")}</option>
            {missions.data?.map(mission => <option key={mission.id} value={mission.id}>{mission.title}</option>)}
          </select>
        </label>
        {(picks.length > 0 || beforeAddition) && <button type="button" className="cs-quiet"
          disabled={command.isPending} onClick={undoAddition}><Undo2/>{tx("還原", "Undo")}</button>}
        <button className="cs-send" aria-label={tx("開始討論", "Start chatting")} disabled={!prompt.trim() || command.isPending}><ArrowUp/></button>
      </div>
    </form>
    {command.isPending && <p role="status">{tx("正在建立對話…", "Starting your chat…")}</p>}
    {command.isError && command.error instanceof ApiError && command.error.code === "studio_disabled" ? <StudioError>{tx("工作室對話尚未開放，你的文字已保留。你仍可照常完成任務。", "Studio chat isn't open yet. Your text is kept, and missions work as usual.")}</StudioError> : command.isError && <StudioError>{tx("未能建立對話，文字已保留。再按送出即可重試。", "Could not start your chat. Your draft is safe. Send again to retry.")}</StudioError>}
    <div className="cs-ideas" role="group" aria-label={tx("加入創作靈感，可多選", "Add one or more ideas")}>
      {STUDIO_TEMPLATES.slice(0, showAllTemplates ? STUDIO_TEMPLATES.length : 4).map(card => {
        const order = picks.findIndex(pick => pick.id === card.id);
        const label = tx(...(card.starterLabel ?? card.title));
        return <button type="button" className="cs-chip" key={card.id} aria-pressed={order >= 0} disabled={command.isPending}
          aria-label={card.starterLabel ? label + " · " + tx(...card.title) : label}
          onClick={() => {
            if (toggle(tx(...card.prompt), card.id) && !review) {
              trackActivationEvent("template_applied", { locale: lang, templateId: card.id, topic: card.topic });
            }
          }}>
          {order >= 0 ? <span className="cs-pick-order" aria-hidden="true">{order + 1}</span> : <card.icon aria-hidden="true"/>}
          {label}
        </button>;
      })}
      <button type="button" className="cs-quiet" aria-expanded={showAllTemplates} onClick={() => setShowAllTemplates(value => !value)}>
        {showAllTemplates ? tx("收起靈感", "Show fewer") : tx("更多", "More")}<ChevronDown/>
      </button>
    </div>
    {showAllTemplates && <GrowthSkillCards onChooseSkill={chooseSkill} selectedIds={picks.map(pick => pick.id)} disabled={command.isPending}/>}
    {!showAllTemplates && actions?.resume && <button className="hub-resume" onClick={()=>actions.show("work")}>
      <span className="hub-resume-icon"><ListChecks/></span>
      <span><small>{tx("繼續任務","Continue working")}</small><strong>{actions.resume.missions.title}</strong></span>
      <ArrowRight/>
    </button>}
  </div>;
}
