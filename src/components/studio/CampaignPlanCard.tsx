import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, ChevronUp, Lightbulb, ListChecks, Plus, Trash2, Undo2 } from "lucide-react";
import { ApiError } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { CampaignContext } from "@/lib/planning/campaignContext";
import {
  CAMPAIGN_NEXT_REQUEST_LIMITS,
  CAMPAIGN_PLAN_LIMITS,
  campaignPlanFingerprint,
  campaignPlanIssue,
  campaignPlanStepForRequest,
  nextCampaignPlanStep,
  proposeCampaignPlan,
  suggestCampaignNextRequest,
  type CampaignPlan,
  type CampaignPlanClient,
  type CampaignPlanDraft,
  type CampaignPlanIssue,
  type CampaignPlanReference,
  type CampaignPlanStep,
} from "@/lib/studio/campaignPlan";
import { CampaignAngleCard } from "./CampaignAngleCard";
import { CampaignHookCard } from "./CampaignHookCard";
import { CampaignStepPicker } from "./CampaignStepPicker";
import { useStudioText } from "./StudioPrimitives";
import type { CampaignUndoAction } from "./CampaignCapsule";
import "./campaign-plan.css";

function rememberedDismissal(client: CampaignPlanClient, threadId: string) {
  const current = client.current(threadId);
  if (!current) return null;
  const dismissed = client.currentDismissedNextStep(threadId, current.id, current.campaignVersion);
  if (!dismissed) return null;
  const chosen = client.currentNextStep(threadId, current.id, current.campaignVersion);
  const next = chosen ?? nextCampaignPlanStep(current)?.id ?? null;
  return next === dismissed ? `${current.id}:${dismissed}` : null;
}

type EditingState = {
  draft: CampaignPlanDraft;
  baseline: CampaignPlanDraft;
  basePlan: CampaignPlan | null;
  reference: CampaignPlanReference;
};

type CampaignPlanProps = {
  client: CampaignPlanClient;
  threadId: string;
  brandId: string | null;
  campaign: CampaignContext | null;
  deferProposal?: boolean;
  requestDisabled?: boolean;
  pendingReply?: { id: string; message: string; stepId?: string | null } | null;
  campaignAngle?: string | null;
  campaignHook?: string | null;
  onCampaignAngleChange?: (text: string | null) => void;
  onCampaignHookChange?: (text: string | null) => void;
  onPlanChange?: (plan: CampaignPlan | null) => void;
  onUseRequest?: (request: string, stepId: string, onUndo: () => void) => boolean;
  onDismiss?: () => void;
  onOpenCampaign?: () => void;
  onCampaignButton?: (button: HTMLButtonElement | null) => void;
  campaignUndo?: CampaignUndoAction | null;
  undoButtonRef?: RefObject<HTMLButtonElement | null>;
};

function cloneSteps(steps: CampaignPlanDraft["steps"]): CampaignPlanDraft["steps"] {
  return steps.map(step => ({ id: step.id, text: step.text, done: step.done }));
}

export function CampaignPlanCard(props: CampaignPlanProps) {
  return <CampaignPlanEditor key={JSON.stringify([props.threadId, props.brandId])} {...props}/>;
}

