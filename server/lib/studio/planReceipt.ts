import type {
  PlanStepResult,
  SkillPlanLocale,
  SkillPlanStepKind,
  StudioPlan,
  StudioPlanReceipt,
} from "../../../src/lib/studio/skillPlan.js";
import { buildPlanContinuation, PLAN_INSTRUCTION_LENGTH, planInstruction } from "../../../src/lib/studio/skillPlan.js";

export const PLAN_RECOVERY_TTL_MS = 24 * 60 * 60_000;

export type StoredPlanSummary = Readonly<{
  intent: string;
  locale: SkillPlanLocale;
  steps: Array<Readonly<{ id: string; title: string; detail: string; kind: SkillPlanStepKind }>>;
}>;

export type StoredPlanReceipt = Readonly<{
  plan: StoredPlanSummary;
  planResults: PlanStepResult[];
  toolsUsed?: string[];
  limitations?: string[];
  recovery?: StoredPlanRecovery;
}>;

export type StoredPlanRecovery = Readonly<{
  version: 1;
  ref: string;
  creatorId: string;
  workspaceId: string;
  threadId: string;
  conversationId: string;
  originalRequestId: string;
  contextVersion: string;
  locale: SkillPlanLocale;
  expiresAt: string;
  lookupSkills: ReadonlyArray<Readonly<{ stepId: string; skillId: string }>>;
  instruction?: string;
}>;

export type StoredPlanReceiptContents = Readonly<{
  planResults: PlanStepResult[];
  toolsUsed?: string[];
  limitations?: string[];
}>;

export type StoredPlanReceiptFields = Readonly<{
  plan: StoredPlanSummary;
  plan_results: PlanStepResult[];
  tools_used?: string[];
  limitations?: string[];
  recovery_ref?: string;
  recovery?: StoredPlanRecovery;
}>;

const RESULT_STATUSES = new Set<PlanStepResult["status"]>(["completed", "unavailable", "skipped", "blocked"]);
const PLAN_STEP_LIMIT = 4;
const MAX_BINDING_LENGTH = 200;
const MAX_CONTEXT_LENGTH = 80;

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function boundedString(value: unknown, maxLength = MAX_BINDING_LENGTH): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maxLength;
}

function boundedStringList(value: unknown, maxItems: number, maxLength: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const values = value.filter((entry): entry is string =>
    typeof entry === "string" && entry.length > 0 && entry.length <= maxLength).slice(0, maxItems);
  return values.length ? [...new Set(values)] : undefined;
}

export function summarizePlan(plan: Pick<StudioPlan, "intent" | "locale" | "steps">): StoredPlanSummary {
  return {
    intent: plan.intent,
    locale: plan.locale,
    steps: plan.steps.slice(0, PLAN_STEP_LIMIT).map(step => ({
      id: step.id,
      title: step.title,
      detail: step.detail,
      kind: step.kind,
    })),
  };
}

export function buildStoredPlanReceipt(input: {
  plan: Pick<StudioPlan, "intent" | "locale" | "steps">;
  planResults: PlanStepResult[];
  toolsUsed?: readonly string[];
  limitations?: readonly string[];
  recovery?: StoredPlanRecovery;
}): StoredPlanReceiptFields {
  const toolsUsed = boundedStringList(input.toolsUsed, 16, 200);
  const limitations = boundedStringList(input.limitations, 16, 120);
  return {
    plan: summarizePlan(input.plan),
    plan_results: input.planResults.slice(0, 16),
    ...(toolsUsed ? { tools_used: toolsUsed } : {}),
    ...(limitations ? { limitations } : {}),
    ...(input.recovery ? { recovery_ref: input.recovery.ref, recovery: input.recovery } : {}),
  };
}

