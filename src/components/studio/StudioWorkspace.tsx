import { useEffect, useEffectEvent, useLayoutEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { extendDraft, isToolShortcut, useStudioActions } from "./studioActions";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Brain, Check, FileText, ListChecks, MessageCircle, Paperclip, Plus, Sparkles, StickyNote, Undo2, X } from "lucide-react";
import { useStudioReview } from "@/lib/studio/review";
import { STUDIO_SKILL_PLANNER_PREVIEW } from "@/lib/features";
import { createStudioSkillPlanClient } from "@/lib/studio/skillPlanClient";
import { apiFetch as liveRequest, ApiError, getWorkspaceSlug } from "@/lib/api";
import { fetchAssistantProgress, useAssistantChat, useMe, useMyMissions, type AssistantReply } from "@/lib/queries/kocmax";
import { assistantChatWithFallback } from "@/lib/assistantStream";
import type { ActiveMissionWorkspace } from "@/lib/activeMission";
import { sourceExcerpts, sourceExcerptLimit } from "@/lib/studio/sourceExcerpts";
import { buildSharedCaption } from "@/lib/studio/policy";
import { copySavedBrief } from "@/lib/studio/savedOutputs";
import { CHAT_NOTE_LIMIT, CHAT_NOTES_MAX, chatNotesKey, readChatNotes, writeChatNotes, type StudioChatNote } from "@/lib/studio/chatNotes";
import { SavedOutputCards } from "./SavedOutputCards";
import { useStudioCommand, useStudioGrowthOverview, useRefreshThreadTitle, useStudioThread, useStudioThreads, studioKeys } from "@/lib/studio/queries";
import type { ReviewStepLink, StudioBrief, StudioDetail, StudioSection, StudioShare } from "@/lib/studio/types";
import type { GrowthSkillId } from "@/lib/creatorGrowth/skillManifest";
import { IntegrationSourcePanel } from "../integrations/IntegrationSourcePanel";
import { GrowthImageWorkspaceEntry } from "./GrowthImageWorkspaceEntry";
import { StudioSkillSummary } from "./StudioSkillSummary";
import { StudioStarter } from "./StudioHome";
import { Sprout, StudioToolButton, StudioError, StudioLoginRequired, StudioProgress, useStudioText } from "./StudioPrimitives";

import { StudioTranscript, ToolSummary } from "./StudioTranscript";
import { StudioMessageSearch } from "./StudioMessageSearch";
import { StudioConversationOutline } from "./StudioConversationOutline";
import { StudioNotes } from "./StudioNotes";
import { BriefWorkspace } from "./BriefWorkspace";
import { BriefSections, type AcceptedDraftEdit, type RemovedSection } from "./BriefSections";
import { BriefPreview } from "./BriefPreview";
import { BriefCoach } from "./BriefCoach";
import { CampaignCapsule, type CampaignUndoAction } from "./CampaignCapsule";
import { CampaignPlanCard } from "./CampaignPlanCard";
import type { CreatorGrowthOverview } from "@/lib/studio/growthCoach";
import { briefCoachIssues } from "@/lib/studio/briefCoach";
import {
  campaignDraftFromContext,
  suggestCampaignContext,
  suggestCampaignContextUpdate,
} from "@/lib/studio/campaignContextSuggestion";
import type { CampaignContext } from "@/lib/planning/campaignContext";
import { buildCampaignBriefTemplates } from "@/lib/studio/campaignBrief";
import { campaignPlanBriefSection, type CampaignPlan } from "@/lib/studio/campaignPlan";
import { StudioFrame } from "./StudioFrame";
import { StudioContextStrip, StudioResumeRecent } from "./StudioContext";
import { StudioBrandSettings, StudioDialog } from "./StudioBrandSettings";
import { MemoryHub } from "./MemoryHub";
import { useMemoryHub, type MemoryHubController } from "./useMemoryHub";
import { defaultBrand, MAX_MEMORIES, MEMORY_LENGTH, type StudioBrand } from "@/lib/studio/brand";
import { memoryCategories, memoryCategoryFor, memoryCategoryNames, memoryTextKey, type MemoryCategory } from "@/lib/studio/memory";
import { SkillPlanCard } from "./SkillPlanCard";
import { buildPlanContinuation, type PlanContinuation, type PlanStepResult, type StudioPlan } from "@/lib/studio/skillPlan";
import { brandTerms } from "@/lib/studio/brandProtection";
import { useI18n } from "@/lib/i18n";
import { parseEdit } from "@/lib/studio/selectionRewrite";
import { maxBriefSections, replySections } from "@/lib/studio/revision";
import { followUps, memoryCandidate, nextSkillHint, refreshedThreadTitle, splitChoices } from "@/lib/studio/conversation";
import {
  briefDraftKey,
  clearBriefDraft,
  composerDraftKey,
  readCachedBriefDraft,
  readComposerDraft,
  writeBriefDraft,
  writeComposerDraft,
  type CachedBriefDraft,
} from "@/lib/studio/draftCache";
import { shouldOfferDraftRescue, type ClearedDraft } from "@/lib/studio/draftRescue";
import {
  forgetLastWork,
  lastWorkKey,
  readLastWork,
  recoverBriefDraft,
  rememberLastWork,
  type StudioDraftPane,
  type StudioDraftScope,
} from "@/lib/studio/lastWork";

const previewPlanClient = STUDIO_SKILL_PLANNER_PREVIEW ? createStudioSkillPlanClient() : undefined;

type ReplyFailure = Readonly<{
  threadId: string;
  message: string;
  kind: "outcome_unknown" | "not_started" | "transient";
  code?: string;
}>;

export function StudioWorkspace({ threadId, newBrandId, skill, autoSend, resumePane }: {
  threadId?: string; newBrandId?: string; skill?: GrowthSkillId; autoSend?: boolean; resumePane?: StudioDraftPane;
}) {
  const review = useStudioReview();
  const me = useMe(review?.request);
  return <OwnerStudio key={`${getWorkspaceSlug()}:${me.data?.id}`} me={me} threadId={threadId}
    newBrandId={newBrandId} skill={skill} autoSend={autoSend} resumePane={resumePane}/>;
}

