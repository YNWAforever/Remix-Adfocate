import {
  buildPlanContinuation,
  planInstruction,
  selectedPlanSteps,
  type PlanProposalInput,
  type PlanRunInput,
  type PlanRunOutput,
  type PlanStepResult,
  type StudioPlanReceipt,
  type SkillPlanClient,
  type SkillPlanStep,
  type StudioPlan,
} from "@/lib/studio/skillPlan";
import type { CampaignContext } from "@/lib/planning/campaignContext";
import { requestedComparison } from "./growthCoach";

type CompletePlanTurn = (input: {
  conversationId: string;
  message: string;
  answer: string;
  requestId: string;
  receipt: StudioPlanReceipt;
}) => boolean;

const DEMO_WAIT_MS = 250;
const DIRECT_HANDOFF = /(?:^|\n)(?:Help me (?:carry out this growth experiment|address one reviewer-requested change|draft a short, honest sponsor outreach message) in Creator Studio\.|請幫我(?:執行呢個成長實驗|處理一項品牌審核指出嘅修改|寫一段簡短、真實嘅品牌合作邀請訊息))/;

function runFingerprint(input: PlanRunInput) {
  return JSON.stringify({
    plan: input.plan.token,
    steps: input.plan.steps,
    planExecutionRequestId: input.plan.executionRequestId,
    executionRequestId: input.requestId,
    conversationId: input.conversationId,
    message: input.message,
    locale: input.plan.locale,
    selectedStepIds: selectedPlanSteps(input.plan, input.selectedStepIds).map(step => step.id),
    instruction: planInstruction(input.instruction),
  });
}

function proposal(input: PlanProposalInput): StudioPlan | null {
  if (DIRECT_HANDOFF.test(input.message) || requestedComparison(input.message)) return null;
  const en = input.locale === "en";
  const message = input.message;
  const steps: SkillPlanStep[] = [];
  if (input.continuation) {
    const retryable: Record<string, { id: string; title: string; detail: string }> = {
      get_my_missions: {
        id: "lookup-missions",
        title: en ? "Check your open missions" : "查看你的公開任務",
        detail: en ? "Reads your mission information" : "讀取你的任務資料",
      },
      get_my_saved_briefs: {
        id: "lookup-briefs",
        title: en ? "Review your saved briefs" : "查看已存簡報",
        detail: en ? "Reads private Studio output" : "讀取私人工作室成果",
      },
      "mcp__social_trends__content_angles": {
        id: "lookup-trends",
        title: en ? "Review current content trends" : "查看目前內容趨勢",
        detail: en ? "Connected skill · Social Trends" : "已連接技能 · 社交趨勢",
      },
    };
    for (const remaining of input.continuation.remaining) {
      const known = remaining.kind === "lookup" && remaining.skillId ? retryable[remaining.skillId] : undefined;
      if (!known || steps.some(step => step.id === known.id)) continue;
      steps.push({
        id: known.id, kind: "lookup", skillId: remaining.skillId, title: known.title, detail: known.detail, selected: true,
      });
    }
    if (!steps.length) return null;
    if (input.continuation.completedCreative) steps.push({
      id: "creative-draft", kind: "creative",
      title: en ? "Refresh the creative direction" : "更新創作方向",
      detail: en ? "Creative work in this reply" : "在這次回覆中提供創作內容",
      selected: true,
    });
    return {
      schemaVersion: 1,
      token: "review-plan-" + crypto.randomUUID(),
      executionRequestId: "review-run-" + crypto.randomUUID(),
      intent: en
        ? "Recheck the remaining lookups and refresh the creative direction."
        : "重新查看餘下的資料，再更新創作方向。",
      steps,
      contextVersion: input.contextVersion,
      locale: input.locale,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    };
  }
  if (/mission|requirement|任務|要求/i.test(message)) steps.push({
    id: "lookup-missions",
    kind: "lookup",
    skillId: "get_my_missions",
    title: en ? "Check your open missions" : "查看你的公開任務",
    detail: en ? "Reads your mission information" : "讀取你的任務資料",
    selected: true,
  });
  if (/brief|saved|簡報|已存/i.test(message)) steps.push({
    id: "lookup-briefs",
    kind: "lookup",
    skillId: "get_my_saved_briefs",
    title: en ? "Review your saved briefs" : "查看已存簡報",
    detail: en ? "Reads private Studio output" : "讀取私人工作室成果",
    selected: true,
  });
  if (/trend|content angle|熱門|趨勢|內容方向/i.test(message)) steps.push({
    id: "lookup-trends",
    kind: "lookup",
    skillId: "mcp__social_trends__content_angles",
    title: en ? "Review current content trends" : "查看目前內容趨勢",
    detail: en ? "Connected skill · Social Trends" : "已連接技能 · 社交趨勢",
    selected: true,
  });
  const script = /script|reel|short video|腳本|短片/i.test(message);
  const caption = /caption|post copy|文案|貼文/i.test(message);
  const creative = script || caption || /draft|write|suggest|create|草擬|撰寫|建議|提出/i.test(message);
  if (creative) steps.push({
    id: "creative-draft",
    kind: "creative",
    title: en
      ? script ? "Draft a short video direction" : caption ? "Draft caption directions" : "Draft creative directions"
      : script ? "草擬短片創作方向" : caption ? "草擬文案方向" : "草擬創作方向",
    detail: en ? "Creative work in this reply" : "在這次回覆中提供創作內容",
    selected: true,
  });
  if (steps.length < 2) return null;
  return {
    schemaVersion: 1,
    token: "review-plan-" + crypto.randomUUID(),
    executionRequestId: "review-run-" + crypto.randomUUID(),
    intent: en
      ? creative
        ? `Check the requested context, then draft ${script ? "a short video direction" : caption ? "caption directions" : "creative directions"}.`
        : "Review the selected account information."
      : creative
        ? `查看你指定的資料，然後草擬${script ? "短片方向" : caption ? "文案方向" : "創作方向"}。`
        : "查看你指定的帳戶資料。",
    steps,
    contextVersion: input.contextVersion,
    locale: input.locale,
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  };
}