export function buildStoredPlanRecovery(input: {
  plan: Pick<StudioPlan, "locale" | "steps">;
  planResults: PlanStepResult[];
  creatorId: string;
  workspaceId: string;
  threadId: string;
  conversationId: string;
  originalRequestId: string;
  contextVersion: string;
  reference: string;
  instruction?: string;
  now?: number;
}): StoredPlanRecovery | undefined {
  if (!boundedString(input.creatorId) || !boundedString(input.workspaceId) || !boundedString(input.threadId)
    || !boundedString(input.conversationId) || !boundedString(input.originalRequestId)
    || !boundedString(input.contextVersion, MAX_CONTEXT_LENGTH) || !boundedString(input.reference)
    || (input.plan.locale !== "en" && input.plan.locale !== "zh-HK")) return undefined;
  const continuation = buildPlanContinuation(input.plan, input.planResults);
  if (!continuation?.remaining.some(step => step.kind === "lookup")) return undefined;
  const lookupSkills: Array<{ stepId: string; skillId: string }> = [];
  for (const step of input.plan.steps) {
    if (step.kind === "lookup") {
      if (!boundedString(step.skillId)) return undefined;
      lookupSkills.push({ stepId: step.id, skillId: step.skillId });
    }
  }
  const now = input.now ?? Date.now();
  if (!Number.isFinite(now)) return undefined;
  if (input.instruction !== undefined && typeof input.instruction !== "string") return undefined;
  const instruction = typeof input.instruction === "string" ? planInstruction(input.instruction) : "";
  return {
    version: 1,
    ref: input.reference,
    creatorId: input.creatorId,
    workspaceId: input.workspaceId,
    threadId: input.threadId,
    conversationId: input.conversationId,
    originalRequestId: input.originalRequestId,
    contextVersion: input.contextVersion,
    locale: input.plan.locale,
    expiresAt: new Date(now + PLAN_RECOVERY_TTL_MS).toISOString(),
    lookupSkills,
    ...(instruction ? { instruction } : {}),
  };
}

export function parseStoredPlanResults(value: unknown): PlanStepResult[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > 16) return undefined;
  const results: PlanStepResult[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    const raw = objectRecord(entry);
    if (!raw || typeof raw.stepId !== "string" || !raw.stepId || raw.stepId.length > 64 || seen.has(raw.stepId)
      || typeof raw.status !== "string" || !RESULT_STATUSES.has(raw.status as PlanStepResult["status"])
      || (raw.note !== undefined && (typeof raw.note !== "string" || raw.note.length > 300))) return undefined;
    seen.add(raw.stepId);
    results.push({
      stepId: raw.stepId,
      status: raw.status as PlanStepResult["status"],
      ...(raw.note ? { note: raw.note } : {}),
    });
  }
  return results;
}

export function parseStoredPlanResultFields(value: unknown): StoredPlanReceiptContents | undefined {
  const raw = objectRecord(value);
  if (!raw) return undefined;
  const planResults = parseStoredPlanResults(raw.plan_results);
  if (!planResults) return undefined;
  return {
    planResults,
    toolsUsed: boundedStringList(raw.tools_used, 16, 200),
    limitations: boundedStringList(raw.limitations, 16, 120),
  };
}

export function parseStoredPlanSummary(value: unknown): StoredPlanSummary | undefined {
  const raw = objectRecord(value);
  if (!raw || typeof raw.intent !== "string" || !raw.intent || raw.intent.length > 240
    || (raw.locale !== "en" && raw.locale !== "zh-HK")
    || !Array.isArray(raw.steps) || !raw.steps.length || raw.steps.length > PLAN_STEP_LIMIT) return undefined;
  const steps: Array<{ id: string; title: string; detail: string; kind: SkillPlanStepKind }> = [];
  const ids = new Set<string>();
  for (const entry of raw.steps) {
    const step = objectRecord(entry);
    if (!step || typeof step.id !== "string" || !step.id || step.id.length > 64 || ids.has(step.id)
      || typeof step.title !== "string" || !step.title || step.title.length > 120
      || typeof step.detail !== "string" || !step.detail || step.detail.length > 180
      || (step.kind !== "lookup" && step.kind !== "creative")) return undefined;
    ids.add(step.id);
    steps.push({ id: step.id, title: step.title, detail: step.detail, kind: step.kind });
  }
  return { intent: raw.intent, locale: raw.locale as SkillPlanLocale, steps };
}