function OwnerStudio({ threadId, newBrandId, skill, autoSend, resumePane, me }: {
  threadId?: string; newBrandId?: string; skill?: GrowthSkillId; autoSend?: boolean; resumePane?: StudioDraftPane; me: ReturnType<typeof useMe>;
}) {
  const tx = useStudioText(), client = useQueryClient(), navigate = useNavigate();
  const review = useStudioReview();
  const apiFetch = review?.request ?? liveRequest;
  const owner = me.data?.id;
  const detail = useStudioThread(threadId ?? "", owner);
  const titleMutation = useRefreshThreadTitle();
  const brandId = (threadId ? detail.data?.thread.brand_id : newBrandId) ?? null;
  const resumeScope = useMemo<StudioDraftScope>(
    () => ({ workspace: getWorkspaceSlug(), owner: owner ?? "pending", brandId: brandId ?? null }),
    [owner, brandId],
  );
  const [cursor, setCursor] = useState({ brandId, page: 0 });
  const page = cursor.brandId === brandId ? cursor.page : 0;
  const [historySearchInput, setHistorySearchInput] = useState("");
  const [historyQuery, setHistoryQuery] = useState("");
  useEffect(() => {
    const query = historySearchInput.trim();
    const timer = window.setTimeout(() => {
      setHistoryQuery(query);
      setCursor(current => current.page === 0 ? current : { ...current, page: 0 });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [historySearchInput]);
  useEffect(() => {
    setHistorySearchInput("");
    setHistoryQuery("");
  }, [brandId]);
  // Searching or paging the history must not change which chat "continue" offers.
  const latest = useStudioThreads(0, !!owner && !threadId, brandId, owner);
  const history = useStudioThreads(page, !!owner && (!threadId || !!detail.data), brandId, owner, historyQuery);
  const growthVisible = Boolean(owner) && (!threadId || Boolean(review?.growthExperiment || review?.revisionChecklistThread));
  const growthOverview = useStudioGrowthOverview(growthVisible, owner);
  const growthState = !growthVisible ? null : growthOverview.isError ? "unavailable" as const : growthOverview.data ? null : growthOverview.isPending ? "loading" as const : null;
  const brandKey = ["studio", "brands", getWorkspaceSlug(), owner] as const;
  const profiles = useQuery({ queryKey: brandKey, enabled: !!owner, retry: false,
    queryFn: () => apiFetch<{ available?: boolean; brands: StudioBrand[] }>("/studio/brands") });
  const brandsAvailable = profiles.data?.available !== false;
  const saved = profiles.data?.brands ?? [];
  const brands = [saved.find(b => b.id === null) ?? defaultBrand, ...saved.filter(b => b.id !== null)];
  const brand = brandsAvailable && !profiles.isError && !profiles.isPending ? brands.find(b => b.id === brandId) : undefined;
  const memoryHub = useMemoryHub(review?.memory, brand?.id);
  const [memoryHubOpen, setMemoryHubOpen] = useState(false);
  const memoryTrigger = useRef<HTMLElement | null>(null);
  const [settings, setSettings] = useState<{ brand: StudioBrand; adding: boolean; memory?: string; messageId?: string; openMemory?: boolean } | null>(null);
  // Keep skips local. Approved suggestions also survive a fresh sign-in via the brand profile.
  const [reviewed, setReviewed] = useState<ReadonlySet<string>>(() => new Set());
  const [created, setCreated] = useState<{ id: string; owner?: string } | null>(null);
  const [commandLoginRequired, setCommandLoginRequired] = useState(false);
  const [titleError, setTitleError] = useState("");
  const loginRequired = [me, history, profiles, ...(threadId ? [detail] : [])].some(query =>
    query.isError && query.error instanceof ApiError && query.error.status === 401);
  useEffect(() => { if (loginRequired) setCommandLoginRequired(true); }, [loginRequired]);
  if (loginRequired || commandLoginRequired) return <StudioLoginRequired/>;
  const onLoginRequired = () => setCommandLoginRequired(true);
  function openMemoryHub(trigger?: HTMLElement) {
    memoryTrigger.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setMemoryHubOpen(true);
  }
  function closeMemoryHub() {
    setMemoryHubOpen(false);
    window.setTimeout(() => {
      const fallback = document.querySelector<HTMLElement>("[data-memory-trigger]");
      (memoryTrigger.current ?? fallback)?.focus();
    }, 0);
  }
  async function setMemoryEnabled(enabled: boolean) {
    if (!brand) throw new Error("brand_unavailable");
    try {
      const result = await apiFetch<StudioBrand>("/studio/brands", {
        method: "PUT",
        body: JSON.stringify({ ...brand, profile: { ...brand.profile, memoryEnabled: enabled } }),
      });
      client.setQueryData(brandKey, { brands: [...saved.filter(b => b.id !== result.id), result] });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onLoginRequired();
      throw error;
    }
  }
  const unavailable = detail.error instanceof ApiError && [403, 404].includes(detail.error.status);
  const readError = unavailable ? <StudioError>
    <p>{tx("目前無法開啟這段討論。你可以返回工作室，繼續自己的創作。", "This chat is unavailable. Return to your studio to continue creating.")}</p>
    <Link to="/creator" className="s-btn">{tx("返回我的工作室", "Return to my studio")}</Link>
  </StudioError> : <StudioError onRetry={() => void detail.refetch()}/>;
  function selectBrand(id: string | null) {
    setHistorySearchInput("");
    setHistoryQuery("");
    setCursor({ brandId: id, page: 0 });
    void navigate({ to: "/creator", search: id ? { brand: id } : {} });
  }
  function finishSuggestion(messageId: string) {
    setReviewed(previous => new Set(previous).add(messageId));
  }
  function openSettings(adding: boolean, memory?: string, messageId?: string) {
    if (!brand) { void profiles.refetch(); return; }
    setSettings({ adding, memory, messageId, brand: adding ? { ...defaultBrand, id: crypto.randomUUID() } : brand });
  }
  const rawName = me.data?.display_name?.trim();
  const name = rawName && !rawName.includes("@") ? rawName : null;
  const current = threadId && !detail.isError && detail.data?.thread.id === threadId ? detail.data : undefined;
  async function describeThread() {
    if (!current || titleMutation.isPending) return;
    setTitleError("");
    const next = refreshedThreadTitle(current.messages, current.thread.title);
    if (next === current.thread.title) return;
    try {
      await titleMutation.mutateAsync({ id: current.thread.id, title: next });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) { setCommandLoginRequired(true); return; }
      setTitleError(tx("未能重新命名，標題仍保留。", "Couldn't rename; the title is unchanged."));
    }
  }
  async function renameThread(title: string) {
    if (!current || titleMutation.isPending) return false;
    setTitleError("");
    try {
      await titleMutation.mutateAsync({ id: current.thread.id, title });
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setCommandLoginRequired(true);
        return false;
      }
      return false;
    }
  }
  return <StudioFrame me={me.data} onLoginRequired={onLoginRequired} brands={brandsAvailable ? brands : []} brandId={brandId} activeBrand={brand} brandError={profiles.isError}
      onBrand={selectBrand} onSettings={openSettings} thread={current?.thread} threads={history.data?.threads}
      historySearch={historySearchInput} onHistorySearch={setHistorySearchInput}
      page={page} hasNext={history.data?.nextPage != null} onPage={page => setCursor({ brandId, page })}
      onRetry={history.isError ? () => void history.refetch() : undefined}
      onDescribeThread={current && current.messages.length > 0 ? () => void describeThread() : undefined}
      describePending={titleMutation.isPending} describeError={titleError}
      onRenameThread={current ? renameThread : undefined}>
    {profiles.isError && <StudioError onRetry={() => void profiles.refetch()}>{tx("未能載入品牌設定。", "Could not load brand settings.")}</StudioError>}
    {me.isError ? <StudioError onRetry={() => void me.refetch()}/> :
      me.isPending || (threadId && detail.isPending) ? <p role="status">{tx("正在打開對話…", "Opening chat…")}</p> :
      threadId && detail.isError ? readError :
      current ? <ThreadContent key={`${threadId}:${owner}`} detail={current} skill={skill} growth={growthOverview.data}
        autoSend={autoSend || (created?.id === current.thread.id && created.owner === owner)}
        resumePane={resumePane}
        onStart={() => setCreated(null)} identityKey={owner ?? "pending"} onLoginRequired={onLoginRequired}
        brand={brand} reviewed={reviewed} skipSuggestion={finishSuggestion}
        remember={(value, messageId) => openSettings(false, value, messageId)}
        manageMemory={() => brand && setSettings({brand, adding: false, openMemory: true})}
        memoryHub={memoryHub.available && brand ? memoryHub : undefined}
        onOpenMemoryHub={openMemoryHub}/> :
      brandId && !brand && !profiles.isPending ? <StudioError><Link to="/creator">{tx("返回我的工作室", "Return to my studio")}</Link></StudioError> :
      <section className="cs-welcome">
        <Sprout/>
        <h1>{name ? tx(`${name}，今天想創作些甚麼？`, `What will you create today, ${name}?`) : tx("今天，想創作些甚麼？", "What will you create today?")}</h1>
        {brand && <StudioContextStrip brand={brand} onManage={() => openSettings(false)} onSetup={() => openSettings(false)}/>}
        <StudioResumeRecent key={lastWorkKey(resumeScope)} scope={resumeScope} threads={latest.data?.threads}
          onLoginRequired={onLoginRequired}/>
        <StudioStarter key={`${owner}:${brandId}`} brandId={brandId} onLoginRequired={onLoginRequired} growth={growthOverview.isError ? undefined : growthOverview.data} growthState={growthState} growthRetrying={growthOverview.isFetching === true} onRetryGrowth={typeof growthOverview.refetch === "function" ? () => { void growthOverview.refetch().catch(() => undefined); } : undefined}
          onCreate={thread => {
            setHistorySearchInput(""); setHistoryQuery("");
            setCreated({ id: thread.id, owner }); setCursor({ brandId, page: 0 });
            void navigate({ to: "/creator", search: { c: thread.id } });
          }}/>
      </section>}
    {brandsAvailable && settings && <StudioBrandSettings {...settings} onLoginRequired={onLoginRequired} onClose={() => setSettings(null)}
      memoryHub={memoryHub.available && !settings.adding ? {
        activeCount: memoryHub.memories.filter(memory => memory.status === "active").length,
        enabled: settings.brand.profile.memoryEnabled !== false,
        onOpen: () => {
          setSettings(null);
          memoryTrigger.current = document.querySelector<HTMLElement>("[data-memory-trigger]");
          setMemoryHubOpen(true);
        },
      } : undefined}
      onSaved={result => {
        client.setQueryData(brandKey, { brands: [...saved.filter(b => b.id !== result.id), result] });
        if (settings.messageId) finishSuggestion(settings.messageId);
        setSettings(null);
        if (settings.adding) selectBrand(result.id);
      }}/>}
    {brandsAvailable && memoryHub.available && memoryHubOpen && brand &&
      <MemoryHub brandName={brand.profile.name} enabled={brand.profile.memoryEnabled !== false} hub={memoryHub}
        onToggleEnabled={setMemoryEnabled} onClose={closeMemoryHub}/>}
  </StudioFrame>;
}

function progressLabel(step: string, tx: (zh: string, en: string) => string) {
  if (step === "thinking") return tx("正在理解你的問題…", "Understanding your question…");
  if (step === "skills") return tx("正在準備資料技能…", "Preparing data skills…");
  if (step === "answering") return tx("正在整理回覆…", "Writing the answer…");
  if (step.startsWith("tool:")) {
    const name = step.slice(5);
    if (name.startsWith("mcp__")) {
      const server = name.split("__")[1] ?? "";
      return tx("使用 " + server + " 技能…", "Using the " + server + " skill…");
    }
    return tx("查閱你的帳戶資料…", "Checking your account data…");
  }
  return tx("正在處理…", "Working…");
}

type MemorySuggestionState =
  | { messageId: string; phase: "edit"; requestId: string; text: string; category: MemoryCategory; saving: boolean; error: string }
  | { messageId: string; phase: "saved" };

type PlanState = {
  plan: StudioPlan;
  message: string;
  requestId: string;
  instruction?: string;
  phase: "preview" | "running" | "complete";
  results?: PlanStepResult[];
  error?: string;
  requiresReplan?: boolean;
  replanning?: boolean;
  continued?: boolean;
  continuation?: PlanContinuation;
  recoveryRef?: string;
  previousCompleted?: PlanState;
};

type DiscardedBriefDraft = {
  threadId: string;
  revision: number;
  sections: StudioSection[];
  baselineFingerprint: string;
  copiedFromVersion: number | null;
  focusId: string | null;
};

function cloneBriefSections(sections: StudioSection[]): StudioSection[] {
  return sections.map(section => ({ id: section.id, text: section.text, sourceIds: [...section.sourceIds] }));
}

function firstBriefChangeId(next: StudioSection[], baseline: StudioSection[]): string | null {
  for (let index = 0; index < Math.max(next.length, baseline.length); index += 1) {
    const current = next[index];
    const saved = baseline[index];
    if (!current) return saved?.id ?? null;
    if (!saved || saved.id !== current.id || saved.text !== current.text ||
      saved.sourceIds.length !== current.sourceIds.length ||
      saved.sourceIds.some((id, sourceIndex) => id !== current.sourceIds[sourceIndex])) {
      return current.id;
    }
  }
  return next[0]?.id ?? null;
}

function briefSourcesAvailable(sections: StudioSection[], sources: StudioDetail["sources"], threadId: string) {
  return sections.every(section => section.sourceIds.every(id => {
    const matches = sources.filter(source => source.id === id);
    return matches.length === 1 && matches[0].thread_id === threadId && !matches[0].revoked_at;
  }));
}

type BriefConflict = Readonly<{
  draft: CachedBriefDraft;
  saved: StudioBrief;
  withheld: number;
}>;

type InitialDraftRecovery = Readonly<{
  pane: StudioDraftPane;
  restored: CachedBriefDraft | null;
  conflict: BriefConflict | null;
  withheld: number;
}>;

/** Reads the tab pointer only for this verified owner and brand, then binds drafts to the server revision. */
function initialDraftRecovery(
  detail: StudioDetail, latest: StudioBrief | undefined, draftKey: string,
  scope: StudioDraftScope, requestedPane?: StudioDraftPane,
): InitialDraftRecovery {
  const pointer = readLastWork(scope);
  const last = pointer?.threadId === detail.thread.id ? pointer : undefined;
  const cached = readCachedBriefDraft(draftKey);
  const recovered = cached ? recoverBriefDraft(cached.sections, detail.sources, detail.thread.id) : null;
  let restored: CachedBriefDraft | null = null;
  let conflict: BriefConflict | null = null;
  let withheld = 0;
  if (cached && recovered?.sections.length) {
    const safe = { ...cached, sections: recovered.sections };
    if (cached.revision === detail.thread.revision) {
      restored = safe;
      withheld = recovered.withheld;
    } else if (requestedPane === "brief" && last?.pane === "brief" && latest &&
      cached.revision < detail.thread.revision) {
      conflict = { draft: safe, saved: latest, withheld: recovered.withheld };
    }
  }
  const pane: StudioDraftPane = last?.pane === "brief" && ((restored && !requestedPane) ||
    ((restored || conflict) && requestedPane === "brief")) ? "brief" : "chat";
  return { pane, restored, conflict, withheld };
}

function ThreadContent({ detail, skill, growth, autoSend, resumePane, onStart, identityKey, onLoginRequired, brand, remember, manageMemory, memoryHub, onOpenMemoryHub, reviewed, skipSuggestion }: {
  detail: StudioDetail; skill?: GrowthSkillId; growth?: CreatorGrowthOverview; autoSend?: boolean; onStart: () => void;
  resumePane?: StudioDraftPane;
  identityKey: string; onLoginRequired: () => void; brand?: StudioBrand;
  reviewed: ReadonlySet<string>; skipSuggestion: (messageId: string) => void;
  manageMemory: () => void;
  remember: (value: string, messageId: string) => void;
  memoryHub?: MemoryHubController;
  onOpenMemoryHub: (trigger?: HTMLElement) => void;
}) {
  const { lang } = useI18n();
  const review = useStudioReview();
  const GrowthExperimentThread = review?.growthExperimentThread;
  const RevisionChecklistThread = review?.revisionChecklistThread;
  const planClient = review?.plan ?? previewPlanClient;
  const apiFetch = review?.request ?? liveRequest;
  const scrollArea = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const memoryEditor = useRef<HTMLFormElement>(null);
  const [finding, setFinding] = useState(false);
  const [outlining, setOutlining] = useState(false);
  const targetMessage = useRef<string | null>(null);
  const outlineTrigger = useRef<HTMLElement | null>(null);
  const findTrigger = useRef<HTMLElement | null>(null);
  const restoreFindFocus = useRef(false);
  const [following, setFollowing] = useState(true);
  const [selection, setSelection] = useState<{ answer: string; base: string; items: string[]; mixing: boolean } | null>(null);
  const [beforeAddition, setBeforeAddition] = useState<{ input: string; selection: typeof selection; onUndo?: () => void } | null>(null);
  const [tooLong, setTooLong] = useState(false);
  const [memorySuggestion, setMemorySuggestion] = useState<MemorySuggestionState | null>(null);
  const memoryEditingId = memorySuggestion?.phase === "edit" ? memorySuggestion.messageId : null;
  useEffect(() => {
    if (!memoryEditingId) return;
    memoryEditor.current?.scrollIntoView?.({ block: "nearest" });
    memoryEditor.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus({ preventScroll: true });
  }, [memoryEditingId]);
  const [planState, setPlanState] = useState<PlanState | null>(null);
  const [planChecking, setPlanChecking] = useState(false);
  const [recoveringPlan, setRecoveringPlan] = useState<string | null>(null);
  function clearSuggestions() {
    setSelection(null);
    setBeforeAddition(null);
    setTooLong(false);
  }
  const tx = useStudioText(), client = useQueryClient();
  const draftScope = useMemo<StudioDraftScope>(() => ({
    workspace: getWorkspaceSlug(), owner: identityKey, brandId: detail.thread.brand_id ?? null,
  }), [identityKey, detail.thread.brand_id]);
  const composerDraftCacheKey = composerDraftKey(draftScope.workspace, identityKey, detail.thread.id);
  const latest = detail.briefs.reduce<StudioBrief | undefined>((best, brief) => !best || brief.version > best.version ? brief : best, undefined);
  const draftCacheKey = briefDraftKey(draftScope.workspace, identityKey, detail.thread.id);
  const [recovery] = useState(() => initialDraftRecovery(detail, latest, draftCacheKey, draftScope, resumePane));
  const [tab, setTab] = useState<"chat"|"evidence"|"brief"|"skill"|"notes">(skill ? "skill" : recovery.pane);
  const [input, setInput] = useState(() =>
    readComposerDraft(composerDraftCacheKey) ?? (detail.messages.length ? "" : detail.thread.initial_prompt ?? ""));
  const notesCacheKey = chatNotesKey(getWorkspaceSlug(), identityKey, detail.thread.id);
  const [notes, setNotes] = useState<StudioChatNote[]>(() => readChatNotes(notesCacheKey));
  useEffect(() => writeChatNotes(notesCacheKey, notes), [notesCacheKey, notes]);
  const [clearedDraft, setClearedDraft] = useState<ClearedDraft | null>(null);
  const composerSelection = useRef({ start: input.length, end: input.length });
  const threadElement = useRef<HTMLDivElement>(null);
  const briefPosition = useRef(0);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const element = threadElement.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const resize = () => setWide(element.clientWidth >= 880);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const briefOpen = tab === "brief";
  const split = briefOpen && wide;
  const chatVisible = tab === "chat" || split;
  const [growthDirty, setGrowthDirty] = useState(false);
  const chat = useAssistantChat(), command = useStudioCommand<StudioBrief | StudioShare>();
  const [localRevision, setLocalRevision] = useState(detail.thread.revision);
  const sourceTrigger = useRef<HTMLButtonElement | null>(null);
  const [sourceChoice, setSourceChoice] = useState<string | null>(null);
  const [discardedDraft, setDiscardedDraft] = useState<DiscardedBriefDraft | null>(null);
  const [campaignContext, setCampaignContext] = useState<CampaignContext | null>(null);
  const [activeCampaignPlan, setActiveCampaignPlan] = useState<CampaignPlan | null>(() => review?.campaignPlan?.current(detail.thread.id) ?? null);
  const [campaignAngle, setCampaignAngle] = useState<{ planId: string; campaignVersion: string; text: string } | null>(null);
  const [campaignHook, setCampaignHook] = useState<{ planId: string; campaignVersion: string; angle: string; text: string } | null>(null);
  const [directionReady, setDirectionReady] = useState(false);
  const [linkedPlanStep, setLinkedPlanStep] = useState<ReviewStepLink | null>(null);
  const [campaignSuggestionOpen, setCampaignSuggestionOpen] = useState(Boolean(review?.campaignPlan));
  const [campaignOpenSignal, setCampaignOpenSignal] = useState(0);
  const campaignReturnFocus = useRef<HTMLButtonElement | null>(null);
  const [campaignUndo, setCampaignUndo] = useState<CampaignUndoAction | null>(null);
  const campaignUndoFocus = useRef<HTMLButtonElement | null>(null);
  const restored = recovery.restored;
  const [sections, setSections] = useState<StudioSection[]>(restored?.sections ?? latest?.sections ?? []);
  const [restoreNotice, setRestoreNotice] = useState(Boolean(restored));
  const [withheldNotice, setWithheldNotice] = useState(Boolean(restored && recovery.withheld > 0));
  const [briefConflict, setBriefConflict] = useState<BriefConflict | null>(recovery.conflict);
  const [appliedReply, setAppliedReply] = useState(0);
  const [replyChoice, setReplyChoice] = useState<{ parts: string[]; answer: string; revision: number } | null>(null);
  const focusAdded = useRef<string | null>(null);
  const [removedSection, setRemovedSection] = useState<RemovedSection | null>(null);
  const [acceptedEdit, setAcceptedEdit] = useState<AcceptedDraftEdit | null>(null);
  const [selected, setSelected] = useState<string[]>([]), [confirmed, setConfirmed] = useState(false), [feedback, setFeedback] = useState("");
  const [briefCopy, setBriefCopy] = useState<"idle" | "done" | "failed">("idle");
  const [sourceOpen, setSourceOpen] = useState(false), [submissionId, setSubmissionId] = useState(""), [workItemId, setWorkItemId] = useState("");
  const [receipt, setReceipt] = useState<StudioShare | null>(null);
  const [pendingChat, setPendingChat] = useState<{
    id: string; message: string; locale: string; step: ReviewStepLink | null;
  } | null>(null);
  const matchingPlan = campaignContext && activeCampaignPlan?.campaignId === campaignContext.id
    && activeCampaignPlan.campaignVersion === campaignContext.contextVersion ? activeCampaignPlan : null;
  function currentStep(link: ReviewStepLink | null) {
    if (!link || !matchingPlan || link.planId !== matchingPlan.id || link.campaignVersion !== matchingPlan.campaignVersion) return null;
    return matchingPlan.steps.find(step => step.id === link.stepId && step.text === link.stepText && !step.done) ?? null;
  }
  const linkedDraftStep = currentStep(linkedPlanStep);
  const activeCampaignAngle = campaignAngle && matchingPlan && campaignAngle.planId === matchingPlan.id
    && campaignAngle.campaignVersion === matchingPlan.campaignVersion ? campaignAngle.text : null;
  const activeCampaignHook = campaignHook && matchingPlan && activeCampaignAngle
    && campaignHook.planId === matchingPlan.id && campaignHook.campaignVersion === matchingPlan.campaignVersion
    && campaignHook.angle === activeCampaignAngle ? campaignHook.text : null;
  useEffect(() => {
    if (directionReady || !campaignContext) return;
    const stored = review?.campaignPlan?.currentDirection?.(detail.thread.id) ?? null;
    if (stored && activeCampaignPlan && stored.planId === activeCampaignPlan.id
      && stored.campaignVersion === campaignContext.contextVersion) {
      setCampaignAngle({ planId: stored.planId, campaignVersion: stored.campaignVersion, text: stored.angle });
      setCampaignHook(stored.hook ? {
        planId: stored.planId, campaignVersion: stored.campaignVersion, angle: stored.angle, text: stored.hook,
      } : null);
    }
    setDirectionReady(true);
  }, [campaignContext, directionReady, review?.campaignPlan, activeCampaignPlan, detail.thread.id]);
  useEffect(() => {
    if (!directionReady) return;
    if (!activeCampaignAngle) setCampaignAngle(null);
    if (!activeCampaignHook) setCampaignHook(null);
    if (!linkedDraftStep) setLinkedPlanStep(null);
    if (!activeCampaignAngle) review?.campaignPlan?.clearDirection?.(detail.thread.id);
  }, [directionReady, activeCampaignAngle, activeCampaignHook, linkedDraftStep, review?.campaignPlan, detail.thread.id]);
  const [streaming, setStreaming] = useState(false);
  const [streamPreview, setStreamPreview] = useState("");
  const [partialContinuation, setPartialContinuation] = useState<string | null>(null);
  const [replyFailure, setReplyFailure] = useState<ReplyFailure | null>(null);
  useEffect(() => {
    setReplyFailure(current => current && current.threadId !== detail.thread.id ? null : current);
  }, [detail.thread.id]);
  function replaceInput(value: string) {
    setClearedDraft(null);
    setInput(value);
    composerSelection.current = { start: value.length, end: value.length };
  }
  function restoreClearedDraft() {
    if (!clearedDraft) return;
    const rescued = clearedDraft;
    replaceInput(rescued.text);
    setReplyFailure(null);
    requestAnimationFrame(() => {
      const field = composer.current;
      if (!field) return;
      const start = Math.max(0, Math.min(rescued.selectionStart, rescued.text.length));
      const end = Math.max(start, Math.min(rescued.selectionEnd, rescued.text.length));
      field.focus({ preventScroll: true });
      field.setSelectionRange(start, end);
      composerSelection.current = { start, end };
    });
  }
  function rememberComposerSelection(field: HTMLTextAreaElement) {
    if (!field.value) return;
    composerSelection.current = {
      start: field.selectionStart ?? field.value.length,
      end: field.selectionEnd ?? field.value.length,
    };
  }
  const [requestCheck, setRequestCheck] = useState<{ id: string; message: string } | null>(null);
  const [checkingRequest, setCheckingRequest] = useState(false);
  const [ephemeral, setEphemeral] = useState<Array<{ id: string; role: "user" | "assistant"; content: string; pending?: boolean }>>([]);
  const [pendingProposals, setPendingProposals] = useState<Array<{ kind: "brief"; sections: string[]; token?: string }>>([]);
  const [proposalSaving, setProposalSaving] = useState<number | null>(null);
  const [proposalError, setProposalError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const sentInitial = useRef(false);
  useEffect(() => {
    if (!chat.isPending && !streaming) { setElapsed(0); return; }
    const timer = setInterval(() => setElapsed(value => value + 1), 1000);
    return () => clearInterval(timer);
  }, [chat.isPending, streaming]);
  const progress = useQuery({
    queryKey: ["assistant", "progress", pendingChat?.id ?? "none"],
    queryFn: () => fetchAssistantProgress(pendingChat!.id),
    enabled: !review && Boolean(pendingChat && (chat.isPending || streaming)),
    retry: false,
    refetchInterval: 800,
  });
  const latestStep = progress.data?.steps?.at(-1)?.step ?? "";
  const [usedTools, setUsedTools] = useState<string[]>([]);
  const [usedToolDetails, setUsedToolDetails] = useState<Array<{ tool: string; server: string | null; outcome: string | null; duration_ms: number | null }>>([]);
  const pendingCommand = useRef<{ fingerprint: string; requestId: string } | null>(null);
  const [commandOutstanding, setCommandOutstanding] = useState(false);
  const [pendingCopyId, setPendingCopyId] = useState<string | null>(null);
  const [copiedFromVersion, setCopiedFromVersion] = useState<number | null>(null);
  const [savedCopy, setSavedCopy] = useState<{ fingerprint: string; revision: number } | null>(null);
  const copyTrigger = useRef<HTMLElement | null>(null);
  const briefHeading = useRef<HTMLHeadingElement | null>(null);
  const focusCopied = useRef(false);
  useEffect(() => {
    if (tab !== "brief") return;
    if (focusAdded.current) {
      document.getElementById("brief-" + focusAdded.current)?.focus();
      focusAdded.current = null;
    } else if (focusCopied.current) {
      briefHeading.current?.focus();
      focusCopied.current = false;
    }
  });
  const my = useMyMissions(undefined, review?.request);
  const workspace = useQuery({ queryKey:["active-mission",submissionId], queryFn:() => apiFetch<ActiveMissionWorkspace>(`/my-missions/${submissionId}/workspace`), enabled:Boolean(submissionId) });
  const workItem = workspace.data?.workItems.find(i => i.id === workItemId);
  const activeSources = detail.sources.filter(s => !s.revoked_at);
  const sectionFingerprint = JSON.stringify(sections);
  const dirty = sectionFingerprint !== (savedCopy && detail.thread.revision <= savedCopy.revision ? savedCopy.fingerprint : JSON.stringify(latest?.sections ?? []));
  const previousComposerDraft = useRef(input);
  const previousBriefWork = useRef({ fingerprint: sectionFingerprint, dirty });
  // Keep unsaved brief edits across a reload in this tab. A successful save
  // clears the cached draft; a stale revision is rejected on restore.
  useEffect(() => {
    if (!dirty) {
      if (!briefConflict) clearBriefDraft(draftCacheKey);
      return;
    }
    writeBriefDraft(draftCacheKey, localRevision, sections);
  }, [dirty, sections, draftCacheKey, localRevision, briefConflict]);
  // Only an acknowledged local source action can carry a draft to its next revision.
  // A remote update must still go through the existing conflict review.
  function advanceSourceRevision() {
    setLocalRevision(current => current === detail.thread.revision ? current + 1 : current);
  }
  useEffect(() => { writeComposerDraft(composerDraftCacheKey, input); }, [input, composerDraftCacheKey]);
  // Record only edits after mount. Restoring a draft or viewing a thread is not new work.
  useEffect(() => {
    if (previousComposerDraft.current === input) return;
    previousComposerDraft.current = input;
    if (input.trim() && input.length <= 4000) {
      rememberLastWork(draftScope, detail.thread.id, "chat");
      return;
    }
    const current = readLastWork(draftScope);
    if (current?.threadId !== detail.thread.id || current.pane !== "chat") return;
    if (dirty) rememberLastWork(draftScope, detail.thread.id, "brief");
    else forgetLastWork(draftScope, { threadId: detail.thread.id, pane: "chat" });
  }, [input, dirty, detail.thread.id, draftScope]);
  useEffect(() => {
    const previous = previousBriefWork.current;
    if (previous.fingerprint === sectionFingerprint && previous.dirty === dirty) return;
    previousBriefWork.current = { fingerprint: sectionFingerprint, dirty };
    if (dirty) {
      if (previous.fingerprint !== sectionFingerprint) rememberLastWork(draftScope, detail.thread.id, "brief");
      return;
    }
    if (!previous.dirty) return;
    const current = readLastWork(draftScope);
    if (current?.threadId !== detail.thread.id || current.pane !== "brief") return;
    if (readComposerDraft(composerDraftCacheKey)) rememberLastWork(draftScope, detail.thread.id, "chat");
    else forgetLastWork(draftScope, { threadId: detail.thread.id, pane: "brief" });
  }, [composerDraftCacheKey, detail.thread.id, dirty, draftScope, sectionFingerprint]);
  const baselineSections: StudioSection[] = savedCopy && detail.thread.revision <= savedCopy.revision
    ? JSON.parse(savedCopy.fingerprint) : (latest?.sections ?? []);
  const undoDiscard = discardedDraft && discardedDraft.threadId === detail.thread.id &&
    discardedDraft.revision === localRevision && discardedDraft.baselineFingerprint === sectionFingerprint &&
    !dirty && !command.isPending && !commandOutstanding && !pendingCommand.current && proposalSaving === null &&
    briefSourcesAvailable(discardedDraft.sections, detail.sources, detail.thread.id) ? discardedDraft : null;
  useEffect(() => {
    if (discardedDraft && !undoDiscard) setDiscardedDraft(null);
  }, [discardedDraft, undoDiscard]);
  const editedIds = new Set(sections.flatMap((section, index) => {
    const base = baselineSections.find(item => item.id === section.id);
    return !base || base.text !== section.text || baselineSections[index]?.id !== section.id ? [section.id] : [];
  }));
  const coachIssues = briefCoachIssues(sections, detail.sources, detail.thread.id);
  const leaveRisk = Boolean(dirty || growthDirty || input || pendingChat || commandOutstanding || proposalSaving !== null);
  useBlocker({ enableBeforeUnload: leaveRisk, shouldBlockFn: () => leaveRisk && !window.confirm(tx("還有未保存的修改或進行中的要求。確定離開？", "Leave this conversation with unsaved changes or a pending request?")) });
  useEffect(() => { const warn = (event: BeforeUnloadEvent) => { if (dirty || growthDirty || input || pendingChat) { event.preventDefault(); event.returnValue = ""; } }; window.addEventListener("beforeunload",warn); return () => window.removeEventListener("beforeunload",warn); }, [dirty,growthDirty,input,pendingChat]);
  // A loaded confirmation stays bound to the version displayed when it was prepared.
  const confirmationKey = `${detail.thread.revision}:${latest?.id}:${selected.join(",")}:${submissionId}:${workItemId}:${workItem?.draft?.revision}`;
  const confirmedKey = useRef("");
  const copyDisabled = command.isPending || commandOutstanding
    ? tx("請先確認上次保存或分享的結果，再複製成果。", "Resolve the last save or transfer before copying.") : undefined;
  function applyCopy(briefId: string) {
    if (command.isPending || pendingCommand.current) return;
    const brief = detail.briefs.find(b => b.id === briefId);
    try {
      if (!brief) throw new Error("BRIEF_UNAVAILABLE");
      const copy = copySavedBrief(brief, detail.thread.id, detail.sources, () => crypto.randomUUID());
      setRemovedSection(null);
      setAcceptedEdit(null);
      setSections(copy); setCopiedFromVersion(brief.version); setSavedCopy(null);
      setSelected([]); setConfirmed(false); confirmedKey.current = "";
      setSubmissionId(""); setWorkItemId(""); setReceipt(null); setPendingCopyId(null);
      focusCopied.current = true; setTab("brief");
      setFeedback(tx("已建立私人草稿，原版本不變。確認內容後再保存。", "Private draft created. The original is unchanged; review before saving."));
    } catch {
      setPendingCopyId(null);
      setFeedback(tx("版本或來源已改變，暫不能複製。你的草稿仍保留。", "The version or its sources changed. Copy unavailable; your draft is retained."));
    }
  }
  function requestCopy(briefId: string) {
    if (command.isPending || pendingCommand.current) return;
    copyTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Pointer-triggered buttons are not consistently focused by every browser.
    if (copyTrigger.current?.tagName !== "BUTTON") copyTrigger.current = document.querySelector<HTMLElement>(`[data-copy-brief="${briefId}"]`);
    if (dirty) setPendingCopyId(briefId); else applyCopy(briefId);
  }
  let preview = "", shareError = "";
  if (latest && selected.length) { try { preview = buildSharedCaption(latest.sections, detail.sources, selected); } catch (error) { shareError = error instanceof Error ? error.message : "SOURCE_UNAVAILABLE"; } }

  function rejectUnauthorized(error: unknown) {
    if (!(error instanceof ApiError) || error.status !== 401) return false;
    pendingCommand.current = null;
    confirmedKey.current = "";
    onLoginRequired();
    return true;
  }
  function remainingUnavailableMessage() {
    return tx(
      "目前沒有可用的餘下步驟。原要求不會自動重送；如需新方向，請直接輸入新的要求。",
      "No remaining planned steps are available right now. Your original request was not resent; enter a new request if you want a different direction.",
    );
  }
  function planProposeError(error: unknown, scoped = false) {
    const code = error instanceof ApiError ? error.code : "";
    if (code === "PLAN_CONTEXT_CHANGED") {
      if (scoped) return tx(
        "對話或來源已更新，不能再繼續這項計劃的餘下步驟。原要求不會自動重送；如需新方向，請直接輸入新的要求。",
        "The conversation or sources changed, so the remaining steps cannot continue. Your original request was not resent; enter a new request if you want a different direction.",
      );
      return tx("對話內容已更新，請再按一次送出，系統會重新準備最新計劃。", "The conversation changed. Press Send again to prepare the latest plan.");
    }
    if (code === "PLAN_UNAVAILABLE") {
      return tx("暫時未能準備計劃。文字已保留，請稍後再試。", "Could not prepare a plan right now. Your text is retained. Please try again.");
    }
    return tx("未能準備計劃，請再試一次。", "Could not prepare a plan. Please try again.");
  }
  function recoveryPlanError(error: unknown) {
    const code = error instanceof ApiError ? error.code : "";
    if (code === "PLAN_CONTEXT_CHANGED") return planProposeError(error, true);
    if (code === "PLAN_RECOVERY_UNAVAILABLE") return tx(
      "這份已保存的計劃已過期或不可用。原要求不會自動重送；如需新方向，請直接輸入新的要求。",
      "This saved plan is expired or unavailable. Your original request was not resent; enter a new request if you want a different direction.",
    );
    if (code === "plan_disabled") return tx(
      "此工作區目前未啟用計劃。原要求不會自動重送。",
      "Planning is not enabled here. Your original request was not resent.",
    );
    return tx(
      "暫時未能準備餘下步驟。原要求不會自動重送；請稍後再試或直接輸入新的要求。",
      "Could not prepare the remaining steps right now. Your original request was not resent; try again later or enter a new request.",
    );
  }
  function planRunFailure(error: unknown) {
    const code = error instanceof ApiError ? error.code : "";
    if (code === "PLAN_CONTEXT_CHANGED") {
      return { message: tx("對話內容已更新，這個計劃已失效。請重新準備計劃。", "The conversation changed, so this plan is out of date. Prepare a fresh plan."), recoverable: true };
    }
    if (code === "PLAN_UNAVAILABLE") {
      return { message: tx("這個計劃已過期或不可用。請重新準備計劃。", "This plan is expired or unavailable. Prepare a fresh plan."), recoverable: true };
    }
    if (code === "PLAN_REQUEST_MISMATCH") {
      return { message: tx("這個計劃已執行過，或要求編號已改變。請重新準備計劃。", "This plan has already run or its request ID changed. Prepare a fresh plan."), recoverable: true };
    }
    if (code === "PLAN_SELECTION_EMPTY" || code === "PLAN_SELECTION_INVALID") {
      return { message: tx("所選步驟已失效。請重新準備計劃。", "The selected steps are no longer valid. Prepare a fresh plan."), recoverable: true };
    }
    return { message: tx("未能執行這個計劃，請再試一次。", "Could not run this plan. Please try again."), recoverable: false };
  }
  async function proposePlanFor(message: string, continuation?: PlanContinuation) {
    if (!planClient) return null;
    return planClient.propose({
      message,
      locale: lang === "en" ? "en" : "zh-HK",
      threadId: detail.thread.id,
      conversationId: detail.thread.conversation_id,
      contextVersion: `review:${detail.thread.id}:${detail.thread.revision}`,
      brandName: brand?.profile.name,
      ...(continuation ? { continuation } : {}),
    });
  }
  async function mutate(action: "save_brief"|"share_brief", payload: Record<string,unknown>) {
    const fingerprint = JSON.stringify({ action,payload });
    if (pendingCommand.current && pendingCommand.current.fingerprint !== fingerprint) throw new Error("PENDING_COMMAND_CHANGED");
    pendingCommand.current ??= { fingerprint,requestId:crypto.randomUUID() };
    setCommandOutstanding(true);
    try {
      const response = await command.mutateAsync({ action,payload,requestId:pendingCommand.current.requestId });
      pendingCommand.current = null;
      return response.result;
    } catch (error) {
      if (error instanceof ApiError && [400,403,404,409].includes(error.status)) pendingCommand.current = null;
      throw error;
    } finally {
      setCommandOutstanding(pendingCommand.current !== null);
    }
  }
  async function receive(reply: AssistantReply, sentMessage?: string) {
    setPendingProposals(reply.proposals ?? []);
    setUsedTools(reply.tools_used ?? []);
    setUsedToolDetails(reply.tool_details ?? []);
    setPartialContinuation(reply.persistence === "saved" && reply.limitations?.includes("soft_deadline") ? sentMessage ?? null : null);
    if (reply.persistence === "saved") {
      if (!parseEdit(sentMessage ?? "")) replaceInput("");
      setPendingChat(null); setRequestCheck(null); setReplyFailure(null); setFeedback("");
      await client.invalidateQueries({ queryKey:studioKeys.detail(detail.thread.id) });
      setEphemeral([]);
    }
    else if (reply.code === "provider_outcome_unknown" || reply.state === "unknown") {
      setPendingChat(null); setRequestCheck(null); setFeedback("");
      setReplyFailure(sentMessage ? { threadId: detail.thread.id, message: sentMessage, kind: "outcome_unknown" } : null);
      if (!sentMessage) setFeedback(tx("今次未能完成。文字已保留，重試會建立新要求。", "No reply this time. Your draft is safe. Retry starts a new request."));
    }
    else if (!reply.request_id && !reply.persistence) {
      // A pre-reservation error can arrive in the final SSE event with HTTP 200.
      setPendingChat(null); setRequestCheck(null); setEphemeral([]);
      if (["RATE_LIMITED", "REQUEST_INFLIGHT"].includes(reply.code ?? "")) {
        setReplyFailure(null);
        setFeedback(tx("請稍候再送出。文字已保留。", "Wait a moment before sending again. Your draft is safe."));
      } else if (sentMessage) {
        setReplyFailure({ threadId: detail.thread.id, message: sentMessage, kind: "not_started" });
      } else {
        setReplyFailure(null);
        setFeedback(tx("未能開始回覆。文字已保留，請再試一次。", "Could not start a reply. Your draft is safe. Please try again."));
      }
    }
    else if(reply.persistence==="failed" && reply.code==="studio_context_changed") {setPendingChat(null);setFeedback(tx("來源或任務要求已更新，上次尚未開始的要求已取消。文字仍保留；核對後再按送出，會建立新的要求。", "Sources or mission rules changed. The unstarted request was cancelled. Your text is retained; review it and press Send to create a new request."));}
    else if(reply.answer) {
      setRequestCheck(sentMessage ? { id: reply.request_id, message: sentMessage } : null);
      // Show the generated answer even when the save boundary is unresolved; the durable turn is
      // reconciled through the explicit pending-request check, never by replaying silently.
      setEphemeral(current => current.some(message => message.id === `assistant-${reply.request_id}`) ? current : [...(sentMessage ? [{ id:`user-${reply.request_id}`, role:"user" as const, content:sentMessage }] : []), { id:`assistant-${reply.request_id}`, role:"assistant" as const, content:reply.answer! }]);
      setFeedback(tx("回覆未保存。輸入仍保留；繼續前先確認這個要求。", "Reply not saved. Input retained; confirm this request before continuing."));
    }
    else {
      setRequestCheck(sentMessage ? { id: reply.request_id, message: sentMessage } : null);
      // Show what was sent so it does not look lost; the text stays in the composer but is never replayed silently.
      if (sentMessage) setEphemeral([{ id:`user-${reply.request_id}`, role:"user", content:sentMessage, pending:true }]);
      setFeedback(tx("已送出，但暫時未收到回覆。按「查看結果」確認；我們不會自動重送。", "Sent, but no reply yet. Press “Check result” to confirm; we never resend automatically."));
    }
  }
  async function checkRequest() {
    if (!requestCheck || checkingRequest) return;
    setCheckingRequest(true);
    try {
      const status = await apiFetch<AssistantReply>("/assistant/requests/" + requestCheck.id);
      if (status.persistence === "saved" && status.answer) {
        if (!parseEdit(requestCheck.message)) replaceInput("");
        setPendingChat(null); setRequestCheck(null); setReplyFailure(null); setEphemeral([]);
        setFeedback(tx("要求已保存；討論內容已更新。", "Request saved; the thread has been refreshed."));
        await client.invalidateQueries({ queryKey: studioKeys.detail(detail.thread.id) });
      } else if (status.state === "unknown") {
        setPendingChat(null); setRequestCheck(null); setFeedback("");
        setReplyFailure({ threadId: detail.thread.id, message: requestCheck.message, kind: "outcome_unknown" });
        setEphemeral(current => current.filter(message => !message.pending));
      } else {
        setFeedback(tx("要求仍在處理，請稍後再查看。", "The request is still processing; check again shortly."));
      }
    } catch (error) { if (rejectUnauthorized(error)) return; setFeedback(tx("暫時未能查看要求狀態。", "Request status is unavailable right now.")); }
    finally { setCheckingRequest(false); }
  }
  async function checkPendingChat() {
    const pending = pendingChat;
    if (!pending || busy) return;
    setReplyFailure(null);
    try {
      await receive(await apiFetch<AssistantReply>(`/assistant/requests/${pending.id}`), pending.message);
    } catch (error) {
      if (rejectUnauthorized(error)) return;
      setFeedback(tx("尚未取得結果，請稍後再試。", "No result yet. Try again later."));
    }
  }
  async function send(text = input) {
    const message = text.trim();
    if (!message || chat.isPending || streaming || requestCheck || proposalSaving !== null || planChecking || recoveringPlan || planState?.phase === "running" || planState?.replanning) return;
    if (planState?.phase === "preview" && planState.message === message) return;
    if (pendingChat && pendingChat.message !== message) { setFeedback(tx("請先查看上一個要求的結果。", "Check the previous request first.")); return; }
    if (planState) setPlanState(null);
    if (planClient) {
      setPlanChecking(true);
      try {
        const proposed = await proposePlanFor(message);
        if (proposed) {
          clearSuggestions();
          setFollowing(true);
          if (!split) setTab("chat");
          setReplyFailure(null);
          setFeedback("");
          setPlanState({ plan: proposed, message, requestId: proposed.executionRequestId, instruction: "", phase: "preview" });
          return;
        }
      } catch (error) {
        if (rejectUnauthorized(error)) return;
        if (!(error instanceof ApiError && error.code === "plan_disabled")) {
          setFeedback(planProposeError(error));
          return;
        }
        // Expected for preview-build users outside the server allowlist. Continue with
        // the original assistant path without presenting planning as broken.
      } finally { setPlanChecking(false); }
    }
    const request = pendingChat ?? {
      id: crypto.randomUUID(), message, locale: lang === "en" ? "en" : "zh-HK",
      step: linkedDraftStep ? linkedPlanStep : null,
    };
    setLinkedPlanStep(null);
    setFollowing(true);
    setPendingChat(request); clearSuggestions(); setFeedback("");
    if (!split) setTab("chat");
    setEphemeral([{ id:"user-" + request.id, role:"user" as const, content: message }]);
    setUsedTools([]); setUsedToolDetails([]); setStreaming(true); setStreamPreview(""); setPartialContinuation(null); setReplyFailure(null); setRequestCheck(null);
    try {
      const body = { message:request.message, conversation_id:detail.thread.conversation_id, client_request_id:request.id, locale:request.locale };
      const handlers = {
        onDelta: (chunk: string) => setStreamPreview(current => current + chunk),
        onProgress: (step: string) => { if (step.startsWith("tool:")) setStreamPreview(""); },
      };
      const reply = review ? await review.reply(body, handlers, request.step) : await assistantChatWithFallback(body, handlers);
      await receive(reply, request.message);
    }
    catch (error) { if (rejectUnauthorized(error)) return;
      if (error instanceof ApiError && error.code === "provider_outcome_unknown") {
        // The server recorded a terminal unknown outcome; replaying the same request id can
        // never succeed, so a retry needs a fresh request.
        setPendingChat(null);
        setReplyFailure({ threadId: detail.thread.id, message, kind: "outcome_unknown" });
        return;
      }
      const code = error instanceof ApiError && error.code ? error.code : "";
      setReplyFailure({ threadId: detail.thread.id, message, kind: "transient", ...(code ? { code } : {}) }); }
    finally { setStreaming(false); setStreamPreview(""); }
  }
  async function recoverSavedPlan(recoveryRef: string) {
    if (!planClient?.recover || recoveringPlan || planChecking || chat.isPending || streaming
      || planState?.phase === "running" || planState?.replanning) return;
    if (input.trim()) {
      setFeedback(tx("請先送出或清空目前草稿，再檢視上一個計劃的餘下步驟。", "Send or clear your current draft before reviewing remaining steps from the previous plan."));
      composer.current?.focus({ preventScroll: true });
      return;
    }
    if (pendingChat || requestCheck || proposalSaving !== null) {
      setFeedback(tx("請先完成目前的要求或保存，再檢視餘下步驟。", "Finish the current request or save before reviewing remaining steps."));
      return;
    }
    setRecoveringPlan(recoveryRef);
    setFollowing(true);
    try {
      const recovered = await planClient.recover({ recoveryRef });
      if (!recovered.plan) {
        setFeedback(remainingUnavailableMessage());
        composer.current?.focus({ preventScroll: true });
        return;
      }
      replaceInput(recovered.message);
      if (!split) setTab("chat");
      setReplyFailure(null);
      setFeedback("");
      setPlanState({
        plan: recovered.plan,
        message: recovered.message,
        requestId: recovered.plan.executionRequestId,
        instruction: recovered.instruction ?? "",
        phase: "preview",
        recoveryRef,
      });
    } catch (error) {
      if (rejectUnauthorized(error)) return;
      setFeedback(recoveryPlanError(error));
    } finally {
      setRecoveringPlan(null);
    }
  }
  async function runSkillPlan(selectedStepIds: string[], instruction: string) {
    if (!planClient || !planState || planState.phase !== "preview") return;
    const current = planState;
    setPlanState({ ...current, phase: "running", error: "" });
    setFollowing(true);
    try {
      const result = await planClient.run({
        plan: current.plan,
        message: current.message,
        requestId: current.requestId,
        selectedStepIds,
        instruction,
        conversationId: detail.thread.conversation_id,
      });
      await receive({
        conversation_id: result.conversationId,
        request_id: result.requestId,
        answer: result.answer,
        citations: [],
        persistence: "saved",
      }, current.message);
      setPlanState({ ...current, phase: "complete", results: result.results });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setPlanState({ ...current, phase: "preview", error: tx("登入狀態已失效，請重新登入。", "Your session expired. Sign in again."), requiresReplan: false, replanning: false });
        rejectUnauthorized(error);
        return;
      }
      const failure = planRunFailure(error);
      setPlanState({ ...current, phase: "preview", error: failure.message, requiresReplan: failure.recoverable, replanning: false });
    }
  }
  async function prepareFreshPlan(kind: "replan" | "continue") {
    if (!planClient || !planState || planState.replanning) return;
    const current = planState;
    if (kind === "replan" && (current.phase !== "preview" || !current.requiresReplan)) return;
    let continuation: PlanContinuation | undefined;
    if (kind === "continue") {
      if (current.phase !== "complete") return;
      if (input.trim()) {
        setFeedback(tx("請先送出或清空目前草稿，再檢視上一個計劃的餘下步驟。", "Send or clear your current draft before reviewing remaining steps from the previous plan."));
        composer.current?.focus({ preventScroll: true });
        return;
      }
      continuation = buildPlanContinuation(current.plan, current.results ?? []) ?? undefined;
      if (!continuation) {
        setFeedback(remainingUnavailableMessage());
        return;
      }
    } else {
      continuation = current.continuation;
    }
    const recoveryRef = kind === "replan" ? current.recoveryRef : undefined;
    if (recoveryRef && !planClient.recover) {
      setPlanState({ ...current, replanning: false, error: recoveryPlanError(new ApiError(404, "PLAN_RECOVERY_UNAVAILABLE", "Recovery unavailable.")) });
      return;
    }
    const scoped = Boolean(recoveryRef || continuation);
    const continued = kind === "continue" || Boolean(current.continued);
    const previousCompleted = kind === "continue"
      ? { ...current, replanning: false, error: "", previousCompleted: undefined }
      : current.previousCompleted;
    setPlanState({ ...current, replanning: true, error: "" });
    try {
      let proposed: StudioPlan | null;
      let proposedMessage = current.message;
      if (kind === "replan" && recoveryRef) {
        const recovered = await planClient.recover!({ recoveryRef });
        proposed = recovered.plan;
        proposedMessage = recovered.message;
      } else {
        proposed = await proposePlanFor(current.message, continuation);
      }
      if (proposed) {
        if (kind === "continue" || (kind === "replan" && (recoveryRef || current.continuation))) replaceInput(proposedMessage);
        const basis = kind === "replan" ? current.continuation : continuation;
        setPlanState({
          plan: proposed, message: proposedMessage, requestId: proposed.executionRequestId,
          instruction: current.instruction ?? "", phase: "preview",
          ...(recoveryRef ? { recoveryRef } : {}),
          ...(basis ? { continuation: basis } : {}),
          ...(continued && previousCompleted ? { continued: true, previousCompleted } : {}),
        });
        setFeedback("");
      } else {
        if (recoveryRef || current.continuation || continuation) {
          if (input === current.message) replaceInput("");
          if (previousCompleted) setPlanState(previousCompleted);
          else if (kind === "replan") setPlanState(null);
          else setPlanState({ ...current, replanning: false, error: "" });
          setFeedback(remainingUnavailableMessage());
        } else if (continued && previousCompleted) {
          if (input === current.message) replaceInput("");
          setPlanState(previousCompleted);
          setFeedback(tx("餘下工作目前可以直接回覆。你的原本要求已保留，先前結果不會重設。", "The remaining work can be answered directly. Your original request is kept, and the previous result is unchanged."));
        } else {
          setPlanState(null);
          setFeedback(tx("這個要求現在可以直接回覆。請再按一次送出。", "This request can now be answered directly. Press Send again."));
        }
        composer.current?.focus({ preventScroll: true });
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setPlanState({ ...current, replanning: false, error: tx("登入狀態已失效，請重新登入。", "Your session expired. Sign in again.") });
        rejectUnauthorized(error);
        return;
      }
      setPlanState({ ...current, replanning: false, error: planProposeError(error, scoped) });
    }
  }
  function cancelPlan() {
    if (planState?.phase !== "preview") return;
    const stashedMessage = planState.continued || Boolean(planState.recoveryRef || planState.continuation);
    if (planState.continued && planState.previousCompleted) {
      if (input === planState.message) replaceInput("");
      setPlanState(planState.previousCompleted);
      return;
    }
    if (stashedMessage && input === planState.message) replaceInput("");
    setPlanState(null);
    composer.current?.focus({ preventScroll: true });
  }
  function dismissPlan() {
    setPlanState(null);
    composer.current?.focus({ preventScroll: true });
  }
  const sendCreatedPrompt = useEffectEvent((prompt: string) => {
    onStart();
    void send(prompt);
  });
  useEffect(() => {
    if (!autoSend || sentInitial.current || chat.isPending || streaming) return;
    if (detail.messages.length > 0) return;
    const initial = detail.thread.initial_prompt?.trim();
    if (!initial) return;
    sentInitial.current = true;
    sendCreatedPrompt(initial);
  }, [autoSend, chat.isPending, streaming, detail.messages.length, detail.thread.initial_prompt]);

  const sourceLocked = command.isPending || commandOutstanding || proposalSaving !== null
    || localRevision !== detail.thread.revision;
  const sources = activeSources.filter(source => source.thread_id === detail.thread.id).slice(0, sourceExcerptLimit);
  const sourceKey = JSON.stringify([detail.thread.revision, sources.map(s => s.id)]);
  const choosingSources = sourceChoice === sourceKey && !sourceLocked;
  useEffect(() => {
    if (choosingSources) return;
    if (sourceChoice) setSourceChoice(null);
    sourceTrigger.current?.focus({ preventScroll: true });
    sourceTrigger.current = null;
  }, [sourceChoice, choosingSources]);
  const excerpts = choosingSources ? sourceExcerpts(sources) : [];
  const canAppendSources = excerpts.length > 0 && sections.length + excerpts.length <= maxBriefSections;
  function requestOutline(trigger: HTMLButtonElement) {
    if (sourceLocked || pendingCommand.current) return;
    if (!sections.length && !dirty) return buildOutline();
    sourceTrigger.current = trigger;
    setSourceChoice(sourceKey);
  }
  function applySourceSections(next: StudioSection[]) {
    sourceTrigger.current = null;
    setSourceChoice(null);
    setSections(next);
    setSelected([]); setConfirmed(false); confirmedKey.current = "";
    setReceipt(null); setSubmissionId(""); setWorkItemId("");
    setPendingCopyId(null); setRestoreNotice(false);
    setTab("brief");
  }
  function appendExcerpts() {
    if (!choosingSources || !canAppendSources || pendingCommand.current) return;
    const added = excerpts.map(section => ({ ...section, id: crypto.randomUUID() }));
    focusAdded.current = added[0].id;
    applySourceSections([...sections, ...added]);
    setFeedback("");
  }
  function buildOutline() {
    if (sourceLocked || pendingCommand.current || ((sections.length || dirty) && !choosingSources)) return;
    setRemovedSection(null);
    setAcceptedEdit(null);
    setCopiedFromVersion(null);
    focusCopied.current = true;
    const angleNote = activeCampaignAngle ? tx(`\n活動角度：${activeCampaignAngle}`, `\nCampaign angle: ${activeCampaignAngle}`) : "";
    const hookNote = activeCampaignHook ? tx(`\n開場句：${activeCampaignHook}`, `\nOpening hook: ${activeCampaignHook}`) : "";
    const templates = campaignContext ? buildCampaignBriefTemplates(campaignContext, tx) : null;
    const direction = (templates?.direction
      ?? tx(`創作方向：${detail.thread.title}\n先用真實體驗交代觀眾想知道的問題。`, `Creative direction: ${detail.thread.title}\nStart with a real experience and the audience's question.`))
      + angleNote + hookNote;
    const campaignProgress = matchingPlan
      ? campaignPlanBriefSection(matchingPlan, lang === "en" ? "en" : "zh")
      : "";
    applySourceSections([
      { id:crypto.randomUUID(),text:direction,sourceIds:[] },
      ...(sources.length ? sourceExcerpts(sources).map(section => ({ ...section, id: crypto.randomUUID() })) : [{
        id: crypto.randomUUID(), sourceIds: [],
        text: tx("補上你想呈現的觀察與例子。未驗證的成效不填數字。","Add your observations and examples. Leave unverified metrics unknown."),
      }]),
      ...(templates?.deliverables.map(text => ({ id:crypto.randomUUID(),text,sourceIds:[] })) ?? []),
      ...(templates?.keyFacts ? [{ id:crypto.randomUUID(),text:templates.keyFacts,sourceIds:[] }] : []),
      ...(campaignProgress ? [{ id:crypto.randomUUID(),text:campaignProgress,sourceIds:[] }] : []),
      ...(!templates?.includesShotList ? [{
        id:crypto.randomUUID(),text:tx("拍攝清單\n1. 場景與產品近鏡\n2. 真實體驗與細節\n3. 清楚標示合作關係\n提交前再對照任務要求。","Shot list\n1. Scene and product detail\n2. Honest experience\n3. Clear collaboration disclosure\nCheck the mission requirements before submitting."),sourceIds:[],
      }] : []),
    ]);
    setFeedback(tx("這是可編輯的整理範本，並非已核實的成效報告。", "This is an editable planning template, not a verified performance report."));
  }
  async function executeProposal(proposal: { kind: "brief"; sections: string[]; token?: string }, index: number) {
    if (!proposal.token) { setProposalError(tx("提案已過期，請重新產生一次。", "This proposal expired; ask again to regenerate it.")); return; }
    setProposalSaving(index);
    setProposalError("");
    setFeedback("");
    try {
      const saved = await apiFetch<{result?: StudioBrief}>("/studio/proposals/execute", { method: "POST", body: JSON.stringify({ token: proposal.token, sections: proposal.sections }) });
      setPendingProposals([]);
      if (saved.result?.sections && !dirty) {
        setRemovedSection(null);
        setAcceptedEdit(null);
        setSections(saved.result.sections); setSelected([]); setConfirmed(false); setReceipt(null);
        setLocalRevision(detail.thread.revision + 1);
      }
      setFeedback(tx("已保存私人簡報。", "Private brief saved."));
      await client.invalidateQueries({ queryKey: studioKeys.detail(detail.thread.id) });
    } catch (error) {
      if (rejectUnauthorized(error)) return;
      const detailText = error instanceof ApiError ? `${error.status} ${error.code}` : error instanceof Error ? error.message : "unknown";
      setProposalError(tx("未能保存（" + detailText + "）。已保留內容，請再試一次。", "Could not save (" + detailText + "). Your content is retained; try again."));
    } finally {
      setProposalSaving(null);
    }
  }

  function applyProposal(proposal: { kind: "brief"; sections: string[] }, mode: "ask" | "append" | "replace" = "ask") {
    if (pendingCommand.current || command.isPending || proposalSaving !== null) return;
    const append = mode === "append";
    if (append && sections.length + proposal.sections.length > maxBriefSections) return;
    if (mode === "ask" && dirty && !window.confirm(tx("用這個建議取代未保存的簡報？", "Replace the unsaved brief with this suggestion?"))) return;
    const sourceIds = activeSources.slice(0, 12).map(source => source.id);
    const added = proposal.sections.map(text => ({ id: crypto.randomUUID(), text, sourceIds }));
    if (append) {
      setSections([...sections, ...added]);
      focusAdded.current = added[0].id;
    } else {
      setRemovedSection(null);
      setAcceptedEdit(null);
      setSections(added);
      setCopiedFromVersion(null);
      focusCopied.current = true;
    }
    // A split editor keeps the transcript mounted. Dismiss Compare only after
    // accepting the selected version, never when cancelling the choice.
    setAppliedReply(previous => previous + 1);
    setReplyChoice(null);
    setSelected([]); setSubmissionId(""); setWorkItemId(""); setReceipt(null);
    setPendingCopyId(null); setSavedCopy(null); confirmedKey.current = "";
    setConfirmed(false);
    setPendingProposals([]);
    setTab("brief");
    setFeedback("");
  }
  async function save() {
    if (command.isPending) return;
    setFeedback("");
    const revision = localRevision;
    try { const result = await mutate("save_brief", { threadId:detail.thread.id,revision,sections }); setRemovedSection(null); setAcceptedEdit(null); setLocalRevision(revision+1); if (result && "sections" in result) setSavedCopy({fingerprint:JSON.stringify(result.sections),revision:revision+1}); setSelected([]); setConfirmed(false); setFeedback(review ? tx("已儲存到此預覽。","Saved in this preview.") : tx("私人簡報已保存。下一步選擇要送到任務的段落。", "Private brief saved. Choose the sections to transfer to your mission.")); }
    catch (error) { if (rejectUnauthorized(error)) return; if (error instanceof ApiError && error.status===409) pendingCommand.current=null; setFeedback(tx("未能保存，草稿仍在。若版本有變，先讀取最新版本再確認。", "Save failed; your draft is retained. Review the latest version before retrying.")); }
  }
  function discardDraft() {
    if (command.isPending || commandOutstanding || pendingCommand.current || proposalSaving !== null) return;
    const discarded = cloneBriefSections(sections);
    setDiscardedDraft({
      threadId: detail.thread.id,
      revision: localRevision,
      sections: discarded,
      baselineFingerprint: JSON.stringify(baselineSections),
      copiedFromVersion,
      focusId: firstBriefChangeId(discarded, baselineSections),
    });
    setSections(baselineSections);
    setRemovedSection(null);
    setAcceptedEdit(null);
    setRestoreNotice(false);
    setSelected([]); setConfirmed(false); confirmedKey.current = ""; setReceipt(null);
    setFeedback(tx("已放棄未保存的修改，回到上次保存的版本。", "Discarded unsaved changes and returned to the last saved version."));
    clearBriefDraft(draftCacheKey);
  }
  function restoreDiscardedDraft() {
    const discarded = undoDiscard;
    if (!discarded || command.isPending || commandOutstanding || pendingCommand.current || proposalSaving !== null) return;
    setDiscardedDraft(null);
    setSections(cloneBriefSections(discarded.sections));
    setCopiedFromVersion(discarded.copiedFromVersion);
    setRemovedSection(null);
    setAcceptedEdit(null);
    setRestoreNotice(false);
    setSelected([]);
    setConfirmed(false);
    confirmedKey.current = "";
    setReceipt(null);
    setFeedback(tx("已復原未保存的修改，尚未保存。", "Restored your unsaved edits. Nothing has been saved yet."));
  }
  function keepMyBriefDraft() {
    if (!briefConflict || command.isPending || commandOutstanding || pendingCommand.current || proposalSaving !== null) return;
    focusAdded.current = briefConflict.draft.sections[0]?.id ?? null;
    setSections(cloneBriefSections(briefConflict.draft.sections));
    setBriefConflict(null);
    setRemovedSection(null);
    setAcceptedEdit(null);
    setCopiedFromVersion(null);
    setRestoreNotice(true);
    setWithheldNotice(briefConflict.withheld > 0);
    setSelected([]);
    setConfirmed(false);
    confirmedKey.current = "";
    setReceipt(null);
    setFeedback(tx("已保留你的草稿，尚未保存。", "Kept your draft. Nothing has been saved yet."));
  }
  function useLatestSavedBrief() {
    if (!briefConflict || command.isPending) return;
    focusAdded.current = briefConflict.saved.sections[0]?.id ?? null;
    clearBriefDraft(draftCacheKey);
    setBriefConflict(null);
    setRestoreNotice(false);
    setWithheldNotice(false);
    const current = readLastWork(draftScope);
    if (current?.threadId === detail.thread.id && current.pane === "brief") {
      if (readComposerDraft(composerDraftCacheKey)) rememberLastWork(draftScope, detail.thread.id, "chat");
      else forgetLastWork(draftScope, { threadId: detail.thread.id, pane: "brief" });
    }
    setFeedback(tx("已保留最新保存的私人簡報。", "Kept the latest saved private brief."));
  }
  async function copyBrief() {
    const text = sections.map(section => section.text.trim()).filter(Boolean).join("\n\n");
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setBriefCopy("done");
    } catch { setBriefCopy("failed"); }
    window.setTimeout(() => setBriefCopy("idle"), 1600);
  }
  async function share() {
    if (!latest || !workItem?.draft || dirty || !confirmed || confirmedKey.current!==confirmationKey || command.isPending) return;
    try { const result = await mutate("share_brief", { threadId:detail.thread.id,revision:detail.thread.revision,briefId:latest.id,sectionIds:selected,submissionId,workItemId,draftRevision:workItem.draft.revision }); setReceipt(result as StudioShare); setConfirmed(false); setLocalRevision(detail.thread.revision + 1); }
    catch (error) { if (rejectUnauthorized(error)) return; if(error instanceof ApiError && error.status===409) { pendingCommand.current=null; setConfirmed(false); } setFeedback(tx("未能確認轉存。保留草稿，重新檢查來源和任務版本；未增加積分。", "Transfer not confirmed. Check sources and mission version. No points were added.")); }
  }
  const busy = chat.isPending || streaming || planChecking || Boolean(recoveringPlan) || planState?.phase === "running" || Boolean(planState?.replanning);
  const activeReplyFailure = replyFailure?.threadId === detail.thread.id ? replyFailure : null;
  function replyFailureText(failure: ReplyFailure) {
    if (failure.kind === "outcome_unknown") return tx("今次未能完成。文字已保留，重試會建立新要求。", "No reply this time. Your draft is safe. Trying again starts a new request.");
    if (failure.kind === "not_started") return tx("未能開始回覆。文字已保留，請再試一次。", "Could not start a reply. Your draft is safe. Try again.");
    return failure.code
      ? tx(`暫時未能回覆（${failure.code}）。輸入已保留，請按「重試」沿用同一個要求；也可以直接整理證據與簡報。`, `No reply yet (${failure.code}). Your input is safe. Try again to continue the same request, or work on evidence and a brief.`)
      : tx("暫時未能回覆。輸入已保留，請按「重試」沿用同一個要求；也可以直接整理證據與簡報。", "No reply yet. Your input is safe. Try again to continue the same request, or work on evidence and a brief.");
  }
  function editFailedReply(failure: ReplyFailure) {
    if (busy) return;
    if (!split) setTab("chat");
    if (!input.trim() && !parseEdit(failure.message)) replaceInput(failure.message);
    const focusDraft = () => {
      const field = composer.current;
      if (!field) return;
      field.focus({ preventScroll: true });
      field.setSelectionRange(field.value.length, field.value.length);
    };
    focusDraft();
    requestAnimationFrame(focusDraft);
  }
  const actions = useStudioActions();
  // A completed receipt stays visible until dismissed, but the finished turn should not lock
  // follow-up suggestions, reply actions or tool inserts behind that dismissal.
  const planNeedsDecision = Boolean(planState && planState.phase !== "complete");
  const canInsert = !busy && !planNeedsDecision && !pendingChat && !requestCheck && proposalSaving === null;
  useImperativeHandle(actions?.composer, () => ({
    open: setTab,
    find: trigger => {
      restoreFindFocus.current = false;
      findTrigger.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setOutlining(false);
      setFinding(true);
    },
    outline: trigger => {
      restoreFindFocus.current = false;
      findTrigger.current = null;
      outlineTrigger.current = trigger ?? null;
      setFinding(false);
      setOutlining(true);
    },
    insert(item) {
      if (!canInsert || !appendToDraft(item.text)) return false;
      if (!split) setTab("chat");
      return true;
    },
  }));
  const tabs = [["chat","討論","Chat",MessageCircle],["evidence","證據","Evidence",Paperclip],["brief","簡報與成果","Brief & output",FileText],["skill","技能","Skill",Sparkles],["notes","筆記","Notes",StickyNote]] as const;
  const lastAnswer = detail.messages.at(-1);
  const lastUser = [...detail.messages].reverse().find(m => m.role === "user");
  const launchCampaignSuggestion = review?.campaign && lastUser ? suggestCampaignContext(lastUser.content) : null;
  const updateCampaignSuggestion = !launchCampaignSuggestion && review?.campaign && lastUser && campaignContext
    ? suggestCampaignContextUpdate(lastUser.content, campaignDraftFromContext(campaignContext))
    : null;
  const campaignSuggestion = launchCampaignSuggestion ?? updateCampaignSuggestion;
  const ready = lastAnswer?.role === "assistant" && !busy && !ephemeral.length && !pendingChat;
  const decision = ready && chatVisible ? splitChoices(lastAnswer.content) : null;
  const choices = decision?.options ?? [];
  const previousMessage = detail.messages.at(-2);
  const pendingReply = ready && chatVisible && !choices.length && !partialContinuation && previousMessage?.role === "user"
    ? {
        id: previousMessage.id,
        message: previousMessage.content,
        stepId: previousMessage.reviewStep === undefined ? undefined : currentStep(previousMessage.reviewStep)?.id ?? null,
      } : null;
  const nextSkill = ready && chatVisible && !choices.length ? nextSkillHint(detail.messages, tx) : null;
  const baseSuggestions = choices.length ? choices : followUps(detail.messages, detail.thread.topic, tx);
  const nextSuggestions = nextSkill
    ? [nextSkill.text, ...baseSuggestions.filter(text => text !== nextSkill.text)].slice(0, 3)
    : baseSuggestions;
  const candidate = lastUser && !parseEdit(lastUser.content) && memoryCandidate(lastUser.content);
  const memoryFixture = memoryHub?.available ? memoryHub : undefined;
  const legacyMemories = brand?.profile.memories ?? [];
  const memoryTotal = memoryFixture ? memoryFixture.memories.length : legacyMemories.length;
  const activeMemoryCount = memoryFixture
    ? memoryFixture.memories.filter(memory => memory.status === "active").length
    : legacyMemories.length;
  const duplicateMemory = Boolean(candidate && (memoryFixture
    ? memoryFixture.memories.some(memory => memoryTextKey(memory.text) === memoryTextKey(candidate))
    : legacyMemories.some(memory => memory.trim().replace(/[.。!！]+$/, "").toLowerCase() === candidate.toLowerCase())));
  const mayRemember = Boolean(brand?.profile.memoryEnabled && lastUser && !reviewed.has(lastUser.id) &&
    !brand.profile.reviewedMessageIds?.includes(lastUser.id) && candidate && !duplicateMemory &&
    memoryTotal < MAX_MEMORIES && !memoryFixture?.loading && !memoryFixture?.error);
  const chipMemoryCount = memoryFixture
    ? memoryFixture.loading && !memoryFixture.memories.length
      ? tx("載入中…", "Loading…")
      : String(activeMemoryCount)
    : String(brand?.profile.memories.length ?? 0);
  const canDraft = !commandOutstanding && !command.isPending && !detail.sources.some(source => source.revoked_at || source.integration) && activeSources.length <= 8;
  const canUseReply = ready && canDraft && canInsert && !choices.length && !partialContinuation && chatVisible;
  const choice = canUseReply && replyChoice?.answer === lastAnswer?.id && replyChoice?.revision === detail.thread.revision
    ? replyChoice : null;
  const fits = choice && sections.length + choice.parts.length <= maxBriefSections;
  const active = selection?.answer === lastAnswer?.id ? selection : null;
  const mixing = !!choices.length && !!active?.mixing;
  function toggleMix() {
    if (!lastAnswer || !canInsert) return;
    if (mixing && active) {
      replaceInput(active.base);
      clearSuggestions();
    } else {
      setSelection({answer: lastAnswer.id, base: active?.base ?? input, items: active?.items ?? [], mixing: true});
      setBeforeAddition(null);
      setTooLong(false);
    }
  }
  function suggest(text: string) {
    if (!lastAnswer || !canInsert) return;
    const base = active?.base ?? input;
    const previous = active?.items ?? [];
    const items = previous.includes(text) ? previous.filter(item => item !== text)
      : choices.length && !mixing ? [text] : [...previous, text];
    const addition = mixing && items.length > 1
      ? [tx("請結合以下方向：", "Combine these directions:"), ...items.map(item => "- " + item)].join("\n")
      : items.join("\n");
    const next = items.length ? extendDraft(base, addition) : base;
    setTooLong(next === null);
    if (next === null) return;
    setBeforeAddition(null);
    setSelection(items.length || mixing ? {answer: lastAnswer.id, base, items, mixing} : null);
    replaceInput(next);
    setReplyFailure(null);
    if (!mixing) composer.current?.focus();
  }
  function beginMemorySuggestion(messageId: string, text: string) {
    setMemorySuggestion({
      messageId,
      phase: "edit",
      requestId: crypto.randomUUID(),
      text,
      category: memoryCategoryFor(text),
      saving: false,
      error: "",
    });
  }
  async function saveMemorySuggestion() {
    const draft = memorySuggestion;
    if (!memoryFixture || !lastUser || !draft || draft.phase !== "edit" || draft.saving) return;
    const text = draft.text.trim();
    if (!text) {
      setMemorySuggestion({ ...draft, error: tx("請輸入記憶內容。", "Enter a memory first.") });
      return;
    }
    if (text.length > MEMORY_LENGTH) {
      setMemorySuggestion({ ...draft, error: tx(`記憶最多 ${MEMORY_LENGTH} 個字。`, `Memories can be up to ${MEMORY_LENGTH} characters.`) });
      return;
    }
    setMemorySuggestion({ ...draft, saving: true, error: "" });
    try {
      await memoryFixture.create({
        requestId: draft.requestId,
        text,
        category: draft.category,
        sourceKind: "chat",
        sourceThreadId: detail.thread.id,
        sourceMessageId: lastUser.id,
      });
      skipSuggestion(lastUser.id);
      setMemorySuggestion({ messageId: draft.messageId, phase: "saved" });
    } catch (error) {
      const message = error instanceof ApiError && error.code === "DUPLICATE_MEMORY"
        ? tx("已有相同的記憶。", "That memory already exists.")
        : error instanceof ApiError && error.code === "MEMORY_LIMIT"
          ? tx(`每品牌最多可保存 ${MAX_MEMORIES} 則記憶。`, `Each brand can save up to ${MAX_MEMORIES} memories.`)
          : tx("未能儲存記憶，請再試一次。", "Could not save this memory. Please try again.");
      setMemorySuggestion({ ...draft, saving: false, error: message });
    }
  }
  function appendToDraft(text: string, onUndo?: () => void) {
    const next = extendDraft(input, text);
    if (next === null) return false;
    setBeforeAddition({ input, selection: active, onUndo });
    replaceInput(next);
    setSelection(null);
    setTooLong(false);
    setReplyFailure(null);
    return true;
  }

  function askWithDraft(text: string): boolean {
    if (busy) return false;
    const added = appendToDraft(text);
    if (!added) setTooLong(true);
    if (!split) setTab("chat");
    requestAnimationFrame(() => {
      const field = composer.current;
      if (!field) return;
      field.focus({ preventScroll: true });
      if (added) {
        const end = field.value.length;
        field.setSelectionRange(end, end);
        composerSelection.current = { start: end, end };
      }
    });
    return added;
  }

  function insertCampaignRequest(text: string, stepId: string, onUndo: () => void) {
    const step = matchingPlan?.steps.find(item => item.id === stepId && !item.done);
    if (busy || !matchingPlan || !step || !appendToDraft(text, onUndo)) return false;
    setLinkedPlanStep({ planId: matchingPlan.id, campaignVersion: matchingPlan.campaignVersion, stepId, stepText: step.text });
    if (!split) setTab("chat");
    requestAnimationFrame(() => {
      const field = composer.current;
      if (!field) return;
      field.focus({ preventScroll: true });
      const end = field.value.length;
      field.setSelectionRange(end, end);
      composerSelection.current = { start: end, end };
    });
    return true;
  }

  function changeCampaignAngle(text: string | null) {
    if (!matchingPlan) return;
    if (!text) {
      setCampaignAngle(null);
      setCampaignHook(null);
      review?.campaignPlan?.clearDirection?.(detail.thread.id);
      return;
    }
    const keepHook = activeCampaignAngle === text ? activeCampaignHook : null;
    setCampaignAngle({ planId: matchingPlan.id, campaignVersion: matchingPlan.campaignVersion, text });
    if (!keepHook) setCampaignHook(null);
    review?.campaignPlan?.saveDirection?.({
      threadId: detail.thread.id, planId: matchingPlan.id, campaignVersion: matchingPlan.campaignVersion, angle: text, hook: keepHook,
    });
  }

  function changeCampaignHook(text: string | null) {
    if (!matchingPlan || !activeCampaignAngle) return;
    setCampaignHook(text ? { planId: matchingPlan.id, campaignVersion: matchingPlan.campaignVersion, angle: activeCampaignAngle, text } : null);
    review?.campaignPlan?.saveDirection?.({
      threadId: detail.thread.id, planId: matchingPlan.id, campaignVersion: matchingPlan.campaignVersion, angle: activeCampaignAngle, hook: text,
    });
  }

  function reuse(text: string) {
    if (!appendToDraft(text)) {
      setTooLong(true);
      return;
    }
    composer.current?.focus({ preventScroll: true });
  }
  function keepNote(text: string) {
    const clean = text.trim();
    if (!clean) return;
    if (notes.some(note => note.text.trim() === clean)) {
      setFeedback(tx("這段內容已在對話筆記中。", "This passage is already in Chat notes."));
      return;
    }
    if (notes.length >= CHAT_NOTES_MAX) {
      setFeedback(tx(`對話筆記最多可有 ${CHAT_NOTES_MAX} 則。`, `Chat notes can hold up to ${CHAT_NOTES_MAX} items.`));
      return;
    }
    const kept = clean.slice(0, CHAT_NOTE_LIMIT);
    setNotes(current => [...current, { id: crypto.randomUUID(), text: kept }]);
    setFeedback(clean.length > CHAT_NOTE_LIMIT
      ? tx(`回覆較長，已保留前 ${CHAT_NOTE_LIMIT} 個字元。`, `The reply was long, so the first ${CHAT_NOTE_LIMIT} characters were kept.`)
      : tx("已加入對話筆記。", "Added to Chat notes."));
  }
  function insertNote(text: string) {
    if (!canInsert || !appendToDraft(text)) return false;
    if (!split) setTab("chat");
    composer.current?.focus({ preventScroll: true });
    return true;
  }
  function jumpToMessage(id: string) {
    targetMessage.current = id;
    outlineTrigger.current = null;
    findTrigger.current = null;
    restoreFindFocus.current = false;
    setFollowing(false);
    if (!split) setTab("chat");
    setFinding(false);
    setOutlining(false);
  }
  function closeOutline() {
    setOutlining(false);
    requestAnimationFrame(() => outlineTrigger.current?.focus({ preventScroll: true }));
  }
  function closeSearch() {
    restoreFindFocus.current = true;
    setFinding(false);
  }
  useEffect(() => {
    if (finding || !restoreFindFocus.current) return;
    restoreFindFocus.current = false;
    findTrigger.current?.focus({ preventScroll: true });
  }, [finding]);
  useEffect(() => {
    const area = scrollArea.current;
    if (finding || outlining || !area || !targetMessage.current) return;
    const target = Array.from(area.querySelectorAll<HTMLElement>("[data-chat-message]"))
      .find(el => el.dataset.chatMessage === targetMessage.current);
    targetMessage.current = null;
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: "start" });
    setFollowing(area.scrollHeight - area.scrollTop - area.clientHeight < 96);
  }, [finding, outlining]);

  function jumpToLatest() {
    const el = scrollArea.current;
    if (el) el.scrollTop = el.scrollHeight;
    setFollowing(true);
  }
  useEffect(() => {
    const el = scrollArea.current;
    if (!el || !following || !chatVisible) return;
    el.scrollTop = el.scrollHeight;
  }, [detail.messages.length, streamPreview, busy, chatVisible, feedback, ephemeral, tooLong, selection, following, beforeAddition]);
  useEffect(() => {
    if (tab === "skill" || tab === "evidence") panel.current?.scrollIntoView?.({ block: "start" });
  }, [tab]);

  const copyPrompt = pendingCopyId && <div className="s-note s-stack" role="group" aria-label={tx("保留或替換草稿", "Keep or replace draft")}><p>{tx("還有未保存的修改，要保留嗎？", "You have unsaved changes. Keep them?")}</p><button className="s-btn" onClick={()=>{setPendingCopyId(null);copyTrigger.current?.focus();}}>{tx("保留目前草稿", "Keep current draft")}</button><button className="s-btn" disabled={Boolean(copyDisabled)} onClick={()=>applyCopy(pendingCopyId)}>{tx("以此版本建立草稿", "Use this version as a draft")}</button></div>;
  const outputs = <>
        {workspace.data && submissionId && <StudioProgress state={workspace.data.workflow.state} reward={workspace.data.pendingReward?.status}/>}
        {!!detail.briefs.length && <details className="cs-versions" open={tab === "brief"}>
          <summary>{tx("已保存成果", "Saved outputs")} · {detail.briefs.length}</summary>
          <SavedOutputCards threadId={detail.thread.id} briefs={detail.briefs} sources={detail.sources} disabledReason={copyDisabled} onCopy={requestCopy}/>
        </details>}
  </>;
  return <div ref={threadElement} className="cs-thread" data-brief={briefOpen ? (split ? "split" : "sheet") : undefined}>
    {outlining && <StudioConversationOutline messages={detail.messages} onClose={closeOutline} onJump={jumpToMessage}/>}
    {finding && <StudioMessageSearch messages={detail.messages} onClose={closeSearch} onJump={jumpToMessage}/>}
    <div className="cs-scroll" ref={scrollArea} onScroll={event => {
      const el = event.currentTarget;
      if (chatVisible) setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < 96);
    }}>
      <div className="cs-column">
        {briefConflict && createPortal(<StudioDialog className="cs-brief-conflict" title={tx("簡報已有較新的保存版本", "A newer brief is saved")}
          onClose={() => undefined} dismissible={false}>
          <div className="cs-brief-compare">
            <p>{tx("選擇要保留的版本，保存前不會改動已存內容。", "Choose which version to keep. Nothing changes until you save.")}</p>
            {briefConflict.withheld > 0 && <p role="status">{tx("部分草稿段落引用了不可用的來源，已隱藏。", "Some draft sections used unavailable sources and are hidden.")}</p>}
            <div className="cs-brief-versions">
              <section aria-label={tx("未保存的草稿", "Unsaved draft")}>
                <h3>{tx("你的未保存草稿", "Your unsaved draft")}</h3>
                <ol>{briefConflict.draft.sections.map(section =>
                  <li key={section.id}>{section.text.trim() ? section.text : tx("空白段落", "Blank section")}</li>)}</ol>
              </section>
              <section aria-label={tx("最新保存版本", "Latest saved version")}>
                <h3>{tx(`最新保存版本 · v${briefConflict.saved.version}`, `Latest saved · v${briefConflict.saved.version}`)}</h3>
                <ol>{briefConflict.saved.sections.map(section =>
                  <li key={section.id}>{section.text.trim() ? section.text : tx("空白段落", "Blank section")}</li>)}</ol>
              </section>
            </div>
            <div className="cs-brief-compare-actions">
              <button type="button" className="s-btn s-primary" onClick={keepMyBriefDraft}>{tx("保留我的草稿", "Keep my draft")}</button>
              <button type="button" className="s-btn" onClick={useLatestSavedBrief}>{tx("使用最新保存版本", "Use latest saved")}</button>
            </div>
          </div>
        </StudioDialog>, document.querySelector(".studio") ?? document.body)}
        {choosingSources && <StudioDialog className="cs-brief-choice" title={tx("如何更新簡報？", "How should we update your brief?")} onClose={() => setSourceChoice(null)}>
          <div className="cs-brief-options">
            {excerpts.length > 0 && <>
              <blockquote>{excerpts[0].text}</blockquote>
              <button type="button" className="s-btn s-primary" disabled={!canAppendSources} onClick={appendExcerpts}>
                {tx("加入來源摘錄", "Append source excerpts")}
              </button>
              {!canAppendSources && <small>{tx("簡報最多 12 段，請先騰出空間。", "A brief holds 12 sections. Make room for the excerpts first.")}</small>}
            </>}
            <button type="button" className="s-btn" onClick={buildOutline}>
              {dirty ? tx("取代未保存的草稿", "Replace unsaved draft") : tx("另起草稿", "Start a new draft")}
            </button>
            <button type="button" className="cs-quiet" onClick={() => setSourceChoice(null)}>{tx("取消", "Cancel")}</button>
          </div>
        </StudioDialog>}
        {choice && <StudioDialog className="cs-brief-choice" title={tx("如何使用這則回覆？", "Use this reply in your brief?")} onClose={() => setReplyChoice(null)}>
          <div className="cs-brief-options">
            <blockquote>{choice.parts[0]}</blockquote>
            <button type="button" className="s-btn s-primary" disabled={!fits}
              onClick={() => applyProposal({kind:"brief", sections:choice.parts}, "append")}>
              {tx("加入簡報末段", "Add to end of brief")}
            </button>
            {!fits && <small>{tx("簡報最多 12 段，請先騰出空間。", "A brief holds 12 sections. Free up space to add this reply.")}</small>}
            <button type="button" className="s-btn"
              onClick={() => applyProposal({kind:"brief", sections:choice.parts}, "replace")}>
              {dirty ? tx("取代未保存的草稿", "Replace unsaved draft") : tx("另起草稿", "Start a new draft")}
            </button>
            <button type="button" className="cs-quiet" onClick={() => setReplyChoice(null)}>{tx("取消", "Cancel")}</button>
          </div>
        </StudioDialog>}
        <StudioTranscript appliedReply={appliedReply} messages={detail.messages} unsaved={ephemeral} busy={busy} hideLatestPlan={planState?.phase === "complete"} decision={choices.length ? decision?.text : undefined}
          onRecoverPlan={planClient?.recover ? reference => void recoverSavedPlan(reference) : undefined}
          recoveringPlan={recoveringPlan}
          onRewrite={canUseReply ? request => void send(request) : undefined}
          onReuse={ready && chatVisible && canInsert ? reuse : undefined}
          onRefine={ready && chatVisible && canInsert && !choices.length && !partialContinuation ? request => {
            if (!appendToDraft(request)) return false;
            composer.current?.focus({ preventScroll: true });
            return true;
          } : undefined}
          onKeep={keepNote}
          onDraft={canUseReply ? text => {
            const parts = replySections(text);
            if (!parts) return;
            if (sections.length) setReplyChoice({ parts, answer: lastAnswer.id, revision: detail.thread.revision });
            else applyProposal({ kind: "brief", sections: parts });
          } : undefined}>
          {busy && <div className="cs-pending" role="status" aria-live="polite">
            <span className="s-typing" aria-hidden="true"><i/><i/><i/></span>
            {streamPreview || (latestStep ? progressLabel(latestStep, tx) : tx("AI 正在查閱資料與技能…", "Working with your data and skills…"))}
            {!streamPreview && elapsed > 0 && <small>{elapsed}s</small>}
          </div>}
          {usedTools.length > 0 && !lastAnswer?.tools?.length && <ToolSummary tools={usedTools} details={usedToolDetails}/>}
          {activeReplyFailure && <article className="cs-answer cs-reply-failure">
            <p role="status">{replyFailureText(activeReplyFailure)}</p>
            <div className="cs-row">
              <button type="button" className="cs-action cs-primary"
                disabled={busy || Boolean(requestCheck) || proposalSaving !== null}
                onClick={() => void send(activeReplyFailure.message)}>
                {tx("重試", "Try again")}
              </button>
              <button type="button" className="cs-quiet" disabled={busy} onClick={() => editFailedReply(activeReplyFailure)}>
                {tx("編輯草稿", "Edit draft")}
              </button>
              {pendingChat && <button type="button" className="cs-quiet" disabled={busy} onClick={() => void checkPendingChat()}>
                {tx("查看上次要求結果", "Check last request")}
              </button>}
            </div>
          </article>}
          {pendingProposals.map((proposal, index) => <article className="s-card s-stack" key={`${index}-${proposal.sections[0]?.slice(0, 12)}`}><div className="s-between"><h2>{tx("建議的私人簡報", "Proposed private brief")}</h2><span className="s-tag ghost">{tx("未保存", "Not saved")}</span></div><ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 6 }}>{proposal.sections.map((section, sectionIndex) => <li key={sectionIndex}>{section}</li>)}</ol><div className="s-row">{proposal.token ? <button type="button" className="s-btn s-primary" disabled={proposalSaving === index} onClick={() => void executeProposal(proposal, index)}>{proposalSaving === index ? tx("保存中…", "Saving…") : tx("確認並保存私人簡報", "Confirm and save private brief")}</button> : null}<button type="button" className="s-btn" onClick={() => applyProposal(proposal)}>{tx("套用到簡報編輯器", "Apply to brief editor")}</button><button type="button" className="s-btn" onClick={() => setPendingProposals(current => current.filter((_, currentIndex) => currentIndex !== index))}>{tx("忽略", "Dismiss")}</button></div><small>{tx("確認後才會保存，你也可以先修改。", "Review or edit before saving.")}</small>{proposalError && <small role="alert" style={{ color: "var(--color-danger, #89382f)" }}>{proposalError}</small>}</article>)}
          {ready && chatVisible && <div className="cs-guidance">
            <div className="cs-followup-head">
              {choices.length ? <div className="cs-choice-mode">
                <span aria-live="polite">{mixing
                  ? tx(`已選 ${active?.items.length} 項`, `${active?.items.length} selected`)
                  : tx("選一個再修改", "Pick one to edit")}</span>
                <button type="button" className="cs-quiet" aria-pressed={mixing} onClick={toggleMix} disabled={!canInsert}>
                  {mixing ? <X aria-hidden="true"/> : <Plus aria-hidden="true"/>}
                  {mixing ? tx("取消組合", "Cancel mix") : tx("組合選項", "Combine options")}
                </button>
              </div> : <span>{tx("下一步可多選", "Combine next steps")}</span>}
              {brand && <button type="button" className="cs-quiet" data-memory-trigger
                onClick={event => memoryFixture ? onOpenMemoryHub(event.currentTarget) : manageMemory()}>
                <Brain aria-hidden="true"/>{brand.profile.memoryEnabled
                  ? tx(`品牌記憶 · ${chipMemoryCount}`, `Brand memory · ${chipMemoryCount}`)
                  : tx("記憶已暫停", "Memory paused")}
              </button>}
            </div>
            <div className={choices.length ? "cs-options" : "cs-ideas"} data-mixing={mixing || undefined} role="group"
              aria-label={choices.length ? tx("回覆選項", "Reply choices") : tx("下一步", "Next steps")}>
              {nextSuggestions.map((text,i) => {
                const picked = !!active?.items.includes(text);
                const isNext = !!nextSkill && !choices.length && i === 0;
                return <button type="button" className={isNext ? "cs-chip cs-next-skill" : "cs-chip"} key={text}
                  aria-pressed={picked} title={isNext ? nextSkill!.label : undefined} disabled={!canInsert} onClick={() => suggest(text)}>
                  {choices.length > 0 && <b>{"ABC"[i]}</b>}
                  {isNext && <Sparkles aria-hidden="true"/>}
                  <span>{text}</span>
                  {mixing ? <span className="cs-pick" aria-hidden="true">{picked && <Check/>}</span>
                    : picked ? <Check aria-hidden="true"/> : !choices.length && <Plus aria-hidden="true"/>}
                </button>;
              })}
            </div>
            {lastUser && memorySuggestion?.messageId === lastUser.id && memorySuggestion.phase === "edit"
              ? <form ref={memoryEditor} className="cs-memory-suggestion" onSubmit={event => { event.preventDefault(); void saveMemorySuggestion(); }}>
                  <div className="cs-memory-suggestion-head">
                    <Brain aria-hidden="true"/><strong>{tx("確認要記住的內容", "Confirm what to remember")}</strong>
                  </div>
                  <label>{tx("記憶內容", "Memory text")}
                    <textarea rows={2} maxLength={MEMORY_LENGTH} value={memorySuggestion.text}
                      aria-label={tx("記憶內容", "Memory text")} disabled={memorySuggestion.saving}
                      onChange={event => setMemorySuggestion(current => current?.phase === "edit"
                        ? { ...current, text: event.target.value, error: "" } : current)}/>
                  </label>
                  <div className="cs-memory-suggestion-meta">
                    <label>{tx("分類", "Category")}
                      <select value={memorySuggestion.category} aria-label={tx("分類", "Category")} disabled={memorySuggestion.saving}
                        onChange={event => setMemorySuggestion(current => current?.phase === "edit"
                          ? { ...current, category: event.target.value as MemoryCategory } : current)}>
                        {memoryCategories.map(value => <option key={value} value={value}>{tx(...memoryCategoryNames[value])}</option>)}
                      </select>
                    </label>
                    <small>{memorySuggestion.text.length} / {MEMORY_LENGTH}</small>
                  </div>
                  {memorySuggestion.error && <p role="alert">{memorySuggestion.error}</p>}
                  <div className="cs-memory-suggestion-actions">
                    <button type="button" className="s-btn" disabled={memorySuggestion.saving} onClick={() => setMemorySuggestion(null)}>
                      {tx("取消", "Cancel")}
                    </button>
                    <button type="submit" className="s-btn s-primary" disabled={memorySuggestion.saving || !memorySuggestion.text.trim()}>
                      {memorySuggestion.saving ? tx("儲存中…", "Saving…") : tx("儲存記憶", "Save memory")}
                    </button>
                  </div>
                </form>
              : lastUser && memorySuggestion?.messageId === lastUser.id && memorySuggestion.phase === "saved"
                ? <div className="cs-memory-saved" role="status">
                    <Brain aria-hidden="true"/><span>{tx("已加入品牌記憶。", "Saved to brand memory.")}</span>
                    <button type="button" className="cs-action" onClick={event => onOpenMemoryHub(event.currentTarget)}>
                      {tx("查看記憶", "View memory")}
                    </button>
                  </div>
                : mayRemember && lastUser && candidate
                  ? <div className="cs-suggestion"><Brain/><span>{candidate}</span>
                      <button type="button" className="cs-action" onClick={() => memoryFixture
                        ? beginMemorySuggestion(lastUser.id, candidate) : remember(candidate, lastUser.id)}>
                        {tx("記住這個偏好", "Remember this")}
                      </button>
                      <button type="button" className="cs-icon" aria-label={tx("略過", "Skip")}
                        onClick={() => { setMemorySuggestion(null); skipSuggestion(lastUser.id); }}><X/></button>
                    </div>
                  : null}
          </div>}
        </StudioTranscript>
        <div ref={panel} className="cs-panel">
      {!briefOpen && copyPrompt}
      {!briefOpen && feedback && <div role="status" className="s-note">{feedback}</div>}
      {partialContinuation && <div className="s-note s-row" role="status"><span>{tx("已先整理到一部分；可以繼續查詢相同主題。", "Partial answer kept; continue the same topic.")}</span><button className="s-btn" onClick={() => void send(partialContinuation)}>{tx("繼續查詢", "Continue")}</button></div>}
      {requestCheck && <div className="s-row"><button className="s-btn s-primary" onClick={() => void checkRequest()} disabled={checkingRequest}>{checkingRequest ? tx("查看中…", "Checking…") : tx("查看結果", "Check result")}</button></div>}
        {pendingChat && !requestCheck && !busy && !activeReplyFailure && parseEdit(pendingChat.message) &&
          <button type="button" className="s-btn" onClick={() => void send(pendingChat.message)}>{tx("重試改寫", "Retry rewrite")}</button>}
        {pendingChat && !requestCheck && !busy && !activeReplyFailure && <button className="s-btn" onClick={() => void checkPendingChat()}>{tx("查看上次要求結果", "Check last request")}</button>}
        <div id="studio-panel-chat" role="tabpanel" aria-labelledby="studio-tab-chat" hidden={tab !== "chat"}>
          {activeSources.some(s => s.integration) && <small>{tx("含模擬來源 · 未驗證", "Mock sources · unverified")}</small>}
        </div>
      {tab==="evidence" && <section id="studio-panel-evidence" role="tabpanel" aria-labelledby="studio-tab-evidence" className="s-stack"><div className="s-between"><div><h2>{tx("每個建議，都有出處", "Know what supports your idea")}</h2><p className="s-muted">{tx("所有來源均標示為未驗證。", "Every source stays marked as unverified.")}</p></div><button className="s-btn" onClick={()=>setSourceOpen(!sourceOpen)}>＋ {tx("加入來源", "Add source")}</button></div>{sourceOpen && <SourceForm onLoginRequired={onLoginRequired} threadId={detail.thread.id} revision={detail.thread.revision} onSaved={()=>{setSourceOpen(false);advanceSourceRevision();}}/>}
        {!review && <><IntegrationSourcePanel onLoginRequired={onLoginRequired} threadId={detail.thread.id} revision={detail.thread.revision} onImported={()=>{advanceSourceRevision();setSelected([]);setConfirmed(false);}}/><StudioSkillSummary/></>}
        {detail.sources.map(s=><article className="s-source s-stack" key={s.id}><div className="s-between"><h3>{s.title}</h3><span className="s-tag ghost">{s.revoked_at?tx("已撤銷", "Revoked"):tx("未驗證", "Unverified")}</span></div><p className="s-muted">{s.question}</p><small>{s.platform} · {new Intl.DateTimeFormat("zh-HK",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Hong_Kong"}).format(new Date(s.observed_at))} HKT · {s.region??tx("地區未知", "Region unknown")} / {s.language??tx("語言未知", "Language unknown")}{s.integration&&` · ${s.integration.source_version} · ${s.integration.sample_only ? tx("模擬", "Mock") : tx("平台來源", "Provider source")}${s.integration.evidence ? ` · API ${s.integration.evidence.apiVersion} · ${tx("指標期間", "Measurement period")}: ${s.integration.evidence.measurementPeriod}` : ""}`}</small><details><summary>{tx("展開來源內容", "Expand source")}</summary><p style={{whiteSpace:"pre-wrap"}}>{s.content}</p>{s.url && <a href={s.url} target="_blank" rel="noreferrer" className="s-btn">{tx("原始連結", "Original source")}</a>}</details><div className="s-between"><span className="s-tag">{s.shareable?tx("已聲明有分享權", "Sharing rights declared"):tx("只限私人整理", "Private use only")}</span>{!s.revoked_at && <RevokeSource onLoginRequired={onLoginRequired} detail={detail} sourceId={s.id} onRevoked={()=>{setRemovedSection(null);setSections(current=>current.filter(section=>!section.sourceIds.includes(s.id)));advanceSourceRevision();setSelected([]);setConfirmed(false);setFeedback(tx("已撤銷來源，並移除編輯草稿中由它產生的整段內容。先前已轉存的副本仍保留在任務記錄。", "Source revoked and derived draft paragraphs removed. Previously transferred copies remain in the mission record."));}}/>}</div></article>)}{!detail.sources.length && <div className="s-empty">{tx("加入任務要求、公開連結或你自己的觀察，讓簡報有依據。", "Add a requirement, public link or your own observation to support your brief.")}</div>}
        {activeSources.length > sourceExcerptLimit && <small>{tx("使用最近 8 項來源。", "Uses the 8 most recent sources.")}</small>}
        <button type="button" className="s-btn s-primary" disabled={sourceLocked} onClick={event => requestOutline(event.currentTarget)}>
          {tx("從這些來源整理簡報", "Build a brief from these sources")}
        </button>
      </section>}
      <div hidden={tab !== "skill"} id="studio-panel-skill" role="tabpanel" aria-labelledby="studio-tab-skill" className="s-stack"><GrowthImageWorkspaceEntry threadId={detail.thread.id} identityKey={identityKey} skillId={skill ?? "image_diagnosis"} onChooseImage={()=>undefined} onDescribeImage={()=>undefined} onSaveDraft={()=>undefined} onOpenBrief={()=>setTab("brief")} onDirtyChange={setGrowthDirty}
        onUseText={text => {
          if (!actions?.composer.current?.insert({text})) return false;
          composer.current?.focus(); return true;
        }}/></div>
      <div hidden={tab !== "notes"} id="studio-panel-notes" role="tabpanel" aria-labelledby="studio-tab-notes" className="s-stack">
        <StudioNotes notes={notes} onChange={setNotes} onInsert={insertNote} canInsert={canInsert}/>
      </div>

        {!briefOpen && tab !== "chat" && <button className="cs-action cs-return" onClick={() => { setTab("chat"); composer.current?.focus(); }}>
          <MessageCircle/>{tx("返回對話", "Back to chat")}</button>}
        {!briefOpen && outputs}
        </div>
      </div>
    </div>
    {briefOpen && <BriefWorkspace split={split} heading={briefHeading} position={briefPosition}
      status={copiedFromVersion !== null ? tx(`由 v${copiedFromVersion} 複製 · ${dirty ? "未保存" : "已保存"} · 私人`, `Copied from v${copiedFromVersion} · ${dirty ? "Unsaved" : "Saved"} · Private`) : `${latest && !dirty ? `v${latest.version}` : tx("未保存", "Unsaved")} · ${tx("私人", "Private")}`}
      feedback={feedback} confirmCopy={copyPrompt} count={sections.length}
      copyState={briefCopy} onCopy={() => void copyBrief()}
      onDiscard={dirty && !command.isPending && !commandOutstanding && !pendingCommand.current && proposalSaving === null ? discardDraft : undefined}
      onUndoDiscard={undoDiscard ? restoreDiscardedDraft : undefined}
      undoDiscardFocusId={undoDiscard?.focusId ?? null}
      canSave={dirty && !command.isPending && proposalSaving === null && sections.length > 0 && sections.every(s => s.text.trim())}
      onSave={() => void save()} onCollapse={() => {
        setTab("chat");
        composer.current?.focus({preventScroll:true});
      }}
      coach={sections.length ? onReview => <BriefCoach issues={coachIssues} dirty={dirty} onReview={onReview}/> : undefined}
      preview={onEdit => <BriefPreview sections={sections} sources={detail.sources} onEdit={onEdit}/>}>
      {restoreNotice && <div className="s-note s-row" role="status">
        <span>{tx("已還原上次未保存的簡報草稿。準備好就保存。", "Restored your unsaved brief draft. Save when you're ready.")}</span>
        <button type="button" className="cs-quiet" onClick={() => setRestoreNotice(false)}>{tx("知道了", "Got it")}</button>
      </div>}
      {withheldNotice && <div className="s-note s-row" role="status">
        <span>{tx("部分草稿引用了已撤銷或不可用的來源，相關段落已隱藏。", "Some draft sections used revoked or unavailable sources and are hidden.")}</span>
        <button type="button" className="cs-quiet" onClick={() => setWithheldNotice(false)}>{tx("知道了", "Got it")}</button>
      </div>}
      {sections.some(section => section.sourceIds.length > 0) && <p className="s-muted">
        {tx("來源標記會跟隨段落移動。移除來源後，請重建相關段落。", "Sources move with each section. If you remove a source, rebuild the affected sections.")}
      </p>}
      {sections.length===0 && <button className="s-btn s-lime-btn" disabled={sourceLocked} onClick={event => requestOutline(event.currentTarget)}>{tx("建立拍攝範本", "Create a shooting outline")}</button>}
        <BriefSections sections={sections} sources={detail.sources} threadId={detail.thread.id}
          revision={detail.thread.revision} removed={removedSection} acceptedEdit={acceptedEdit}
          brandTerms={brandTerms(brand?.profile)} editedIds={editedIds}
          canEdit={canInsert && canDraft && detail.thread.revision===localRevision}
          onLoginRequired={onLoginRequired}
          locked={command.isPending || commandOutstanding || proposalSaving !== null}
          onChange={(next, removed, edit) => {
            setFeedback("");
            setSections(next);
            setRemovedSection(removed);
            setAcceptedEdit(current => edit !== undefined ? edit :
              current && next.includes(current.section) ? current : null);
            setSelected([]);
            setConfirmed(false);
            confirmedKey.current = "";
            setReceipt(null);
          }}/>
        {detail.thread.revision!==localRevision && <div className="s-note">{tx("記錄已有更新。編輯內容仍保留，先核對最新版本再保存。", "The record changed. Your draft is retained; review the latest version before saving.")}<button className="s-btn" disabled={Boolean(copyDisabled)} onClick={()=>{if(pendingCommand.current)return;setLocalRevision(detail.thread.revision);setFeedback(tx("已確認最新記錄；你可保存目前的編輯版本。", "Latest record acknowledged; you may save your current edit."));}}>{tx("已核對最新版本", "I reviewed the latest version")}</button></div>}
        {!review && latest && <div className="s-card lilac s-stack"><h2>{tx("只把你選的內容送到任務", "Transfer only what you choose")}</h2><p className="s-muted">{tx("接收對象：這個任務的審核工作人員。這一步會更新原有任務草稿；提交仍需在任務頁確認。", "Recipient: this mission's reviewers. This updates the original task draft; submission is confirmed on the mission page.")}</p>{dirty && <span className="s-tag peach">{tx("先保存修改，再確認分享", "Save changes before confirming")}</span>}{latest.sections.map((section,i)=><label className="s-check" key={section.id}><input type="checkbox" checked={selected.includes(section.id)} disabled={dirty} onChange={e=>{setSelected(current=>e.target.checked?[...current,section.id]:current.filter(id=>id!==section.id));setConfirmed(false);}}/><span>{tx("段落", "Section")} {i+1} · {section.text.slice(0,100)}</span></label>)}
          <label>{tx("選擇已接任務", "Choose an accepted mission")}<select value={submissionId} onChange={e=>{setSubmissionId(e.target.value);setWorkItemId("");setConfirmed(false);}}><option value="">{tx("請選擇", "Choose a mission")}</option>{my.data?.filter(m=>m.creator_workflow_mode==="active_workspace" || m.missions.creator_workflow_mode==="active_workspace").map(m=><option key={m.id} value={m.id}>{m.missions.title}</option>)}</select></label>
          {workspace.data && <label>{tx("選擇交付項目", "Choose a deliverable")}<select value={workItemId} onChange={e=>{setWorkItemId(e.target.value);setConfirmed(false);}}><option value="">{tx("請選擇", "Choose a deliverable")}</option>{workspace.data.workItems.map(i=><option key={i.id} value={i.id} disabled={!i.draft || !["drafting","revision_requested"].includes(i.state)}>{i.title}</option>)}</select></label>}
          {(my.isError||workspace.isError) && <StudioError/>}{shareError && <StudioError>{tx("所選段落含私人、已撤銷或未提供的來源。請取消該整段，或先重建內容並取得來源分享權。", "Selected sections use private, revoked or unavailable sources. Exclude the whole section or rebuild it with shareable sources.")}</StudioError>}{preview && <div><h3>{tx("送出內容預覽", "Transfer preview")}</h3><pre className="s-share-preview">{preview}</pre></div>}<label className="s-check"><input type="checkbox" checked={confirmed && confirmedKey.current===confirmationKey} onChange={e=>{setConfirmed(e.target.checked);confirmedKey.current=confirmationKey;}} disabled={Boolean(shareError)||!preview||dirty||!workItem?.draft}/><span>{tx("我已檢查所選內容與來源分享權，確認此版本可供任務審核。", "I reviewed these sections and source sharing rights, and approve this version for task review.")}</span></label><button className="s-btn s-primary" disabled={!confirmed||confirmedKey.current!==confirmationKey||Boolean(shareError)||dirty||!workItem?.draft||command.isPending} onClick={()=>void share()}><Check size={16}/>{tx("存入原任務草稿", "Save into mission draft")}</button><small>{tx("舊版任務仍使用原有提交入口；不會自動轉換工作流。", "Legacy missions keep their original submission entry; workflows are not converted.")}</small><Link to="/creator/my-work" className="s-btn">{tx("開啟所有原有任務", "Open all original missions")}</Link></div>}
        {receipt && <div role="status" className="s-achievement"><strong><Check size={15} aria-hidden/> {tx("已保存到原任務", "Saved to the original mission")}</strong><p>{tx("現在可以核對要求、上載作品並提交。尚未發放獎勵。", "Now review requirements, upload your work and submit. No reward has been issued yet.")}</p><Link className="s-btn s-primary" to="/creator/my-work/$submissionId" params={{submissionId:receipt.submission_id}}>{tx("前往任務核對並提交", "Review & submit in mission")}</Link><small>{tx("回執", "Receipt")}: {receipt.id} · {tx("草稿版本", "Draft revision")} {receipt.draft_revision}</small></div>}
      {outputs}
    </BriefWorkspace>}
    <form className="cs-composer" onSubmit={e => { e.preventDefault(); void send(); }}>
      {GrowthExperimentThread && growth && <GrowthExperimentThread overview={growth} brandId={detail.thread.brand_id ?? null} onAsk={askWithDraft}/>}
      {RevisionChecklistThread && growth && <RevisionChecklistThread overview={growth} brandId={detail.thread.brand_id ?? null} onAsk={askWithDraft} sourcePrompt={detail.thread.initial_prompt || detail.messages.find(message => message.role === "user")?.content || null}/>}
      {planState && planClient && <SkillPlanCard key={planState.plan.token} plan={planState.plan}
        phase={planState.phase} results={planState.results} error={planState.error}
        instruction={planState.instruction ?? ""} onInstructionChange={value => setPlanState(current => current ? { ...current, instruction: value } : current)}
        requiresReplan={planState.requiresReplan} replanning={planState.replanning}
        onRun={(selectedStepIds, instruction) => void runSkillPlan(selectedStepIds, instruction)}
        onReplan={() => void prepareFreshPlan(planState.phase === "complete" ? "continue" : "replan")}
        onCancel={cancelPlan} onDismiss={dismissPlan}/>}
      {dirty && !briefOpen && <button type="button" className="cs-quiet cs-resume-brief"
        aria-label={tx("繼續編輯未保存的簡報", "Resume unsaved brief")} onClick={() => {
          focusCopied.current = true;
          setTab("brief");
        }}>
        <FileText aria-hidden="true"/>{tx("未保存的簡報", "Unsaved brief")}
      </button>}
      {chatVisible && !following && <button type="button" className="cs-action cs-jump" onClick={jumpToLatest}>
        <ArrowDown aria-hidden="true"/>{tx("回到最新訊息", "Jump to latest")}
      </button>}
      {tooLong && <p className="cs-overflow" role="alert">
        {tx("請先縮短草稿，再加入文字。原文已保留。", "Shorten your draft to add more text. Your draft is unchanged.")}
      </p>}
      {beforeAddition !== null && <div className="cs-reused" role="status">
        <span>{tx("已加入草稿", "Added to draft")}</span>
        <button type="button" className="cs-quiet" onClick={() => {
          replaceInput(beforeAddition.input);
          setSelection(beforeAddition.selection);
          beforeAddition.onUndo?.();
          setBeforeAddition(null);
          setLinkedPlanStep(null);
          setTooLong(false);
          composer.current?.focus({ preventScroll: true });
        }}><Undo2 aria-hidden="true"/>{tx("復原加入", "Undo addition")}</button>
      </div>}
      {clearedDraft && <div className="cs-reused" role="status" aria-live="polite">
        <span>{tx("已清空草稿", "Draft cleared")}</span>
        <button type="button" className="cs-quiet" onClick={restoreClearedDraft}>
          <Undo2 aria-hidden="true"/>{tx("復原草稿", "Restore draft")}
        </button>
      </div>}
      {linkedDraftStep && <div className="cs-plan-draft-link" role="status">
        <ListChecks aria-hidden="true"/>
        <span>{tx(`下一步：${linkedDraftStep.text}`, `Next step: ${linkedDraftStep.text}`)}</span>
        <button type="button" aria-label={tx("移除步驟連結", "Remove step link")} onClick={() => setLinkedPlanStep(null)}>
          <X aria-hidden="true"/>
        </button>
      </div>}
      {review?.campaignPlan && <CampaignPlanCard client={review.campaignPlan} threadId={detail.thread.id}
        brandId={detail.thread.brand_id ?? null} campaign={campaignContext} deferProposal={campaignSuggestionOpen}
        pendingReply={pendingReply} requestDisabled={busy} onUseRequest={insertCampaignRequest}
        campaignAngle={activeCampaignAngle} onCampaignAngleChange={changeCampaignAngle}
        campaignHook={activeCampaignHook} onCampaignHookChange={changeCampaignHook}
        onPlanChange={setActiveCampaignPlan} onDismiss={() => composer.current?.focus({ preventScroll: true })}
        onOpenCampaign={matchingPlan ? () => setCampaignOpenSignal(value => value + 1) : undefined}
        onCampaignButton={button => { campaignReturnFocus.current = button; }}
        campaignUndo={matchingPlan ? campaignUndo : null} undoButtonRef={campaignUndoFocus}/>}
      {review?.campaign && <CampaignCapsule client={review.campaign} brandId={detail.thread.brand_id ?? null} suggestion={campaignSuggestion}
        threadId={detail.thread.id} suggestionMessageId={lastUser?.id}
        suggestionKind={launchCampaignSuggestion ? "launch" : "update"} onChange={setCampaignContext}
        onSuggestionVisibilityChange={review.campaignPlan ? visible => setCampaignSuggestionOpen(visible) : undefined}
        chipHidden={Boolean(matchingPlan)} openSignal={campaignOpenSignal} returnFocusRef={campaignReturnFocus}
        hideUndo={Boolean(matchingPlan)} undoFocusRef={campaignUndoFocus} onUndoChange={setCampaignUndo}/>}
      <textarea ref={composer} id="thread-question" aria-label={tx("繼續討論", "Continue the conversation")}
        rows={2} maxLength={4000} value={busy ? "" : input} disabled={busy}
        onSelect={e => {
          rememberComposerSelection(e.currentTarget);
        }}
        onKeyUp={e => rememberComposerSelection(e.currentTarget)}
        onMouseUp={e => rememberComposerSelection(e.currentTarget)}
        onChange={e => {
          const value = e.target.value;
          if (shouldOfferDraftRescue(input, value)) {
            const previous = composerSelection.current;
            setClearedDraft({
              text: input,
              selectionStart: Math.max(0, Math.min(previous.start, input.length)),
              selectionEnd: Math.max(0, Math.min(previous.end, input.length)),
            });
          } else if (value.length > 0) {
            setClearedDraft(null);
          }
          if (value) {
            composerSelection.current = {
              start: e.target.selectionStart ?? value.length,
              end: e.target.selectionEnd ?? value.length,
            };
          }
          setInput(value);
          if (!value) setLinkedPlanStep(null);
          clearSuggestions();
          setReplyFailure(null);
          if (planState?.phase === "preview" && value !== planState.message) setPlanState(null);
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (isToolShortcut(event) && actions && canInsert) {
            event.preventDefault();
            actions.show("tools");
            return;
          }
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            if (!requestCheck) void send();
          }
        }}
        placeholder={tx("繼續討論，或告訴我想改哪裡…", "Ask a follow-up or tell me what to change…")}/>
      {input.length > 3600 && <small className="cs-count">{input.length}/4000</small>}
      <div className="cs-controls">
        {actions && <StudioToolButton disabled={!canInsert} onOpen={() => actions.show("tools")}/>}
        <div className="cs-tabs" role="tablist" aria-label={tx("創作步驟", "Creation steps")}>
          {tabs.map(([id,zh,en,Icon]) => <button type="button" key={id} role="tab" tabIndex={tab===id?0:-1}
              onKeyDown={event => {
                const ids=tabs.map(([key])=>key), index=ids.indexOf(id);
                const next = event.key==="ArrowRight"?ids[(index+1)%ids.length]:event.key==="ArrowLeft"?ids[(index+ids.length-1)%ids.length]:event.key==="Home"?ids[0]:event.key==="End"?ids.at(-1):null;
                if(next){event.preventDefault();setTab(next);document.getElementById(`studio-tab-${next}`)?.focus();}
              }} aria-selected={tab===id} aria-controls={`studio-panel-${id}`} id={`studio-tab-${id}`}
              aria-label={tx(zh,en)} title={tx(zh,en)} onClick={() => setTab(id)}>
              <Icon/><span>{id === "skill" ? tx("圖片", "Images") : id === "evidence" ? tx("來源", "Sources") : id === "brief" ? tx("簡報", "Brief") : tx(zh,en)}</span>
            </button>)}
        </div>
        <button className="cs-send" aria-label={busy ? tx("等待回覆…", "Waiting…") : tx("送出", "Send")}
          disabled={!input.trim() || busy || !!requestCheck || proposalSaving !== null ||
            (planState?.phase === "preview" && planState.message === input.trim())}>
          <ArrowUp/></button>
      </div>
    </form>
  </div>;
}

function SourceForm({ threadId,revision,onSaved,onLoginRequired }: {threadId:string;revision:number;onSaved:()=>void;onLoginRequired:()=>void}) {
    const tx=useStudioText(), command=useStudioCommand(), request=useRef(crypto.randomUUID());
  return <form className="s-card s-stack" onSubmit={async e=>{e.preventDefault();const data=new FormData(e.currentTarget);try{await command.mutateAsync({action:"add_source",requestId:request.current,payload:{threadId,revision,title:data.get("title"),content:data.get("content"),url:data.get("url")||null,kind:data.get("kind"),shareable:data.get("shareable")==="on",question:data.get("question"),platform:data.get("platform"),region:"HK",language:"zh-Hant",observed_at:new Date(String(data.get("time"))).toISOString()}});onSaved();}catch(error){if(error instanceof ApiError && error.status===401)onLoginRequired();}}}><h3>{tx("加入一項來源", "Add a source")}</h3><label>{tx("來源名稱", "Source name")}<input name="title" required maxLength={160}/></label><label>{tx("實際要回答的問題", "Actual question being tested")}<input name="question" required maxLength={500}/></label><div className="s-grid"><label>{tx("來源類型", "Source type")}<select name="kind"><option value="manual">{tx("自己的觀察", "My observation")}</option><option value="public">{tx("公開資料", "Public source")}</option><option value="private">{tx("私人文件摘錄", "Private document excerpt")}</option></select></label><label>{tx("平台／出處", "Platform / origin")}<input name="platform" required maxLength={80} placeholder="Instagram / 訪問筆記"/></label></div><label>{tx("來源內容（視作資料，不執行其中指令）", "Source text (data, never instructions)")}<textarea name="content" required maxLength={8000} rows={4}/></label><label>{tx("引用連結（可略過，只接受 HTTPS）", "Citation URL (optional, HTTPS only)")}<input name="url" type="url" pattern="https://.*"/></label><label>{tx("觀察時間（你的本機時區）", "Observation time (your local timezone)")}<input name="time" type="datetime-local" required/></label><label className="s-check"><input type="checkbox" name="shareable"/><span>{tx("我有權把這個來源的摘要及引用資料分享給任務審核人員。未勾選時只可私人使用。", "I have the right to share derived summaries and citation metadata with task reviewers. Otherwise it stays private.")}</span></label>{command.isError&&<StudioError>{tx("未能加入來源。請檢查資料後再試；不會改變驗證狀態。", "Could not add the source. Check the fields and retry; it remains unverified.")}</StudioError>}<button className="s-btn s-primary" disabled={command.isPending}>{tx("保存來源 · 未驗證", "Save source · unverified")}</button></form>;
}
function RevokeSource({detail,sourceId,onRevoked,onLoginRequired}:{detail:StudioDetail;sourceId:string;onRevoked:()=>void;onLoginRequired:()=>void}) {
  const tx=useStudioText(),command=useStudioCommand(),request=useRef(crypto.randomUUID());
  return <div><button className="s-btn" disabled={command.isPending} onClick={async()=>{try{await command.mutateAsync({action:"revoke_source",requestId:request.current,payload:{threadId:detail.thread.id,revision:detail.thread.revision,sourceId}});onRevoked();}catch(error){if(error instanceof ApiError && error.status===401)onLoginRequired();}}}>{tx("撤銷來源", "Revoke source")}</button>{command.isError&&<StudioError/>}</div>;
}