function scriptedAnswer(
  plan: StudioPlan,
  input: PlanRunInput,
  results: PlanStepResult[],
  campaign: CampaignContext | null,
) {
  const en = plan.locale === "en";
  const completed = new Set(results.filter(result => result.status === "completed").map(result => result.stepId));
  const unavailable = new Set(results.filter(result => result.status === "unavailable").map(result => result.stepId));
  const parts: string[] = [];
  if (completed.has("lookup-missions")) parts.push(en
    ? "Mission check complete: two example missions are ready for review."
    : "任務檢查完成：有兩個示例任務可供查看。");
  if (completed.has("lookup-briefs")) parts.push(en
    ? "Saved brief review complete: two example private briefs were checked."
    : "已存簡報檢查完成：已查看兩份示例私人簡報。");
  if (unavailable.has("lookup-trends")) parts.push(en
    ? "Current content trends are unavailable in this sample, so the draft uses no trend claims."
    : "示例中的內容趨勢暫時不可用，因此這次草稿不會引用任何趨勢聲稱。");
  if (completed.has("lookup-trends")) parts.push(en
    ? "The connected trend check succeeded on this follow-up, so the refreshed draft can use those example themes."
    : "這次跟進已成功查看連接的內容趨勢，因此更新後的草稿可以使用這些示例主題。");
  if (completed.has("creative-draft")) {
    const instruction = planInstruction(input.instruction);
    if (campaign) parts.push(en
      ? `Using campaign context: ${campaign.title}.`
      : `使用中的活動背景：${campaign.title}。`);
    if (instruction) parts.push(en ? `Applied your instruction: ${instruction}` : `已套用你的指示：${instruction}`);
    parts.push(en
      ? "Suggested directions:\n1. Follow the first pour and invite viewers to notice one detail.\n2. Share a quiet opening-day moment from the founder.\n3. Show the calmest seat and ask where they would choose to sit."
      : "建議方向：\n1. 由第一杯手沖開始，邀請觀眾留意一個細節。\n2. 分享主理人開店當日一個平靜的小片段。\n3. 拍下最舒服的座位，問觀眾會選哪裏坐。");
  }
  if (!parts.length) parts.push(en
    ? "No selected step produced a usable result. No new draft was created."
    : "所選步驟未有可用結果，因此沒有建立新草稿。");
  return parts.join("\n\n");
}

