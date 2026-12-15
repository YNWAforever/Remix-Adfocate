import { apiFetch } from "@/lib/api";
import type { PlanRunOutput, PlanStepResult, SkillPlanClient, StudioPlan } from "@/lib/studio/skillPlan";

type LocalContextResponse = { context_version?: unknown };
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
  const completed = new Map<string, PlanRunOutput>();
  return {
    async propose(input) {
      const context = await request<LocalContextResponse>(
        `/assistant/plans/context?conversation_id=${encodeURIComponent(input.conversationId)}`,
      );
      if (typeof context.context_version !== "string" || !context.context_version) {
        throw new Error("plan_context_unavailable");
      }
      const response = await request<LocalProposalResponse>("/assistant/plans/propose", {
        method: "POST",
        body: JSON.stringify({
          message: input.message,
          locale: input.locale,
          conversation_id: input.conversationId,
          client_request_id: newRequestId(),
          context_version: context.context_version,
        }),
      });
      if (response.plan === null || response.plan === undefined) return null;
      const plan = response.plan as StudioPlan;
      if (!plan || typeof plan !== "object" || typeof plan.token !== "string") {
        throw new Error("plan_response_invalid");
      }
      return plan;
    },

    async run(input) {
      const cacheKey = input.conversationId + ":" + input.requestId;
      const cached = completed.get(cacheKey);
      if (cached) return structuredClone(cached);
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
      completed.set(cacheKey, output);
      return structuredClone(output);
    },
  };
}
