import { ApiError, apiFetch } from "@/lib/api";
import { fetchStudioContextVersion, type StudioContextVersionRequest } from "@/lib/studio/contextVersion";
import {
  planInstruction,
  selectedPlanSteps,
  type PlanProposalInput,
  type PlanRunInput,
  type PlanRunOutput,
  type PlanStepResult,
  type SkillPlanClient,
  type StudioPlan,
} from "@/lib/studio/skillPlan";

export type StudioSkillPlanRequest = <T>(path: string, init?: RequestInit) => Promise<T>;

type ProposalResponse = { plan?: unknown };
type RecoveryResponse = { plan?: unknown; message?: unknown; instruction?: unknown };
type ChatResponse = {
  answer?: unknown;
  plan_results?: unknown;
  request_id?: unknown;
  conversation_id?: unknown;
};

export type StudioSkillPlanClientOptions = {
  request?: StudioSkillPlanRequest;
  newRequestId?: () => string;
  contextRequest?: (input: PlanProposalInput) => StudioContextVersionRequest;
};

/** Signed-plan client shared by the local evaluation harness and the opt-in preview transport. */
export function createStudioSkillPlanClient(options: StudioSkillPlanClientOptions = {}): SkillPlanClient {
  const request = options.request ?? apiFetch;
  const newRequestId = options.newRequestId ?? (() => crypto.randomUUID());
  const contextRequest = options.contextRequest ?? (() => request as StudioContextVersionRequest);
  const completed = new Map<string, { fingerprint: string; output: PlanRunOutput }>();
  const runFingerprint = (input: PlanRunInput) => JSON.stringify({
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
  function parsePlan(value: unknown): StudioPlan | null {
    if (value === null || value === undefined) return null;
    const plan = value as StudioPlan;
    if (!plan || typeof plan !== "object" || typeof plan.token !== "string"
      || typeof plan.executionRequestId !== "string" || !plan.executionRequestId) {
      throw new Error("plan_response_invalid");
    }
    return plan;
  }
  return {
    async propose(input) {
      const contextVersion = await fetchStudioContextVersion(contextRequest(input), input.threadId);
      const response = await request<ProposalResponse>("/assistant/plans/propose", {
        method: "POST",
        body: JSON.stringify({
          message: input.message,
          locale: input.locale,
          conversation_id: input.conversationId,
          client_request_id: newRequestId(),
          context_version: contextVersion,
          ...(input.continuation ? { continuation: input.continuation } : {}),
        }),
      });
      return parsePlan(response.plan);
    },

    async recover(input) {
      const response = await request<RecoveryResponse>("/assistant/plans/recover", {
        method: "POST",
        body: JSON.stringify({ recovery_ref: input.recoveryRef }),
      });
      if (typeof response.message !== "string") throw new Error("plan_response_invalid");
      if (response.instruction !== undefined && typeof response.instruction !== "string") {
        throw new Error("plan_response_invalid");
      }
      return {
        plan: parsePlan(response.plan),
        message: response.message,
        ...(typeof response.instruction === "string" ? { instruction: response.instruction } : {}),
      };
    },

    async run(input) {
      if (input.requestId !== input.plan.executionRequestId) {
        throw new ApiError(409, "PLAN_REQUEST_MISMATCH", "This plan can only run with its signed execution request ID.");
      }
      const cacheKey = input.conversationId + ":" + input.requestId;
      const fingerprint = runFingerprint(input);
      const cached = completed.get(cacheKey);
      if (cached) {
        if (cached.fingerprint !== fingerprint) {
          throw new ApiError(409, "PLAN_REQUEST_MISMATCH", "This plan already ran with different choices. Prepare a fresh plan.");
        }
        return structuredClone(cached.output);
      }
      const response = await request<ChatResponse>("/assistant/chat", {
        method: "POST",
        body: JSON.stringify({
          message: input.message,
          locale: input.plan.locale,
          conversation_id: input.conversationId,
          client_request_id: input.requestId,
          plan: input.plan,
          selected_step_ids: input.selectedStepIds,
          instruction: input.instruction,
        }),
      });
      if (typeof response.answer !== "string" || !Array.isArray(response.plan_results)) {
        throw new Error("plan_run_response_invalid");
      }
      const output: PlanRunOutput = {
        answer: response.answer,
        results: response.plan_results as PlanStepResult[],
        requestId: typeof response.request_id === "string" ? response.request_id : input.requestId,
        conversationId: typeof response.conversation_id === "string" ? response.conversation_id : input.conversationId,
      };
      completed.set(cacheKey, { fingerprint, output });
      return structuredClone(output);
    },
  };
}
