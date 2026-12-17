import { createHash } from "node:crypto";
import type { ChatMessage } from "../llm.js";
import {
  BUYER_OS_PLAN_SCOPE,
  createPlanningCapabilityRegistry,
  createPlanningContextManifest,
  type PlanningCapabilityRegistry,
  type PlanningContextManifest,
} from "../../../src/lib/planning/contracts.js";
import {
  createCampaignContext,
  type CampaignContext,
  type CampaignContextDraft,
} from "../../../src/lib/planning/campaignContext.js";
import type { SkillPlanLocale } from "../../../src/lib/studio/skillPlan.js";
import type { AssistantProvider } from "../assistant/chat.js";
import { runShadowSkillPlanner, type ShadowPlanRun } from "../assistant/skillPlanShadow.js";

export const BUYER_OS_DRY_RUN_CAPABILITY_IDS = Object.freeze({
  findCreators: "buyer_find_creators",
  compareAudiences: "buyer_compare_audiences",
  listSavedShortlists: "buyer_list_saved_shortlists",
  reviewBrandBrief: "buyer_review_brand_brief",
});

/** Sample campaign context for the Buyer OS dry-run consumer. It never leaves the deterministic or explicitly injected run. */
export function buildBuyerOsDryRunCampaign(overrides: Partial<CampaignContextDraft> = {}): CampaignContext {
  return createCampaignContext({
    scope: BUYER_OS_PLAN_SCOPE,
    id: "buyer-dry-run-harbour-coffee",
    revision: 1,
    updatedAt: "2026-12-17T00:00:00.000Z",
    title: overrides.title ?? "Harbour coffee creator study",
    objective: overrides.objective ?? "Find Hong Kong coffee creators, compare audience fit, and draft an invitation for review.",
    audience: overrides.audience ?? "Hong Kong coffee creators making pour-over or café content",
    channels: overrides.channels ?? ["Instagram"],
    deliverables: overrides.deliverables ?? ["Creator shortlist", "Audience comparison", "Invitation draft"],
    keyFacts: overrides.keyFacts ?? ["Dry-run sample data only", "No invitations are sent"],
    deadline: overrides.deadline === undefined ? null : overrides.deadline,
  });
}

/** The dry-run catalog reads simulated data only. Invitation sending is intentionally absent. */
export function buildBuyerOsDryRunCapabilityRegistry(): PlanningCapabilityRegistry {
  return createPlanningCapabilityRegistry({
    scope: BUYER_OS_PLAN_SCOPE,
    capabilities: [
      {
        id: BUYER_OS_DRY_RUN_CAPABILITY_IDS.findCreators,
        source: "dry-run",
        effect: "read",
        description: "Search simulated creator profiles in an authorized market and category.",
        inputSchema: {
          type: "object",
          properties: {
            market: { type: "string" },
            category: { type: "string" },
            limit: { type: "integer", minimum: 1, maximum: 50 },
          },
          additionalProperties: false,
        },
      },
      {
        id: BUYER_OS_DRY_RUN_CAPABILITY_IDS.compareAudiences,
        source: "dry-run",
        effect: "read",
        description: "Compare simulated aggregate audience fit for selected creator profiles.",
        inputSchema: {
          type: "object",
          properties: { creatorIds: { type: "array", items: { type: "string" } } },
          required: ["creatorIds"],
          additionalProperties: false,
        },
      },
      {
        id: BUYER_OS_DRY_RUN_CAPABILITY_IDS.listSavedShortlists,
        source: "dry-run",
        effect: "read",
        description: "Read simulated saved creator shortlists for the current workspace.",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
      },
      {
        id: BUYER_OS_DRY_RUN_CAPABILITY_IDS.reviewBrandBrief,
        source: "dry-run",
        effect: "read",
        description: "Read the simulated approved brand brief and campaign constraints.",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
      },
    ],
  });
}

type BuyerDecision =
  | { needs_plan: false }
  | {
    needs_plan: true;
    intent: string;
    steps: Array<{
      kind: "lookup" | "creative";
      skillId?: string;
      title: string;
      detail: string;
    }>;
  };

