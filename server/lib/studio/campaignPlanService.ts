import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  CampaignPlan,
  CampaignPlanDraft,
  CampaignPlanReference,
} from "../../../src/lib/studio/campaignPlan.js";
import { readOwnedThread } from "./brandSchema.js";
import {
  clearStudioCampaignPlanStepLink,
  dismissStudioCampaignPlanOffer,
  linkStudioCampaignPlanStep,
  readStudioCampaignPlanState,
  removeStudioCampaignPlan,
  restoreStudioCampaignPlanOffer,
  saveStudioCampaignPlan,
  setStudioCampaignPlanStep,
  StudioCampaignPlanPersistenceError,
  type StudioCampaignPlanActor,
  type StudioCampaignPlanLink,
  type StudioCampaignPlanState,
} from "./campaignPlanPersistence.js";

function unavailable(): StudioCampaignPlanPersistenceError {
  return new StudioCampaignPlanPersistenceError("CAMPAIGN_PLAN_UNAVAILABLE", 503);
}

function invalidThread(): StudioCampaignPlanPersistenceError {
  return new StudioCampaignPlanPersistenceError("INVALID_CAMPAIGN_PLAN", 400);
}

/**
 * Resolve the brand from the owned Studio thread. Never accept a brand, workspace
 * or creator override from a request body.
 */
async function ownedThread(
  client: Pick<SupabaseClient, "from">,
  actor: StudioCampaignPlanActor,
  threadId: string,
): Promise<{ threadId: string; brandId: string | null }> {
  const value = typeof threadId === "string" ? threadId.trim() : "";
  if (!value || value.length > 200) throw invalidThread();
  const result = await readOwnedThread(client, actor.creatorId, actor.workspaceId, "id", value);
  if (result.error) throw unavailable();
  if (!result.data) throw new StudioCampaignPlanPersistenceError("NOT_FOUND", 404);
  if (typeof result.data.id !== "string" || !result.data.id) throw unavailable();
  const brand = result.data.brand_id;
  if (brand !== undefined && brand !== null && (typeof brand !== "string" || !brand.trim())) throw unavailable();
  return { threadId: result.data.id, brandId: brand ?? null };
}

/**
 * Inactive owner-scoped service for the proposed plan-state storage. Production
 * routes do not import or compose it; a future guarded route must be separately reviewed.
 */
export async function readStudioThreadCampaignPlanState(
  client: Pick<SupabaseClient, "from">,
  actor: StudioCampaignPlanActor,
  threadId: string,
): Promise<StudioCampaignPlanState> {
  const owned = await ownedThread(client, actor, threadId);
  return readStudioCampaignPlanState(client, actor, { brandId: owned.brandId, threadId: owned.threadId });
}

export async function saveStudioThreadCampaignPlan(
  client: Pick<SupabaseClient, "from" | "rpc">,
  actor: StudioCampaignPlanActor,
  input: {
    threadId: string;
    expectedPlanId: string | null;
    expectedRevision: number;
    requestId: string;
    reference: CampaignPlanReference;
    draft: CampaignPlanDraft;
  },
): Promise<CampaignPlan> {
  const owned = await ownedThread(client, actor, input.threadId);
  return saveStudioCampaignPlan(client, actor, {
    brandId: owned.brandId,
    threadId: owned.threadId,
    expectedPlanId: input.expectedPlanId,
    expectedRevision: input.expectedRevision,
    requestId: input.requestId,
    reference: input.reference,
    draft: input.draft,
  });
}

export async function setStudioThreadCampaignPlanStep(
  client: Pick<SupabaseClient, "from" | "rpc">,
  actor: StudioCampaignPlanActor,
  input: {
    threadId: string;
    expectedPlanId: string;
    expectedRevision: number;
    stepId: string;
    done: boolean;
    requestId: string;
  },
): Promise<CampaignPlan> {
  const owned = await ownedThread(client, actor, input.threadId);
  return setStudioCampaignPlanStep(client, actor, {
    brandId: owned.brandId,
    threadId: owned.threadId,
    expectedPlanId: input.expectedPlanId,
    expectedRevision: input.expectedRevision,
    stepId: input.stepId,
    done: input.done,
    requestId: input.requestId,
  });
}

export async function removeStudioThreadCampaignPlan(
  client: Pick<SupabaseClient, "from" | "rpc">,
  actor: StudioCampaignPlanActor,
  input: {
    threadId: string;
    expectedPlanId: string;
    expectedRevision: number;
    requestId: string;
  },
): Promise<{ removed: true }> {
  const owned = await ownedThread(client, actor, input.threadId);
  return removeStudioCampaignPlan(client, actor, {
    brandId: owned.brandId,
    threadId: owned.threadId,
    expectedPlanId: input.expectedPlanId,
    expectedRevision: input.expectedRevision,
    requestId: input.requestId,
  });
}

export async function dismissStudioThreadCampaignPlanOffer(
  client: Pick<SupabaseClient, "from" | "rpc">,
  actor: StudioCampaignPlanActor,
  input: { threadId: string; campaignVersion: string },
): Promise<{ dismissed: true; campaignVersion: string }> {
  const owned = await ownedThread(client, actor, input.threadId);
  return dismissStudioCampaignPlanOffer(client, actor, {
    threadId: owned.threadId,
    campaignVersion: input.campaignVersion,
  });
}

export async function restoreStudioThreadCampaignPlanOffer(
  client: Pick<SupabaseClient, "from" | "rpc">,
  actor: StudioCampaignPlanActor,
  input: { threadId: string; campaignVersion: string },
): Promise<{ dismissed: false; campaignVersion: string }> {
  const owned = await ownedThread(client, actor, input.threadId);
  return restoreStudioCampaignPlanOffer(client, actor, {
    threadId: owned.threadId,
    campaignVersion: input.campaignVersion,
  });
}

export async function linkStudioThreadCampaignPlanStep(
  client: Pick<SupabaseClient, "from" | "rpc">,
  actor: StudioCampaignPlanActor,
  input: { threadId: string; planId: string; planRevision: number; stepId: string },
): Promise<StudioCampaignPlanLink> {
  const owned = await ownedThread(client, actor, input.threadId);
  return linkStudioCampaignPlanStep(client, actor, {
    threadId: owned.threadId,
    planId: input.planId,
    planRevision: input.planRevision,
    stepId: input.stepId,
  });
}

export async function clearStudioThreadCampaignPlanStepLink(
  client: Pick<SupabaseClient, "from" | "rpc">,
  actor: StudioCampaignPlanActor,
  input: { threadId: string },
): Promise<{ cleared: true }> {
  const owned = await ownedThread(client, actor, input.threadId);
  return clearStudioCampaignPlanStepLink(client, actor, { threadId: owned.threadId });
}