export function createReviewPlanClient(
  completeTurn?: CompletePlanTurn,
  campaignForConversation?: (conversationId: string) => CampaignContext | null,
): SkillPlanClient {
  const completed = new Map<string, { fingerprint: string; output: PlanRunOutput }>();
  const continuationPlans = new Set<string>();
  const recoveries = new Map<string, {
    message: string;
    conversationId: string;
    plan: StudioPlan;
    results: PlanStepResult[];
    instruction: string;
  }>();
  return {
    async propose(input) {
      const plan = proposal(input);
      if (plan && input.continuation) continuationPlans.add(plan.token);
      return plan;
    },
    async recover(input) {
      const stored = recoveries.get(input.recoveryRef);
      if (!stored) throw new Error("plan_recovery_unavailable");
      const continuation = buildPlanContinuation(stored.plan, stored.results);
      if (!continuation || !continuation.remaining.some(step => step.kind === "lookup")) {
        return { plan: null, message: stored.message, instruction: stored.instruction };
      }
      const plan = proposal({
        message: stored.message,
        locale: stored.plan.locale,
        threadId: "review-thread",
        conversationId: stored.conversationId,
        contextVersion: stored.plan.contextVersion,
        continuation,
      });
      if (plan) continuationPlans.add(plan.token);
      return { plan, message: stored.message, instruction: stored.instruction };
    },
    async run(input) {
      const fingerprint = runFingerprint(input);
      const cached = completed.get(input.requestId);
      if (cached) {
        if (cached.fingerprint !== fingerprint) throw new Error("plan_request_mismatch");
        return structuredClone(cached.output);
      }
      if (!input.plan.token.startsWith("review-plan-") || Date.parse(input.plan.expiresAt) <= Date.now()) {
        throw new Error("plan_unavailable");
      }
      if (input.requestId !== input.plan.executionRequestId) throw new Error("plan_request_mismatch");
      const selected = selectedPlanSteps(input.plan, input.selectedStepIds);
      if (!selected.length) throw new Error("plan_selection_empty");
      await new Promise(resolve => setTimeout(resolve, DEMO_WAIT_MS));
      const selectedIds = new Set(selected.map(step => step.id));
      const results: PlanStepResult[] = input.plan.steps.map(step => {
        if (!selectedIds.has(step.id)) return { stepId: step.id, status: "skipped" };
        if (step.id === "lookup-trends" && !continuationPlans.has(input.plan.token)) return {
          stepId: step.id,
          status: "unavailable",
          note: input.plan.locale === "en"
            ? "Connected skill unavailable in this sample"
            : "示例中的已連接技能暫時不可用",
        };
        return { stepId: step.id, status: "completed" };
      });
      const answer = scriptedAnswer(input.plan, input, results, campaignForConversation?.(input.conversationId) ?? null);
      const continuation = buildPlanContinuation(input.plan, results);
      const recoveryRef = continuation?.remaining.some(step => step.kind === "lookup")
        ? crypto.randomUUID() : undefined;
      if (recoveryRef) recoveries.set(recoveryRef, {
        message: input.message,
        conversationId: input.conversationId,
        plan: input.plan,
        results,
        instruction: planInstruction(input.instruction),
      });
      const receipt: StudioPlanReceipt = {
        intent: input.plan.intent,
        locale: input.plan.locale,
        ...(recoveryRef ? { recoveryRef } : {}),
        steps: input.plan.steps.map(step => {
          const result = results.find(candidate => candidate.stepId === step.id);
          return {
            id: step.id, title: step.title, detail: step.detail, kind: step.kind,
            status: result?.status ?? "blocked",
            ...(result?.note ? { note: result.note } : {}),
          };
        }),
      };
      if (completeTurn && !completeTurn({
        conversationId: input.conversationId,
        message: input.message,
        answer,
        requestId: input.requestId,
        receipt,
      })) {
        if (recoveryRef) recoveries.delete(recoveryRef);
        throw new Error("review_plan_unavailable");
      }
      const output = {
        answer,
        results,
        requestId: input.requestId,
        conversationId: input.conversationId,
      };
      completed.set(input.requestId, { fingerprint, output });
      return structuredClone(output);
    },
  };
}