export function evaluateBuyerOsDryRunDecision(input: {
  message: string;
  locale: SkillPlanLocale;
  availableSkillIds: ReadonlySet<string>;
}): BuyerDecision {
  const en = input.locale === "en";
  const message = input.message;
  const has = (id: string) => input.availableSkillIds.has(id);
  const candidates: Array<{ index: number; step: NonNullable<Extract<BuyerDecision, { needs_plan: true }>["steps"]>[number] }> = [];
  const addLookup = (id: string, pattern: RegExp, title: string, detail: string) => {
    const match = pattern.exec(message);
    if (!match || !has(id)) return;
    candidates.push({
      index: match.index,
      step: { kind: "lookup", skillId: id, title, detail },
    });
  };
  addLookup(
    BUYER_OS_DRY_RUN_CAPABILITY_IDS.findCreators,
    /\b(?:find|search|source|discover|look\s+up)\b[^.!?]{0,80}\bcreators?\b|(?:尋找|搵|搜尋)[^。！？]{0,40}創作者/i,
    en ? "Find matching creators" : "尋找合適創作者",
    en ? "Simulated creator directory lookup" : "搜尋模擬創作者目錄",
  );
  addLookup(
    BUYER_OS_DRY_RUN_CAPABILITY_IDS.compareAudiences,
    /\bcompare\b[^.!?]{0,80}\baudiences?\b|\baudience\s+comparison\b|比較[^。！？]{0,40}(?:受眾|觀眾)/i,
    en ? "Compare audience fit" : "比較受眾契合度",
    en ? "Simulated audience comparison" : "比較模擬受眾資料",
  );
  addLookup(
    BUYER_OS_DRY_RUN_CAPABILITY_IDS.listSavedShortlists,
    /\b(?:list|open|review)\b[^.!?]{0,60}\bsaved\s+shortlists?\b|\bsaved\s+shortlists?\b|已存名單|儲存名單/i,
    en ? "Review saved shortlists" : "查看已存名單",
    en ? "Simulated shortlist lookup" : "查看模擬名單資料",
  );
  addLookup(
    BUYER_OS_DRY_RUN_CAPABILITY_IDS.reviewBrandBrief,
    /\b(?:review|check|read|use)\b[^.!?]{0,60}\b(?:brand|campaign)\s+brief\b|\b(?:brand|campaign)\s+brief\b|品牌簡報|活動簡報/i,
    en ? "Review the brand brief" : "查看品牌簡報",
    en ? "Simulated approved brief lookup" : "查看模擬核准簡報",
  );
  candidates.sort((first, second) => first.index - second.index);
  const invitation = /\b(?:draft|write|prepare|create|compose|suggest)\b[^.!?]{0,80}\binvitations?\b|\binvitation\b[^.!?]{0,40}\b(?:draft|copy|message|wording)\b|(?:草擬|撰寫|準備)[^。！？]{0,40}邀請|邀請[^。！？]{0,30}(?:訊息|內容|文案)/i.test(message);
  const creative = invitation || /\b(?:draft|write|compose|create|suggest)\b[^.!?]{0,60}\b(?:message|copy|email|note|outreach)\b|草擬|撰寫|建議|創作/i.test(message);
  const creativeStep = creative ? {
    kind: "creative" as const,
    title: en ? (invitation ? "Draft the invitation" : "Draft the requested copy") : (invitation ? "草擬邀請內容" : "草擬所需文案"),
    detail: en ? "Creative work in this reply" : "在這次回覆中提供創作內容",
  } : null;
  const maxLookups = creativeStep ? 3 : 4;
  const steps = [...candidates.slice(0, maxLookups).map(candidate => candidate.step), ...(creativeStep ? [creativeStep] : [])];
  if (!steps.length || (steps.length === 1 && steps[0].kind === "creative")) return { needs_plan: false };
  const hasLookup = steps.some(step => step.kind === "lookup");
  const intent = en
    ? creativeStep
      ? hasLookup ? "Review the requested creator context, then draft the copy." : "Draft the requested copy."
      : "Review the requested buyer workspace information."
    : creativeStep
      ? hasLookup ? "查看指定的創作者資料，然後草擬文案。" : "草擬所需文案。"
      : "查看指定的買家工作區資料。";
  return { needs_plan: true, intent, steps };
}

