import { createContext, useContext, type ComponentType } from "react";
import type { apiFetch } from "../api";
import type { ReviewStepLink } from "./types";
import type { assistantChatWithFallback } from "../assistantStream";
import type { MemoryHubClient } from "./memory";
import type { SkillPlanClient } from "./skillPlan";
import type { CampaignContextClient } from "./campaignContext";
import type { CampaignPlanClient } from "./campaignPlan";
import type { GrowthExperimentClient } from "./growthExperiment";
import type { CreatorGrowthOverview } from "./growthCoach";
import type { RevisionChecklistClient } from "./revisionChecklist";

// Only the independent review router supplies this client. It has no session,
// access token, platform accounts, or access to the application query cache.
export type StudioReviewClient = {
  request: typeof apiFetch;
  reply: (...args: [...Parameters<typeof assistantChatWithFallback>, step?: ReviewStepLink | null]) => ReturnType<typeof assistantChatWithFallback>;
  memory?: MemoryHubClient;
  plan?: SkillPlanClient;
  campaign?: CampaignContextClient;
  campaignPlan?: CampaignPlanClient;
  growthExperiment?: GrowthExperimentClient;
  growthExperimentThread?: ComponentType<{ overview: CreatorGrowthOverview; brandId: string | null; onAsk: (prompt: string) => boolean | void }>;
  revisionChecklist?: RevisionChecklistClient;
  revisionChecklistThread?: ComponentType<{ overview: CreatorGrowthOverview; brandId: string | null; onAsk: (prompt: string) => boolean | void; sourcePrompt?: string | null }>;
  sponsorKit?: boolean;
  // Isolated, read-only examples for destinations that require a real account.
  examples?: Record<string, {
    items: { title: [string,string]; body: [string,string] }[];
    prompt?: [string,string];
  }>;
};
export const StudioReview = createContext<StudioReviewClient | null>(null);
export function useStudioReview() {
  return useContext(StudioReview);
}
