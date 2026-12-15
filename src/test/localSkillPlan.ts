import { ApiError, apiFetch } from "@/lib/api";
import { fetchStudioContextVersion, type StudioContextVersionRequest } from "@/lib/studio/contextVersion";
import {
  planInstruction,
  selectedPlanSteps,
  type PlanRunInput,
  type PlanRunOutput,
  type PlanStepResult,
  type SkillPlanClient,
  type StudioPlan,
} from "@/lib/studio/skillPlan";

type LocalProposalResponse = { plan?: unknown };
type LocalChatResponse = {
  answer?: unknown;
  plan_results?: unknown;
  request_id?: unknown;
  conversation_id?: unknown;
};

/**
 * Local evaluation transport for the signed Skill Planner endpoints.
 * It is instantiated only by the DEV fixture entrypoint. Production has no plan client.
 */
export function createLocalSkillPlanClient(
  request: <T>(path: string, init?: RequestInit) => Promise<T> = apiFetch,
  newRequestId: () => string = () => crypto.randomUUID(),
): SkillPlanClient {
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
  return {
    async propose(input) {
      const contextRequest: StudioContextVersionRequest = (path, init) => request(path, {
        ...init,
        headers: { ...(init?.headers as Record<string, string> | undefined), "X-Local-Plan-Conversation": input.conversationId },
      });
      const contextVersion = await fetchStudioContextVersion(contextRequest, input.threadId);
      const response = await request<LocalProposalResponse>("/assistant/plans/propose", {
        method: "POST",
        body: JSON.stringify({
          message: input.message,
          locale: input.locale,
          conversation_id: input.conversationId,
          client_request_id: newRequestId(),
          context_version: contextVersion,
        }),
      });
      if (response.plan === null || response.plan === undefined) return null;
      const plan = response.plan as StudioPlan;
      if (!plan || typeof plan !== "object" || typeof plan.token !== "string"
        || typeof plan.executionRequestId !== "string" || !plan.executionRequestId) {
        throw new Error("plan_response_invalid");
      }
      return plan;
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
      const response = await request<LocalChatResponse>("/assistant/chat", {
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