function promptInput(messages: readonly ChatMessage[]): {
  message: string;
  locale: SkillPlanLocale;
  availableSkillIds: Set<string>;
} {
  const system = messages.find(message => message.role === "system")?.content ?? "";
  const user = [...messages].reverse().find(message => message.role === "user")?.content;
  if (!user) throw new Error("buyer_dry_run_prompt_missing");
  const parsed = JSON.parse(user) as { message?: unknown; locale?: unknown };
  if (typeof parsed.message !== "string" || (parsed.locale !== "en" && parsed.locale !== "zh-HK")) {
    throw new Error("buyer_dry_run_prompt_invalid");
  }
  const marker = "Allowed read-only skills: ";
  const index = system.lastIndexOf(marker);
  if (index < 0) throw new Error("buyer_dry_run_skills_missing");
  const skills = JSON.parse(system.slice(index + marker.length)) as unknown;
  if (!Array.isArray(skills)) throw new Error("buyer_dry_run_skills_invalid");
  const availableSkillIds = new Set(skills
    .map(skill => skill && typeof skill === "object" ? (skill as { id?: unknown }).id : undefined)
    .filter((id): id is string => typeof id === "string" && id.length > 0));
  return { message: parsed.message, locale: parsed.locale, availableSkillIds };
}

/** Deterministic simulated provider used only by the local Buyer OS dry-run consumer. */
export function createBuyerOsDryRunPlanner(): AssistantProvider {
  return {
    embed: async () => [],
    chat: async opts => {
      if (opts.tools?.length) throw new Error("buyer_dry_run_tool_exposure");
      const input = promptInput(opts.messages);
      return {
        content: JSON.stringify(evaluateBuyerOsDryRunDecision(input)),
        toolCalls: [],
      };
    },
  };
}

export function buildBuyerOsDryRunContext(input: {
  registry?: PlanningCapabilityRegistry;
  title?: string;
  topic?: string;
  brandName?: string;
} = {}): PlanningContextManifest {
  const registry = input.registry ?? buildBuyerOsDryRunCapabilityRegistry();
  if (registry.scope !== BUYER_OS_PLAN_SCOPE) throw new Error("planning_scope_mismatch");
  const metadata = {
    title: input.title ?? "Harbour coffee creator study",
    topic: input.topic ?? "buyer-sourcing",
    ...(input.brandName ? { brandName: input.brandName } : {}),
    hasMission: false,
    sourceCount: 0,
    hasMemoryPreferences: false,
  };
  const contextVersion = "buyer-dry-run:" + createHash("sha256")
    .update(JSON.stringify({
      scope: registry.scope,
      schemaVersion: registry.schemaVersion,
      capabilityIds: registry.capabilities.map(capability => capability.id),
      metadata,
    }))
    .digest("hex");
  return createPlanningContextManifest({
    scope: BUYER_OS_PLAN_SCOPE,
    contextVersion,
    metadata,
  });
}

export type BuyerOsDryRunResult = Readonly<{
  scope: typeof BUYER_OS_PLAN_SCOPE;
  context: PlanningContextManifest;
  campaignContext: CampaignContext;
  registry: PlanningCapabilityRegistry;
  provider: "deterministic-dry-run" | "injected-shadow-provider";
  shadow: ShadowPlanRun;
  dispatch: Readonly<{ enabled: false; invitationsSent: 0 }>;
}>;

/** Evaluates a buyer request against the shared contract. Nothing is sent or persisted. */
export async function runBuyerOsDryRun(input: {
  message: string;
  locale?: SkillPlanLocale;
  provider?: AssistantProvider;
  registry?: PlanningCapabilityRegistry;
  timeoutMs?: number;
  title?: string;
  topic?: string;
  brandName?: string;
  campaignContext?: CampaignContext;
}): Promise<BuyerOsDryRunResult> {
  const registry = input.registry ?? buildBuyerOsDryRunCapabilityRegistry();
  const campaignContext = input.campaignContext ?? buildBuyerOsDryRunCampaign();
  const context = buildBuyerOsDryRunContext({
    registry,
    title: input.title,
    topic: input.topic,
    brandName: input.brandName,
  });
  const shadow = await runShadowSkillPlanner({
    provider: input.provider ?? createBuyerOsDryRunPlanner(),
    message: input.message,
    locale: input.locale ?? "en",
    context,
    campaignContext,
    registry,
    timeoutMs: input.timeoutMs,
  });
  return {
    scope: BUYER_OS_PLAN_SCOPE,
    context,
    campaignContext,
    registry,
    provider: input.provider ? "injected-shadow-provider" : "deterministic-dry-run",
    shadow,
    dispatch: { enabled: false, invitationsSent: 0 },
  };
}