export function parseStoredPlanRecovery(value: unknown): StoredPlanRecovery | undefined {
  const raw = objectRecord(value);
  if (!raw || raw.version !== 1 || !boundedString(raw.ref) || !boundedString(raw.creatorId)
    || !boundedString(raw.workspaceId) || !boundedString(raw.threadId) || !boundedString(raw.conversationId)
    || !boundedString(raw.originalRequestId) || !boundedString(raw.contextVersion, MAX_CONTEXT_LENGTH)
    || (raw.locale !== "en" && raw.locale !== "zh-HK") || !boundedString(raw.expiresAt, 40)
    || !Number.isFinite(Date.parse(raw.expiresAt))
    || !Array.isArray(raw.lookupSkills) || raw.lookupSkills.length > PLAN_STEP_LIMIT) return undefined;
  const lookupSkills: Array<{ stepId: string; skillId: string }> = [];
  const seen = new Set<string>();
  for (const entry of raw.lookupSkills) {
    const item = objectRecord(entry);
    if (!item || !boundedString(item.stepId, 64) || !boundedString(item.skillId) || seen.has(item.stepId)) return undefined;
    seen.add(item.stepId);
    lookupSkills.push({ stepId: item.stepId, skillId: item.skillId });
  }
  let instruction: string | undefined;
  if (raw.instruction !== undefined) {
    if (typeof raw.instruction !== "string" || raw.instruction.length > PLAN_INSTRUCTION_LENGTH) return undefined;
    instruction = planInstruction(raw.instruction) || undefined;
  }
  return {
    version: 1,
    ref: raw.ref,
    creatorId: raw.creatorId,
    workspaceId: raw.workspaceId,
    threadId: raw.threadId,
    conversationId: raw.conversationId,
    originalRequestId: raw.originalRequestId,
    contextVersion: raw.contextVersion,
    locale: raw.locale as SkillPlanLocale,
    expiresAt: raw.expiresAt,
    lookupSkills,
    ...(instruction ? { instruction } : {}),
  };
}

function recoveryMatchesPlan(recovery: StoredPlanRecovery, plan: StoredPlanSummary): boolean {
  if (recovery.locale !== plan.locale) return false;
  const lookupSteps = plan.steps.filter(step => step.kind === "lookup");
  if (lookupSteps.length !== recovery.lookupSkills.length) return false;
  const byStep = new Map(recovery.lookupSkills.map(item => [item.stepId, item.skillId]));
  return lookupSteps.every(step => Boolean(byStep.get(step.id)));
}

export function buildPlanStepsFromStoredRecovery(
  receipt: Pick<StoredPlanReceipt, "plan" | "recovery">,
): StudioPlan["steps"] | undefined {
  if (!receipt.recovery || !recoveryMatchesPlan(receipt.recovery, receipt.plan)) return undefined;
  const skills = new Map(receipt.recovery.lookupSkills.map(item => [item.stepId, item.skillId]));
  return receipt.plan.steps.map(step => step.kind === "lookup"
    ? { ...step, skillId: skills.get(step.id)!, selected: true }
    : { ...step, selected: true });
}

export function parseStoredPlanReceipt(value: unknown): StoredPlanReceipt | undefined {
  const raw = objectRecord(value);
  if (!raw) return undefined;
  const plan = parseStoredPlanSummary(raw.plan);
  const fields = parseStoredPlanResultFields(raw);
  if (!plan || !fields || fields.planResults.length !== plan.steps.length) return undefined;
  const stepIds = new Set(plan.steps.map(step => step.id));
  if (fields.planResults.some(result => !stepIds.has(result.stepId))) return undefined;
  const candidate = parseStoredPlanRecovery(raw.recovery);
  const recovery = candidate && raw.recovery_ref === candidate.ref && recoveryMatchesPlan(candidate, plan)
    ? candidate : undefined;
  return { plan, ...fields, ...(recovery ? { recovery } : {}) };
}

export function toStudioPlanReceipt(receipt: Pick<StoredPlanReceipt, "plan" | "planResults" | "recovery">, options: { now?: number } = {}): StudioPlanReceipt {
  const results = new Map(receipt.planResults.map(result => [result.stepId, result]));
  const steps = receipt.plan.steps.map(step => {
    const result = results.get(step.id);
    return {
      ...step,
      status: result?.status ?? "blocked" as const,
      ...(result?.note ? { note: result.note } : {}),
    };
  });
  const recoverySteps = buildPlanStepsFromStoredRecovery(receipt);
  const recovery = receipt.recovery && recoverySteps
    && Date.parse(receipt.recovery.expiresAt) > (options.now ?? Date.now())
    && buildPlanContinuation({ steps: recoverySteps }, receipt.planResults)?.remaining.some(step => step.kind === "lookup")
    ? receipt.recovery : undefined;
  return {
    intent: receipt.plan.intent,
    locale: receipt.plan.locale,
    steps,
    ...(recovery ? { recoveryRef: recovery.ref } : {}),
  };
}
