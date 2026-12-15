import type {
  PlanStepResult,
  SkillPlanLocale,
  SkillPlanStepKind,
  StudioPlan,
  StudioPlanReceipt,
} from "../../../src/lib/studio/skillPlan.js";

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
}>;

const RESULT_STATUSES = new Set<PlanStepResult["status"]>(["completed", "unavailable", "skipped", "blocked"]);
const PLAN_STEP_LIMIT = 4;

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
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
}): StoredPlanReceiptFields {
  const toolsUsed = boundedStringList(input.toolsUsed, 16, 200);
  const limitations = boundedStringList(input.limitations, 16, 120);
  return {
    plan: summarizePlan(input.plan),
    plan_results: input.planResults.slice(0, 16),
    ...(toolsUsed ? { tools_used: toolsUsed } : {}),
    ...(limitations ? { limitations } : {}),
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

export function parseStoredPlanReceipt(value: unknown): StoredPlanReceipt | undefined {
  const raw = objectRecord(value);
  if (!raw) return undefined;
  const plan = parseStoredPlanSummary(raw.plan);
  const fields = parseStoredPlanResultFields(raw);
  if (!plan || !fields || fields.planResults.length !== plan.steps.length) return undefined;
  const stepIds = new Set(plan.steps.map(step => step.id));
  if (fields.planResults.some(result => !stepIds.has(result.stepId))) return undefined;
  return { plan, ...fields };
}

export function toStudioPlanReceipt(receipt: StoredPlanReceipt): StudioPlanReceipt {
  const results = new Map(receipt.planResults.map(result => [result.stepId, result]));
  return {
    intent: receipt.plan.intent,
    locale: receipt.plan.locale,
    steps: receipt.plan.steps.map(step => {
      const result = results.get(step.id);
      return {
        ...step,
        status: result?.status ?? "blocked",
        ...(result?.note ? { note: result.note } : {}),
      };
    }),
  };
}
