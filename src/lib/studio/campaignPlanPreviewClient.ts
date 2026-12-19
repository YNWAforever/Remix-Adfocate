import { apiFetch } from "@/lib/api";
import type {
  CampaignPlan,
  CampaignPlanDraft,
  CampaignPlanReference,
} from "./campaignPlan";

export type CampaignPlanPreviewLink = Readonly<{
  planId: string;
  planRevision: number;
  stepId: string;
}>;

export type CampaignPlanPreviewState = Readonly<{
  plan: CampaignPlan | null;
  dismissedVersions: readonly string[];
  linkedStep: CampaignPlanPreviewLink | null;
}>;

export type CampaignPlanPreviewRequest = <T>(path: string, init?: RequestInit) => Promise<T>;

export type CampaignPlanPreviewClient = {
  read(threadId: string): Promise<CampaignPlanPreviewState>;
  save(input: {
    threadId: string;
    expectedPlanId: string | null;
    expectedRevision: number;
    requestId: string;
    reference: CampaignPlanReference;
    draft: CampaignPlanDraft;
  }): Promise<CampaignPlan>;
  toggleStep(input: {
    threadId: string;
    expectedPlanId: string;
    expectedRevision: number;
    stepId: string;
    done: boolean;
    requestId: string;
  }): Promise<CampaignPlan>;
  removePlan(input: {
    threadId: string;
    expectedPlanId: string;
    expectedRevision: number;
    requestId: string;
  }): Promise<{ removed: true }>;
  dismissOffer(input: { threadId: string; campaignVersion: string }): Promise<{ dismissed: true; campaignVersion: string }>;
  restoreOffer(input: { threadId: string; campaignVersion: string }): Promise<{ dismissed: false; campaignVersion: string }>;
  linkStep(input: {
    threadId: string;
    planId: string;
    planRevision: number;
    stepId: string;
  }): Promise<CampaignPlanPreviewLink>;
  clearLink(input: { threadId: string }): Promise<{ cleared: true }>;
};

function threadPath(threadId: string): string {
  return `/studio/campaign-plan-preview/threads/${encodeURIComponent(threadId)}`;
}

/**
 * Browser adapter for the guarded, host-injected plan preview routes. The default
 * app does not mount the routes or supply this client to any screen.
 */
export function createCampaignPlanPreviewClient(
  request: CampaignPlanPreviewRequest = apiFetch,
): CampaignPlanPreviewClient {
  const command = <T>(threadId: string, body: Record<string, unknown>) => request<T>(`${threadPath(threadId)}/commands`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return {
    read: threadId => request<CampaignPlanPreviewState>(threadPath(threadId)),
    save: input => command<CampaignPlan>(input.threadId, {
      action: "save_plan",
      requestId: input.requestId,
      expectedPlanId: input.expectedPlanId,
      expectedRevision: input.expectedRevision,
      reference: input.reference,
      draft: input.draft,
    }),
    toggleStep: input => command<CampaignPlan>(input.threadId, {
      action: "toggle_step",
      requestId: input.requestId,
      expectedPlanId: input.expectedPlanId,
      expectedRevision: input.expectedRevision,
      stepId: input.stepId,
      done: input.done,
    }),
    removePlan: input => command<{ removed: true }>(input.threadId, {
      action: "remove_plan",
      requestId: input.requestId,
      expectedPlanId: input.expectedPlanId,
      expectedRevision: input.expectedRevision,
    }),
    dismissOffer: input => command<{ dismissed: true; campaignVersion: string }>(input.threadId, {
      action: "dismiss_offer",
      campaignVersion: input.campaignVersion,
    }),
    restoreOffer: input => command<{ dismissed: false; campaignVersion: string }>(input.threadId, {
      action: "restore_offer",
      campaignVersion: input.campaignVersion,
    }),
    linkStep: input => command<CampaignPlanPreviewLink>(input.threadId, {
      action: "link_step",
      planId: input.planId,
      planRevision: input.planRevision,
      stepId: input.stepId,
    }),
    clearLink: input => command<{ cleared: true }>(input.threadId, { action: "clear_link" }),
  };
}
