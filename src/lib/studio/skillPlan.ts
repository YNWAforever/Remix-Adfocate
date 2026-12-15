export type SkillPlanLocale = "zh-HK" | "en";
export type SkillPlanStepKind = "lookup" | "creative";
export type SkillPlanResultStatus = "completed" | "unavailable" | "skipped" | "blocked";

export type SkillPlanStep = {
  id: string;
  title: string;
  detail: string;
  kind: SkillPlanStepKind;
  skillId?: string;
  selected: boolean;
};

export type StudioPlan = {
  schemaVersion: 1;
  token: string;
  executionRequestId: string;
  intent: string;
  steps: SkillPlanStep[];
  contextVersion: string;
  locale: SkillPlanLocale;
  expiresAt: string;
};

export type PlanStepResult = {
  stepId: string;
  status: SkillPlanResultStatus;
  note?: string;
};

export type StudioPlanReceiptStep = {
  id: string;
  title: string;
  detail: string;
  kind: SkillPlanStepKind;
  status: SkillPlanResultStatus;
  note?: string;
};

export type StudioPlanReceipt = {
  intent: string;
  locale: SkillPlanLocale;
  steps: StudioPlanReceiptStep[];
};

export type PlanProposalInput = {
  message: string;
  locale: SkillPlanLocale;
  threadId: string;
  conversationId: string;
  contextVersion: string;
  brandName?: string;
};

export type PlanRunInput = {
  plan: StudioPlan;
  message: string;
  requestId: string;
  selectedStepIds: string[];
  instruction: string;
  conversationId: string;
};

export type PlanRunOutput = {
  answer: string;
  results: PlanStepResult[];
  requestId: string;
  conversationId: string;
};

export type ApprovedPlanConstraint = {
  intent: string;
  locale: SkillPlanLocale;
  selectedSteps: SkillPlanStep[];
  instruction: string;
  unavailableSkillIds: string[];
};

export type SkillPlanClient = {
  propose(input: PlanProposalInput): Promise<StudioPlan | null>;
  run(input: PlanRunInput): Promise<PlanRunOutput>;
};

export const PLAN_STEP_LIMIT = 4;
export const PLAN_INSTRUCTION_LENGTH = 300;

export function selectedPlanSteps(plan: StudioPlan, selectedStepIds: readonly string[]) {
  const selected = new Set(selectedStepIds);
  return plan.steps.filter(step => selected.has(step.id));
}

export function planInstruction(value: string) {
  return value.replace(/\0/g, "").trim().slice(0, PLAN_INSTRUCTION_LENGTH);
}

export function completedPlanCount(results: readonly PlanStepResult[]) {
  const attempted = results.filter(result => result.status !== "skipped").length;
  return { completed: results.filter(result => result.status === "completed").length, attempted };
}