function CampaignPlanEditor({ client, threadId, brandId, campaign, deferProposal = false, requestDisabled = false, pendingReply, campaignAngle, campaignHook, onCampaignAngleChange, onCampaignHookChange, onPlanChange, onUseRequest, onDismiss, onOpenCampaign, onCampaignButton, campaignUndo, undoButtonRef }: CampaignPlanProps) {
  const tx = useStudioText();
  const { lang } = useI18n();
  const locale = lang === "en" ? "en" : "zh";
  const listId = useId();
  const requestId = useId();
  const directionId = useId();
  const planContentId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const nextReviewButton = useRef<HTMLButtonElement>(null);
  const nextStepButton = useRef<HTMLButtonElement>(null);
  const directionSummary = useRef<HTMLButtonElement>(null);
  const minimizePlanButton = useRef<HTMLButtonElement>(null);
  const expandPlanButton = useRef<HTMLButtonElement>(null);
  const campaignButton = useRef<HTMLButtonElement>(null);
  const replyDoneButton = useRef<HTMLButtonElement>(null);
  const requestField = useRef<HTMLTextAreaElement>(null);
  const fields = useRef(new Map<string, HTMLInputElement>());
  const focusAfter = useRef<string | null>(null);
  const onPlanChangeRef = useRef(onPlanChange);
  const [plan, setPlan] = useState<CampaignPlan | null>(() => client.current(threadId));
  const [editing, setEditing] = useState<EditingState | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [offerUndo, setOfferUndo] = useState<string | null>(null);
  const [removedPlan, setRemovedPlan] = useState<{ plan: CampaignPlan; dismissedVersion: string } | null>(null);
  const [removedStep, setRemovedStep] = useState<{ step: CampaignPlanStep; index: number } | null>(null);
  const [movedStep, setMovedStep] = useState<{ id: string; from: number; to: number } | null>(null);
  const [chosenNextStepId, setChosenNextStepId] = useState<string | null>(() => {
    const current = client.current(threadId);
    return current ? client.currentNextStep(threadId, current.id, current.campaignVersion) : null;
  });
  const [suppressedNextKey, setSuppressedNextKey] = useState<string | null>(() => rememberedDismissal(client, threadId));
  const [suggestionUndo, setSuggestionUndo] = useState<string | null>(() => rememberedDismissal(client, threadId));
  const [pickingNextStep, setPickingNextStep] = useState(false);
  const [directionExpanded, setDirectionExpanded] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const foldRestored = useRef(false);
  const [requestStepId, setRequestStepId] = useState<string | null>(null);
  const [requestText, setRequestText] = useState("");
  const [requestError, setRequestError] = useState("");
  const [dismissedReplyId, setDismissedReplyId] = useState<string | null>(null);
  const [dismissedReplyUndo, setDismissedReplyUndo] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [completionUndo, setCompletionUndo] = useState<{ planId: string; stepId: string; revision: number; chosenStepId: string | null } | null>(null);

  useEffect(() => {
    onPlanChangeRef.current = onPlanChange;
  }, [onPlanChange]);

  useEffect(() => {
    onPlanChangeRef.current?.(plan);
  }, [plan]);

  useEffect(() => {
    if (dismissedReplyUndo && pendingReply?.id !== dismissedReplyUndo) setDismissedReplyUndo(null);
  }, [pendingReply?.id, dismissedReplyUndo]);

  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    if (target === "heading") heading.current?.focus({ preventScroll: true });
    else if (target === "review") reviewButton.current?.focus({ preventScroll: true });
    else if (target === "add") addButton.current?.focus({ preventScroll: true });
    else if (target === "keep") keepButton.current?.focus({ preventScroll: true });
    else if (target === "remove") removeButton.current?.focus({ preventScroll: true });
    else if (target === "next-review") nextReviewButton.current?.focus();
    else if (target === "next-step-pick") nextStepButton.current?.focus();
    else if (target === "minimize-plan") minimizePlanButton.current?.focus({ preventScroll: true });
    else if (target === "expand-plan") expandPlanButton.current?.focus({ preventScroll: true });
    else if (target === "reply") replyDoneButton.current?.focus({ preventScroll: true });
    else if (target === "request") {
      requestField.current?.focus();
      requestField.current?.setSelectionRange(requestField.current.value.length, requestField.current.value.length);
    }
    else if (target.startsWith("step:")) {
      const field = fields.current.get(target.slice(5));
      if (field) {
        field.focus({ preventScroll: true });
        field.setSelectionRange(field.value.length, field.value.length);
      }
    }
  }, [editing, plan, expanded, confirmRemove, suppressedNextKey, requestStepId, dismissedReplyId, dismissedVersion, pickingNextStep, minimized]);
  useEffect(() => {
    if (!plan) return;
    setChosenNextStepId(current => current && plan.steps.some(step => step.id === current && !step.done) ? current : null);
  }, [plan]);
  useEffect(() => {
    if (offerUndo && offerUndo !== campaign?.contextVersion) setOfferUndo(null);
  }, [offerUndo, campaign?.contextVersion]);

  const dirty = editing ? campaignPlanFingerprint(editing.draft) !== campaignPlanFingerprint(editing.baseline) : false;
  const version = campaign?.contextVersion ?? null;
  const matchesCampaign = Boolean(plan && campaign && plan.campaignId === campaign.id && plan.campaignVersion === version);
  const outdated = Boolean(plan && campaign && !matchesCampaign);
  useEffect(() => {
    if (!matchesCampaign) resetRequest();
  }, [matchesCampaign]);
  const visibleProposal = Boolean(campaign && !plan && !editing && !deferProposal && version
    && version !== dismissedVersion && !client.isDismissed(threadId, version));
  const doneCount = plan?.steps.filter(step => step.done).length ?? 0;
  const firstUnfinishedStep = plan ? nextCampaignPlanStep(plan) : null;
  const chosenStep = plan && chosenNextStepId ? plan.steps.find(step => step.id === chosenNextStepId && !step.done) ?? null : null;
  const nextStep = chosenStep ?? firstUnfinishedStep;
  const usingChosenStep = Boolean(chosenStep);
  const unfinishedSteps = plan?.steps.filter(step => !step.done) ?? [];
  const nextStepKey = plan && nextStep ? `${plan.id}:${nextStep.id}` : null;
  const activeDeadline = matchesCampaign ? campaign?.deadline ?? null : null;
  const nextSuggestionVisible = Boolean(plan && nextStep && nextStepKey && nextStepKey !== suppressedNextKey
    && matchesCampaign && !confirmRemove);
  const canRestoreSuggestion = Boolean(plan && nextStep && nextStepKey && suggestionUndo === nextStepKey
    && suppressedNextKey === nextStepKey && matchesCampaign
    && !confirmRemove && !requestStepId);
  // Older preview replies lack step metadata. An explicit null means the creator unlinked the draft.
  const trackedStep = plan && pendingReply && !editing && matchesCampaign && !requestStepId
    ? (pendingReply.stepId === undefined
      ? campaignPlanStepForRequest(pendingReply.message, plan)
      : plan.steps.find(step => !step.done && step.id === pendingReply.stepId) ?? null)
    : null;
  const replyStep = pendingReply?.id === dismissedReplyId ? null : trackedStep;
  const canUndoCompletion = Boolean(plan && completionUndo && completionUndo.planId === plan.id
    && completionUndo.revision === plan.revision
    && plan.steps.some(step => step.id === completionUndo.stepId && step.done));
  const canUndoDismiss = Boolean(trackedStep && pendingReply && dismissedReplyUndo === pendingReply.id
    && dismissedReplyId === pendingReply.id);
  const angleAvailable = Boolean(onCampaignAngleChange && campaign && matchesCampaign && !requestStepId && !confirmRemove
    && ((nextSuggestionVisible && !replyStep) || campaignAngle));
  const hookAvailable = Boolean(onCampaignHookChange && campaign && matchesCampaign && campaignAngle && !requestStepId && !confirmRemove);
  const collapseDirection = Boolean(angleAvailable && hookAvailable && campaignAngle && campaignHook);
  const previousCampaignHook = useRef(campaignHook ?? null);

  useEffect(() => {
    const previous = previousCampaignHook.current;
    previousCampaignHook.current = campaignHook ?? null;
    if (previous || !campaignHook || !collapseDirection || directionExpanded) return;
    const frame = requestAnimationFrame(() => directionSummary.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [collapseDirection, directionExpanded, campaignHook]);
  useEffect(() => {
    if (!campaignHook && directionExpanded) setDirectionExpanded(false);
  }, [campaignHook, directionExpanded]);
  useEffect(() => {
    setDirectionExpanded(false);
  }, [campaign?.contextVersion]);
  useEffect(() => {
    if (!plan || !matchesCampaign || outdated) setMinimized(false);
    if (plan && campaign && !matchesCampaign) {
      client.setPlanMinimized({ threadId, planId: plan.id, campaignVersion: plan.campaignVersion, minimized: false });
    }
  }, [campaign, client, matchesCampaign, outdated, plan, threadId]);
  useEffect(() => {
    if (foldRestored.current || !plan || !campaign) return;
    foldRestored.current = true;
    if (matchesCampaign && client.isPlanMinimized(threadId, plan.id, plan.campaignVersion)) setMinimized(true);
  }, [campaign, client, matchesCampaign, plan, threadId]);

  useEffect(() => {
    onCampaignButton?.(matchesCampaign && onOpenCampaign ? campaignButton.current : null);
    return () => onCampaignButton?.(null);
  }, [matchesCampaign, onOpenCampaign, onCampaignButton, plan, editing, minimized]);

  function campaignTitle(title: string) {
    if (!onOpenCampaign || !matchesCampaign) return title;
    return <button ref={campaignButton} type="button" className="cs-campaign-plan-context"
      aria-label={tx(`活動背景：${title}`, `Campaign context: ${title}`)} aria-haspopup="dialog"
      onClick={onOpenCampaign}><span>{title}</span><ChevronRight aria-hidden="true"/></button>;
  }

  function resetRequest() {
    setRequestStepId(null);
    setRequestText("");
    setRequestError("");
  }

  function referenceFor(context: CampaignContext): CampaignPlanReference {
    return { campaignId: context.id, campaignVersion: context.contextVersion, campaignTitle: context.title };
  }

  function reviewProposal(context: CampaignContext, basePlan: CampaignPlan | null) {
    const draft = proposeCampaignPlan(context, locale);
    resetRequest();
    setSuppressedNextKey(null);
    setError("");
    setEditing({
      draft,
      baseline: { steps: cloneSteps(draft.steps) },
      basePlan,
      reference: referenceFor(context),
    });
    focusAfter.current = draft.steps[0] ? `step:${draft.steps[0].id}` : "add";
  }

  function editPlan() {
    if (!plan) return;
    const draft = { steps: cloneSteps(plan.steps) };
    resetRequest();
    setSuppressedNextKey(null);
    setError("");
    setConfirmRemove(false);
    setEditing({
      draft,
      baseline: { steps: cloneSteps(plan.steps) },
      basePlan: plan,
      reference: { campaignId: plan.campaignId, campaignVersion: plan.campaignVersion, campaignTitle: plan.campaignTitle },
    });
    focusAfter.current = plan.steps[0] ? `step:${plan.steps[0].id}` : "add";
  }

  function dismissProposal() {
    if (!campaign) return;
    client.dismiss(threadId, campaign.contextVersion);
    setDismissedVersion(campaign.contextVersion);
    setOfferUndo(campaign.contextVersion);
    setError("");
    onDismiss?.();
    focusAfter.current = "heading";
  }

  function restoreOffer() {
    if (!campaign || offerUndo !== campaign.contextVersion) {
      setOfferUndo(null);
      return;
    }
    client.restoreDismissal(threadId, campaign.contextVersion);
    setDismissedVersion(null);
    setOfferUndo(null);
    focusAfter.current = "review";
  }

  function errorMessage(value: unknown) {
    if (value instanceof ApiError) {
      if (value.code === "STALE_CAMPAIGN_PLAN") {
        return tx("活動計劃已更新，請重新開啟最新版本。", "This campaign plan changed. Reopen the latest version.");
      }
      if (value.code === "INVALID_CAMPAIGN_PLAN") {
        return tx("請檢查計劃步驟後再試一次。", "Check the plan steps and try again.");
      }
    }
    return tx("未能更新活動計劃，請再試一次。", "Could not update the campaign plan. Please try again.");
  }

  function issueMessage(issue: CampaignPlanIssue) {
    if (issue === "required") return tx("請至少加入一個步驟。", "Add at least one step.");
    if (issue === "empty") return tx("請填寫每個步驟，或移除空白步驟。", "Fill in each step or remove the empty one.");
    if (issue === "too-long") return tx(`每個步驟最多 ${CAMPAIGN_PLAN_LIMITS.step} 個字元。`, `Each step can be up to ${CAMPAIGN_PLAN_LIMITS.step} characters.`);
    if (issue === "too-many") return tx(`最多可有 ${CAMPAIGN_PLAN_LIMITS.steps} 個步驟。`, `A plan can have up to ${CAMPAIGN_PLAN_LIMITS.steps} steps.`);
    return tx("每個步驟需要獨立編號，請重新加入步驟。", "Each step needs its own identity. Add it again.");
  }

  function closeEditor() {
    if (!editing) return;
    if (dirty && !window.confirm(tx("放棄未確認的活動計劃修改？", "Discard your unsaved campaign plan changes?"))) return;
    setEditing(null);
    setError("");
    setConfirmRemove(false);
    setRemovedStep(null);
    setMovedStep(null);
    if (plan) {
      setExpanded(true);
      focusAfter.current = "heading";
    } else {
      focusAfter.current = "review";
    }
  }

  function updateStep(index: number, text: string) {
    if (!editing) return;
    setError("");
    setEditing({
      ...editing,
      draft: { steps: editing.draft.steps.map((step, at) => at === index ? { ...step, text } : step) },
    });
  }

  function moveStep(index: number, delta: -1 | 1) {
    if (!editing) return;
    const target = index + delta;
    if (target < 0 || target >= editing.draft.steps.length) return;
    const steps = [...editing.draft.steps];
    const moving = steps[index];
    [steps[index], steps[target]] = [steps[target], steps[index]];
    focusAfter.current = `step:${steps[target].id}`;
    setError("");
    setRemovedStep(null);
    setMovedStep(moving ? { id: moving.id, from: index, to: target } : null);
    setEditing({ ...editing, draft: { steps } });
  }

  function undoMove() {
    if (!editing || !movedStep || editing.draft.steps[movedStep.to]?.id !== movedStep.id) {
      setMovedStep(null);
      return;
    }
    const steps = [...editing.draft.steps];
    [steps[movedStep.from], steps[movedStep.to]] = [steps[movedStep.to], steps[movedStep.from]];
    focusAfter.current = `step:${movedStep.id}`;
    setError("");
    setMovedStep(null);
    setEditing({ ...editing, draft: { steps } });
  }

  function removeStep(index: number) {
    if (!editing) return;
    const removed = editing.draft.steps[index];
    const steps = editing.draft.steps.filter((_, at) => at !== index);
    focusAfter.current = steps.length ? `step:${steps[Math.min(index, steps.length - 1)].id}` : "add";
    setError("");
    setRemovedStep(removed ? { step: removed, index } : null);
    setMovedStep(null);
    setEditing({ ...editing, draft: { steps } });
  }

  function restoreRemovedStep() {
    if (!editing || !removedStep || editing.draft.steps.length >= CAMPAIGN_PLAN_LIMITS.steps) return;
    const steps = [...editing.draft.steps];
    steps.splice(Math.min(removedStep.index, steps.length), 0, removedStep.step);
    focusAfter.current = `step:${removedStep.step.id}`;
    setError("");
    setRemovedStep(null);
    setMovedStep(null);
    setEditing({ ...editing, draft: { steps } });
  }

  function addStep() {
    if (!editing || editing.draft.steps.length >= CAMPAIGN_PLAN_LIMITS.steps) return;
    const step = { id: `plan-step-${crypto.randomUUID()}`, text: "", done: false };
    focusAfter.current = `step:${step.id}`;
    setError("");
    setMovedStep(null);
    setEditing({ ...editing, draft: { steps: [...editing.draft.steps, step] } });
  }

  function confirmPlan() {
    if (!editing) return;
    const issue = campaignPlanIssue(editing.draft);
    if (issue) {
      let target = "add";
      if (issue === "empty" || issue === "too-long") {
        const step = editing.draft.steps.find(item =>
          issue === "empty" ? !item.text.trim() : Array.from(item.text.trim()).length > CAMPAIGN_PLAN_LIMITS.step);
        if (step) target = `step:${step.id}`;
      } else if (issue === "duplicate") {
        const seen = new Set<string>();
        const duplicate = editing.draft.steps.find(item => seen.has(item.id.trim()) || (seen.add(item.id.trim()), false));
        if (duplicate) target = `step:${duplicate.id}`;
      }
      setError(issueMessage(issue));
      focusAfter.current = target;
      setEditing({ ...editing });
      return;
    }
    try {
      const saved = client.save({
        threadId,
        brandId,
        expectedRevision: editing.basePlan?.revision ?? 0,
        reference: editing.reference,
        draft: editing.draft,
      });
      setPlan(saved);
      setMinimized(false);
      setChosenNextStepId(client.currentNextStep(threadId, saved.id, saved.campaignVersion));
      setEditing(null);
      setExpanded(false);
      setConfirmRemove(false);
      setSuppressedNextKey(null);
      client.saveDismissedNextStep({ threadId, planId: saved.id, campaignVersion: saved.campaignVersion, stepId: null });
      resetRequest();
      setError("");
      setCompletionUndo(null);
      setDismissedReplyUndo(null);
      setSuggestionUndo(null);
      setRemovedPlan(null);
      setRemovedStep(null);
      setMovedStep(null);
      focusAfter.current = "heading";
    } catch (value) {
      setError(errorMessage(value));
    }
  }

  function toggleStep(stepId: string, done: boolean) {
    if (!plan) return;
    if (requestStepId) resetRequest();
    try {
      const updated = client.toggle({ threadId, expectedRevision: plan.revision, stepId, done });
      if (!done && suppressedNextKey === `${plan.id}:${stepId}`) setSuppressedNextKey(null);
      if (suppressedNextKey === `${plan.id}:${stepId}`) {
        client.saveDismissedNextStep({ threadId, planId: plan.id, campaignVersion: plan.campaignVersion, stepId: null });
      }
      if (done && chosenNextStepId === stepId) setChosenNextStepId(null);
      setPlan(updated);
      setCompletionUndo(done ? { planId: updated.id, stepId, revision: updated.revision, chosenStepId: chosenNextStepId } : null);
      setDismissedReplyUndo(null);
      const chosenStillUnfinished = chosenNextStepId && chosenNextStepId !== stepId
        && updated.steps.some(step => step.id === chosenNextStepId && !step.done) ? chosenNextStepId : null;
      const suggestedAfter = chosenStillUnfinished ?? nextCampaignPlanStep(updated)?.id ?? "";
      if (suppressedNextKey && suppressedNextKey !== `${updated.id}:${suggestedAfter}`) {
        setSuppressedNextKey(null);
        setSuggestionUndo(null);
      }
      setError("");
    } catch (value) {
      setError(errorMessage(value));
      setExpanded(true);
    }
  }

  function markReplyStepDone(stepId: string) {
    if (!plan) return;
    try {
      const updated = client.toggle({ threadId, expectedRevision: plan.revision, stepId, done: true });
      if (chosenNextStepId === stepId) setChosenNextStepId(null);
      setPlan(updated);
      setCompletionUndo({ planId: updated.id, stepId, revision: updated.revision, chosenStepId: chosenNextStepId });
      setDismissedReplyUndo(null);
      const suggestedAfter = chosenNextStepId && chosenNextStepId !== stepId ? chosenNextStepId : nextCampaignPlanStep(updated)?.id ?? "";
      if (suggestionUndo && suggestionUndo !== `${updated.id}:${suggestedAfter}`) setSuggestionUndo(null);
      setExpanded(true);
      setError("");
      focusAfter.current = "heading";
    } catch (value) {
      setError(errorMessage(value));
      setExpanded(true);
    }
  }

  function undoCompletion() {
    if (!plan || !completionUndo || completionUndo.planId !== plan.id || completionUndo.revision !== plan.revision) {
      setCompletionUndo(null);
      return;
    }
    try {
      const updated = client.toggle({ threadId, expectedRevision: plan.revision, stepId: completionUndo.stepId, done: false });
      setPlan(updated);
      const restoredChoice = completionUndo.chosenStepId
        && updated.steps.some(step => step.id === completionUndo.chosenStepId && !step.done)
        ? completionUndo.chosenStepId : null;
      setChosenNextStepId(restoredChoice);
      client.saveNextStep({ threadId, planId: updated.id, campaignVersion: updated.campaignVersion, stepId: restoredChoice });
      setCompletionUndo(null);
      if (suggestionUndo && suggestionUndo !== `${updated.id}:${nextCampaignPlanStep(updated)?.id ?? ""}`) setSuggestionUndo(null);
      setExpanded(true);
      setError("");
      focusAfter.current = "heading";
    } catch (value) {
      setCompletionUndo(null);
      setError(errorMessage(value));
      setExpanded(true);
    }
  }

  function dismissReplyPrompt() {
    if (!pendingReply) return;
    setDismissedReplyId(pendingReply.id);
    setDismissedReplyUndo(pendingReply.id);
    focusAfter.current = "heading";
  }

  function undoDismissReply() {
    if (!pendingReply || dismissedReplyUndo !== pendingReply.id) {
      setDismissedReplyUndo(null);
      return;
    }
    setDismissedReplyId(null);
    setDismissedReplyUndo(null);
    focusAfter.current = "reply";
  }

  function chooseNextStep(stepId: string) {
    if (!plan || !plan.steps.some(step => step.id === stepId && !step.done)) return;
    const explicitChoice = stepId === firstUnfinishedStep?.id ? null : stepId;
    setChosenNextStepId(explicitChoice);
    client.saveNextStep({ threadId, planId: plan.id, campaignVersion: plan.campaignVersion, stepId: explicitChoice });
    client.saveDismissedNextStep({ threadId, planId: plan.id, campaignVersion: plan.campaignVersion, stepId: null });
    setPickingNextStep(false);
    setSuppressedNextKey(null);
    setSuggestionUndo(null);
    resetRequest();
    setError("");
    focusAfter.current = "next-review";
  }

  function minimizePlan() {
    setMinimized(true);
    if (plan) client.setPlanMinimized({ threadId, planId: plan.id, campaignVersion: plan.campaignVersion, minimized: true });
    focusAfter.current = "expand-plan";
  }

  function expandPlan() {
    setMinimized(false);
    if (plan) client.setPlanMinimized({ threadId, planId: plan.id, campaignVersion: plan.campaignVersion, minimized: false });
    focusAfter.current = "minimize-plan";
  }

  function closeStepPicker() {
    setPickingNextStep(false);
    focusAfter.current = "next-step-pick";
  }

  function reviewNextRequest() {
    if (!nextStep || !matchesCampaign) return;
    setRequestText(suggestCampaignNextRequest(nextStep, locale, activeDeadline, campaignAngle, campaignHook));
    setRequestStepId(nextStep.id);
    setRequestError("");
    setError("");
    focusAfter.current = "request";
  }

  function suppressNextRequest() {
    if (!nextStepKey) return;
    resetRequest();
    setError("");
    setSuppressedNextKey(nextStepKey);
    setSuggestionUndo(nextStepKey);
    if (plan && nextStep) {
      client.saveDismissedNextStep({ threadId, planId: plan.id, campaignVersion: plan.campaignVersion, stepId: nextStep.id });
    }
    focusAfter.current = "heading";
  }

  function restoreSuggestion() {
    if (suggestionUndo !== nextStepKey || suppressedNextKey !== nextStepKey) {
      setSuggestionUndo(null);
      return;
    }
    setSuppressedNextKey(null);
    setSuggestionUndo(null);
    if (plan) client.saveDismissedNextStep({ threadId, planId: plan.id, campaignVersion: plan.campaignVersion, stepId: null });
    focusAfter.current = "next-review";
  }

  function cancelNextRequest() {
    resetRequest();
    focusAfter.current = "next-review";
  }

  function useNextRequest() {
    if (!nextStep || !nextStepKey || !matchesCampaign || requestStepId !== nextStep.id || requestDisabled) return;
    const request = requestText.trim();
    if (!request) {
      setRequestError(tx("請先填寫訊息再加入對話。", "Write a message before adding it to chat."));
      requestField.current?.focus();
      return;
    }
    const limit = CAMPAIGN_NEXT_REQUEST_LIMITS.request;
    if (Array.from(request).length > limit) {
      setRequestError(tx(`請將要求縮短至 ${limit} 個字元以內。`, `Shorten the request to ${limit} characters or fewer.`));
      requestField.current?.focus();
      return;
    }
    const added = onUseRequest?.(request, nextStep.id, () => {
      setSuppressedNextKey(current => current === nextStepKey ? null : current);
    }) ?? true;
    if (!added) {
      setRequestError(tx("你的訊息草稿太長。請縮短後再加入這則要求。", "Your message draft is too long. Shorten it before adding this request."));
      requestField.current?.focus();
      return;
    }
    resetRequest();
    setSuppressedNextKey(nextStepKey);
    setSuggestionUndo(null);
    setError("");
  }

  function removePlan() {
    if (!plan) return;
    const dismissed = campaign?.contextVersion ?? plan.campaignVersion;
    try {
      client.remove({ threadId, expectedRevision: plan.revision });
      client.dismiss(threadId, dismissed);
      if (campaign) setDismissedVersion(dismissed);
      setRemovedPlan({ plan, dismissedVersion: dismissed });
      setOfferUndo(null);
      setPlan(null);
      setChosenNextStepId(null);
      setExpanded(false);
      setConfirmRemove(false);
      setSuppressedNextKey(null);
      resetRequest();
      setError("");
      setCompletionUndo(null);
      setDismissedReplyUndo(null);
      setSuggestionUndo(null);
      onDismiss?.();
    } catch (value) {
      setError(errorMessage(value));
    }
  }

  function undoRemoval() {
    if (!removedPlan || client.current(threadId)) {
      setRemovedPlan(null);
      return;
    }
    try {
      const restored = client.save({
        threadId,
        brandId: removedPlan.plan.brandId,
        expectedRevision: 0,
        reference: {
          campaignId: removedPlan.plan.campaignId,
          campaignVersion: removedPlan.plan.campaignVersion,
          campaignTitle: removedPlan.plan.campaignTitle,
        },
        draft: { steps: removedPlan.plan.steps.map(step => ({ id: step.id, text: step.text, done: step.done })) },
      });
      client.restoreDismissal(threadId, removedPlan.dismissedVersion);
      setDismissedVersion(current => current === removedPlan.dismissedVersion ? null : current);
      setPlan(restored);
      setRemovedPlan(null);
      setExpanded(true);
      setError("");
      focusAfter.current = "heading";
    } catch (value) {
      setRemovedPlan(null);
      setError(errorMessage(value));
    }
  }

  if (editing) {
    const count = editing.draft.steps.length;
    const canUndoMove = Boolean(movedStep && editing.draft.steps[movedStep.to]?.id === movedStep.id);
    return <section className="cs-campaign-plan is-editing" aria-label={tx("編輯活動計劃", "Edit campaign plan")}>
      <header className="cs-campaign-plan-head">
        <div className="cs-campaign-plan-title">
          <span className="cs-campaign-plan-icon"><ListChecks aria-hidden="true"/></span>
          <div className="cs-campaign-plan-copy">
            <h3 ref={heading} tabIndex={-1}>{tx("你的活動計劃", "Your campaign plan")}</h3>
            <p className="cs-campaign-plan-meta">{campaignTitle(editing.reference.campaignTitle)} · {tx(`${count} 步`, `${count} ${count === 1 ? "step" : "steps"}`)}</p>
          </div>
        </div>
      </header>
      <div className="cs-campaign-plan-editor-scroll">
        <ol className="cs-campaign-plan-edit-list">
          {editing.draft.steps.map((step, index) => <li className="cs-campaign-plan-edit-row" key={step.id}>
            <input ref={element => { if (element) fields.current.set(step.id, element); else fields.current.delete(step.id); }}
              aria-label={tx(`步驟 ${index + 1}`, `Step ${index + 1}`)} value={step.text} maxLength={CAMPAIGN_PLAN_LIMITS.step}
              placeholder={tx("這一步要做甚麼？", "What should this step do?")}
              onChange={event => updateStep(index, event.target.value)}/>
            <div className="cs-campaign-plan-row-actions">
              <button type="button" aria-label={tx(`上移步驟 ${index + 1}`, `Move step ${index + 1} up`)}
                disabled={index === 0} onClick={() => moveStep(index, -1)}><ArrowUp aria-hidden="true"/></button>
              <button type="button" aria-label={tx(`下移步驟 ${index + 1}`, `Move step ${index + 1} down`)}
                disabled={index === editing.draft.steps.length - 1} onClick={() => moveStep(index, 1)}><ArrowDown aria-hidden="true"/></button>
              <button type="button" aria-label={tx(`移除步驟 ${index + 1}`, `Remove step ${index + 1}`)}
                onClick={() => removeStep(index)}><Trash2 aria-hidden="true"/></button>
            </div>
          </li>)}
        </ol>
      </div>
      {count < CAMPAIGN_PLAN_LIMITS.steps && <button ref={addButton} type="button" className="cs-campaign-plan-add" onClick={addStep}>
        <Plus aria-hidden="true"/>{tx("加入步驟", "Add step")}
      </button>}
      {removedStep && count < CAMPAIGN_PLAN_LIMITS.steps && <button type="button" className="cs-campaign-plan-secondary" onClick={restoreRemovedStep}>
        <Undo2 aria-hidden="true"/>{tx("復原移除", "Undo removal")}
      </button>}
      {canUndoMove && <button type="button" className="cs-campaign-plan-secondary" onClick={undoMove}>
        <Undo2 aria-hidden="true"/>{tx("復原移動", "Undo move")}
      </button>}
      {error && <p className="cs-campaign-plan-error" role="alert">{error}</p>}
      <footer className="cs-campaign-plan-footer">
        <button type="button" className="cs-campaign-plan-secondary" onClick={closeEditor}>{tx("取消", "Cancel")}</button>
        <div className="cs-campaign-plan-footer-actions">
          <button type="button" className="cs-campaign-plan-primary" onClick={confirmPlan}><Check aria-hidden="true"/>{tx("確認計劃", "Confirm plan")}</button>
        </div>
      </footer>
    </section>;
  }

  if (plan) {
    return <>
      {replyStep && pendingReply && <section className="cs-campaign-plan is-suggestion is-reply" aria-label={tx("計劃步驟回覆", "Plan step reply")}>
        <div className="cs-campaign-plan-copy">
          <span className="cs-campaign-reply-label">{tx("回覆已準備好", "Reply ready")}</span>
          <strong>{tx(`完成「${replyStep.text}」？`, `Finished “${replyStep.text}”?`)}</strong>
        </div>
        <div className="cs-campaign-plan-actions">
          <button type="button" className="cs-campaign-plan-secondary"
            onClick={dismissReplyPrompt}>{tx("先不用", "Not now")}</button>
          <button ref={replyDoneButton} type="button" className="cs-campaign-plan-primary" onClick={() => markReplyStepDone(replyStep.id)}>
            <Check aria-hidden="true"/>{tx("標記為完成", "Mark step done")}
          </button>
        </div>
      </section>}
      <section className={`cs-campaign-plan is-active${outdated ? " is-outdated" : ""}`} aria-label={tx("活動計劃", "Campaign plan")}>
      <header className="cs-campaign-plan-head">
        <div className="cs-campaign-plan-title">
          <span className="cs-campaign-plan-icon"><ListChecks aria-hidden="true"/></span>
          <div className="cs-campaign-plan-copy">
            <h3 ref={heading} tabIndex={-1}>{tx("活動計劃", "Campaign plan")}</h3>
            <p className="cs-campaign-plan-meta" aria-live="polite">{campaignTitle(plan.campaignTitle)} · {tx(`${doneCount} / ${plan.steps.length} 已完成`, `${doneCount} of ${plan.steps.length} done`)}</p>
          </div>
        </div>
        <div className="cs-campaign-plan-controls">
          {campaignUndo && matchesCampaign && <button ref={undoButtonRef} type="button" className="cs-campaign-undo"
            disabled={campaignUndo.disabled} aria-label={campaignUndo.label} title={campaignUndo.label}
            aria-haspopup="dialog" onClick={campaignUndo.onRecover}>
            <Undo2 aria-hidden="true"/><span>{campaignUndo.label}</span>
          </button>}
          {!minimized && <>
            {canUndoCompletion && <button type="button" className="cs-campaign-plan-secondary" onClick={undoCompletion}>
              <Undo2 aria-hidden="true"/>{tx("復原完成", "Undo completion")}
            </button>}
            {canUndoDismiss && <button type="button" className="cs-campaign-plan-secondary" onClick={undoDismissReply}>
              <Undo2 aria-hidden="true"/>{tx("復原略過", "Undo dismiss")}
            </button>}
            <button type="button" className="cs-campaign-plan-toggle" aria-expanded={expanded} aria-controls={expanded ? listId : undefined}
              onClick={() => setExpanded(value => !value)}>{expanded ? tx("收起步驟", "Hide plan") : tx("查看步驟", "View plan")}</button>
            <button ref={minimizePlanButton} type="button" className="cs-campaign-plan-minimize"
              aria-expanded="true" aria-controls={planContentId}
              aria-label={tx("收起活動計劃", "Minimize campaign plan")} title={tx("收起活動計劃", "Minimize campaign plan")} onClick={minimizePlan}>
              <ChevronUp aria-hidden="true"/><span>{tx("收起", "Minimize")}</span>
            </button>
          </>}
          {minimized && <button ref={expandPlanButton} type="button" className="cs-campaign-plan-minimize"
            aria-label={tx("展開活動計劃", "Expand campaign plan")} title={tx("展開活動計劃", "Expand campaign plan")}
            aria-expanded="false" aria-controls={planContentId} onClick={expandPlan}>
            <ChevronDown aria-hidden="true"/><span>{tx("展開", "Expand")}</span>
          </button>}
        </div>
      </header>
      <div id={planContentId} className="cs-campaign-plan-content" hidden={minimized}>
      {outdated && campaign && <div className="cs-campaign-plan-outdated">
        <span>{tx("活動背景已更新，這個計劃仍使用先前的資料。", "Campaign context changed. This plan still uses the earlier details.")}</span>
        <button type="button" className="cs-campaign-plan-review" onClick={() => reviewProposal(campaign, plan)}>{tx("檢視新計劃", "Review updated plan")}</button>
      </div>}
      {expanded && <div id={listId} className="cs-campaign-plan-body">
        <ol className="cs-campaign-plan-steps">
          {plan.steps.map(step => <li key={step.id}>
            <label>
              <input type="checkbox" checked={step.done} onChange={event => toggleStep(step.id, event.target.checked)}/><span>{step.text}</span>
            </label>
          </li>)}
        </ol>
        {!confirmRemove && plan.steps.length > 0 && doneCount === plan.steps.length
          && <p className="cs-campaign-plan-done" role="status">{tx("所有步驟已完成。", "All steps are done.")}</p>}
      </div>}
      {collapseDirection && <div className="cs-campaign-plan-direction is-summary">
        <button ref={directionSummary} type="button" className="cs-campaign-direction-summary" aria-expanded={directionExpanded}
          aria-controls={directionId} aria-label={tx("編輯創作方向", "Edit creative direction")}
          title={`${tx("活動角度", "Campaign angle")} · ${campaignAngle}\n${tx("開場句", "Opening hook")} · ${campaignHook}`}
          onClick={() => setDirectionExpanded(value => !value)}>
          <Lightbulb aria-hidden="true"/><span className="cs-campaign-direction-summary-copy">{campaignHook}</span>
          <ChevronDown className="cs-campaign-direction-chevron" aria-hidden="true"/>
        </button>
      </div>}
      {(angleAvailable || hookAvailable) && <div id={directionId} className="cs-campaign-plan-direction" hidden={collapseDirection && !directionExpanded}>
        {angleAvailable && campaign && onCampaignAngleChange && <CampaignAngleCard key={campaign.contextVersion}
          campaign={campaign} angle={campaignAngle ?? null} onChange={onCampaignAngleChange}/>}
        {hookAvailable && campaign && campaignAngle && onCampaignHookChange && <CampaignHookCard
          key={`${campaign.contextVersion}:${campaignAngle}`} campaign={campaign} angle={campaignAngle}
          hook={campaignHook ?? null} onChange={onCampaignHookChange}/>}
      </div>}
      {canRestoreSuggestion && <button type="button" className="cs-campaign-plan-secondary" onClick={restoreSuggestion}>
        <Undo2 aria-hidden="true"/>{tx("復原建議", "Restore suggestion")}
      </button>}
      {nextSuggestionVisible && nextStep && (requestStepId === nextStep.id
        ? <div className="cs-campaign-plan-request">
            <label htmlFor={requestId}>{tx("下一步訊息", "Message for this step")}</label>
            <textarea ref={requestField} id={requestId} rows={4} value={requestText}
              placeholder={tx("可以改成你慣用的說法。", "Edit this request in your own words.")}
              onChange={event => { setRequestText(event.target.value); setRequestError(""); }}/>
            {requestError && <p className="cs-campaign-plan-error" role="alert">{requestError}</p>}
            <div className="cs-campaign-plan-footer">
              <button type="button" className="cs-campaign-plan-secondary" onClick={cancelNextRequest}>{tx("取消", "Cancel")}</button>
              <div className="cs-campaign-plan-footer-actions">
                <button type="button" className="cs-campaign-plan-primary" disabled={requestDisabled} onClick={useNextRequest}>
                  <Check aria-hidden="true"/>{tx("加入對話", "Add to chat")}
                </button>
              </div>
            </div>
          </div>
        : !replyStep && <div className="cs-campaign-plan-next" role="group" aria-label={tx("下一步建議", "Next-step suggestion")}>
          <div className="cs-campaign-plan-next-copy">
            <span>{usingChosenStep ? tx("已選步驟", "Your pick") : tx("下一步", "Next up")}</span>
            {unfinishedSteps.length > 1
              ? <button ref={nextStepButton} type="button" className="cs-campaign-plan-next-pick" aria-haspopup="dialog"
                  aria-label={tx(`選擇其他步驟，目前是${nextStep.text}`, `Choose another step, currently ${nextStep.text}`)}
                  onClick={() => setPickingNextStep(true)}>
                  <strong>{nextStep.text}</strong><ChevronDown aria-hidden="true"/>
                </button>
              : <strong>{nextStep.text}</strong>}
            {activeDeadline && <small>{tx(`截止日期 ${activeDeadline}`, `Deadline ${activeDeadline}`)}</small>}
          </div>
          <div className="cs-campaign-plan-next-actions">
            <button type="button" className="cs-campaign-plan-secondary" onClick={suppressNextRequest}>{tx("先不用", "Not now")}</button>
            <button ref={nextReviewButton} type="button" className="cs-campaign-plan-primary" onClick={reviewNextRequest}>{tx("檢視要求", "Review request")}</button>
          </div>
        </div>)}
      {error && <p className="cs-campaign-plan-error" role="alert">{error}</p>}
      {expanded && (confirmRemove
          ? <div className="cs-campaign-plan-confirm">
              <p role="alert">{tx("移除這個活動計劃？已勾選的進度也會清除。", "Remove this campaign plan? Checked progress will also be cleared.")}</p>
              <div className="cs-campaign-plan-footer-actions">
                <button ref={keepButton} type="button" className="cs-campaign-plan-secondary"
                  onClick={() => { setConfirmRemove(false); focusAfter.current = "remove"; }}>{tx("保留", "Keep")}</button>
                <button type="button" className="cs-campaign-plan-remove" onClick={removePlan}><Trash2 aria-hidden="true"/>{tx("移除活動計劃", "Remove campaign plan")}</button>
              </div>
            </div>
          : !requestStepId && <footer className="cs-campaign-plan-footer">
              <button ref={removeButton} type="button" className="cs-campaign-plan-remove"
                onClick={() => { setError(""); focusAfter.current = "keep"; setConfirmRemove(true); }}><Trash2 aria-hidden="true"/>{tx("移除計劃", "Remove plan")}</button>
              <div className="cs-campaign-plan-footer-actions">
                <button type="button" className="cs-campaign-plan-secondary" onClick={editPlan}>{tx("編輯計劃", "Edit plan")}</button>
              </div>
            </footer>)}
      </div>
      </section>
      {pickingNextStep && nextStep && <CampaignStepPicker steps={unfinishedSteps} selectedId={nextStep.id}
        onSelect={chooseNextStep} onClose={closeStepPicker}/>}
    </>;
  }

  if (removedPlan && !plan && !editing) {
    return <section className="cs-campaign-plan is-active" aria-label={tx("活動計劃", "Campaign plan")}>
      <div className="cs-campaign-plan-copy">
        <strong>{tx("計劃已移除", "Plan removed")}</strong>
        <small>{removedPlan.plan.campaignTitle}</small>
      </div>
      <div className="cs-campaign-plan-actions">
        <button type="button" className="cs-campaign-plan-secondary" onClick={undoRemoval}>
          <Undo2 aria-hidden="true"/>{tx("復原移除", "Undo removal")}
        </button>
      </div>
    </section>;
  }
  if (!campaign) return null;
  const canRestoreOffer = Boolean(!plan && !editing && !deferProposal && offerUndo === campaign.contextVersion);
  if (!visibleProposal && canRestoreOffer) {
    return <section className="cs-campaign-plan is-suggestion" aria-label={tx("活動計劃建議", "Campaign plan suggestion")}>
      <div className="cs-campaign-plan-copy">
        <strong>{tx("計劃建議已隱藏", "Plan suggestion hidden")}</strong>
        <small>{campaign.title}</small>
      </div>
      <div className="cs-campaign-plan-actions">
        <button type="button" className="cs-campaign-plan-secondary" onClick={restoreOffer}>
          <Undo2 aria-hidden="true"/>{tx("復原建議", "Restore suggestion")}
        </button>
      </div>
    </section>;
  }
  if (!visibleProposal || !campaign) return null;
  const suggestionCount = proposeCampaignPlan(campaign, locale, () => "suggested-step").steps.length;
  return <section className="cs-campaign-plan is-suggestion" aria-label={tx("活動計劃建議", "Campaign plan suggestion")}>
    <div className="cs-campaign-plan-copy">
      <strong>{tx("為這次活動編排步驟？", "Plan the next steps for this campaign?")}</strong>
      <small>{campaign.title} · {tx(`${suggestionCount} 個建議步驟`, `${suggestionCount} suggested steps`)}</small>
    </div>
    <div className="cs-campaign-plan-actions">
      <button type="button" className="cs-campaign-plan-secondary" onClick={dismissProposal}>{tx("先不用", "Not now")}</button>
      <button ref={reviewButton} type="button" className="cs-campaign-plan-primary" onClick={() => reviewProposal(campaign, null)}>{tx("檢視計劃", "Review plan")}</button>
    </div>
  </section>;
}
