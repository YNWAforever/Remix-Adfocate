import { apiFetch } from "@/lib/api";
import type { SkillPlanClient } from "@/lib/studio/skillPlan";
import { createStudioSkillPlanClient, type StudioSkillPlanRequest } from "@/lib/studio/skillPlanClient";

/**
 * Local evaluation wrapper. It adds the fixture thread-routing header only to the
 * context-version read; all other behavior is shared with the preview client.
 */
export function createLocalSkillPlanClient(
  request: StudioSkillPlanRequest = apiFetch,
  newRequestId: () => string = () => crypto.randomUUID(),
): SkillPlanClient {
  return createStudioSkillPlanClient({
    request,
    newRequestId,
    contextRequest: input => (path, init) => request(path, {
      ...init,
      headers: {
        ...(init?.headers as Record<string, string> | undefined),
        "X-Local-Plan-Conversation": input.conversationId,
      },
    }),
  });
}
