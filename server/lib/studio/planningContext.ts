import type { StudioAssistantContext } from "../assistant/chat.js";
import {
  CREATOR_STUDIO_PLAN_SCOPE,
  createPlanningContextManifest,
  type PlanningContextManifest,
} from "../../../src/lib/planning/contracts.js";

/** Minimal planner projection. Raw source bodies, memory text and conversation history stay outside it. */
export function buildStudioPlanningContext(input: {
  contextVersion: string;
  context: Pick<StudioAssistantContext, "title" | "topic" | "brand" | "mission" | "sources">;
}): PlanningContextManifest {
  const brand = input.context.brand;
  const brandName = typeof brand?.name === "string" ? brand.name : "";
  return createPlanningContextManifest({
    scope: CREATOR_STUDIO_PLAN_SCOPE,
    contextVersion: input.contextVersion,
    metadata: {
      title: input.context.title,
      topic: input.context.topic,
      ...(brandName ? { brandName } : {}),
      hasMission: Boolean(input.context.mission),
      sourceCount: input.context.sources.length,
      hasMemoryPreferences: Array.isArray(brand?.preferences) && brand.preferences.length > 0,
    },
  });
}
