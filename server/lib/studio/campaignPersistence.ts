import type { SupabaseClient } from "@supabase/supabase-js";
import { CREATOR_STUDIO_PLAN_SCOPE } from "../../../src/lib/planning/contracts.js";
import {
  createCampaignContext,
  normalizeCampaignDraft,
  type CampaignContext,
  type CampaignContextDraft,
} from "../../../src/lib/planning/campaignContext.js";

export type StudioCampaignActor = Readonly<{
  workspaceId: string;
  creatorId: string;
}>;

export class StudioCampaignPersistenceError extends Error {
  constructor(public readonly code: string, public readonly status: number, message = code) {
    super(message);
    this.name = "StudioCampaignPersistenceError";
  }
}

const TABLE = "studio_campaign_contexts";
const SELECT_FIELDS = "id,brand_id,revision,title,objective,audience,channels,deliverables,key_facts,deadline,updated_at";
const MISSING_SCHEMA = new Set(["42P01", "42703", "PGRST202", "PGRST205"]);

// The Brand Profiles proposal uses the authenticated creator ID for personal
// threads. Never infer it from a draft or create a missing profile implicitly.
function brandKey(actor: StudioCampaignActor, brandId: string | null) {
  if (brandId === null) return actor.creatorId;
  if (!brandId?.trim()) throw new StudioCampaignPersistenceError("INVALID_CAMPAIGN_CONTEXT", 400);
  return brandId;
}

function stringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

function parseCampaign(row: unknown, brandId: string): CampaignContext {
  const unavailable = new StudioCampaignPersistenceError("CAMPAIGN_CONTEXT_UNAVAILABLE", 503);
  if (!row || typeof row !== "object" || Array.isArray(row)) throw unavailable;
  const value = row as Record<string, unknown>;
  const { id, revision, title, objective, audience, channels, deliverables, deadline } = value;
  const updatedAt = value.updatedAt ?? value.updated_at;
  const keyFacts = value.keyFacts ?? value.key_facts;
  if ((value.brandId ?? value.brand_id) !== brandId || typeof id !== "string" || typeof revision !== "number"
    || typeof updatedAt !== "string" || typeof title !== "string" || typeof objective !== "string"
    || typeof audience !== "string" || (deadline !== null && typeof deadline !== "string")
    || !stringList(channels) || !stringList(deliverables) || !stringList(keyFacts)) throw unavailable;
  try {
    return createCampaignContext({
      scope: CREATOR_STUDIO_PLAN_SCOPE, id, revision, updatedAt,
      title, objective, audience, channels, deliverables, keyFacts, deadline,
    });
  } catch {
    throw unavailable;
  }
}

function databaseError(error: { code?: string; message?: string } | null): StudioCampaignPersistenceError {
  if (error && error.code && MISSING_SCHEMA.has(error.code)) {
    return new StudioCampaignPersistenceError("CAMPAIGN_CONTEXT_UNAVAILABLE", 503);
  }
  const message = error?.message ?? "";
  if (message.includes("STALE_CAMPAIGN_CONTEXT")) return new StudioCampaignPersistenceError("STALE_CAMPAIGN_CONTEXT", 409);
  if (message.includes("CAMPAIGN_REQUEST_MISMATCH")) return new StudioCampaignPersistenceError("CAMPAIGN_REQUEST_MISMATCH", 409);
  if (message.includes("INVALID_CAMPAIGN_CONTEXT")) return new StudioCampaignPersistenceError("INVALID_CAMPAIGN_CONTEXT", 400);
  if (message.includes("NOT_FOUND")) return new StudioCampaignPersistenceError("NOT_FOUND", 404);
  return new StudioCampaignPersistenceError("CAMPAIGN_CONTEXT_UNAVAILABLE", 503);
}

/**
 * Inactive production boundary for the proposed studio_campaign_contexts
 * migration. No route composes this repository until the proposal is approved.
 */
export async function readStudioCampaignContext(
  client: Pick<SupabaseClient, "from">,
  actor: StudioCampaignActor,
  brandId: string | null,
): Promise<CampaignContext | null> {
  const brand = brandKey(actor, brandId);
  const { data, error } = await client.from(TABLE).select(SELECT_FIELDS)
    .eq("workspace_id", actor.workspaceId)
    .eq("creator_id", actor.creatorId)
    .eq("brand_id", brand)
    .maybeSingle();
  if (error) throw databaseError(error);
  return data === null ? null : parseCampaign(data, brand);
}

export async function saveStudioCampaignContext(
  client: Pick<SupabaseClient, "rpc">,
  actor: StudioCampaignActor,
  input: {
    brandId: string | null;
    expectedId: string | null;
    expectedRevision: number;
    requestId: string;
    draft: CampaignContextDraft;
  },
): Promise<CampaignContext> {
  const brand = brandKey(actor, input.brandId);
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0
    || (input.expectedRevision === 0 ? input.expectedId !== null : !input.expectedId)) {
    throw new StudioCampaignPersistenceError("INVALID_CAMPAIGN_CONTEXT", 400);
  }
  let draft: CampaignContextDraft;
  try {
    draft = normalizeCampaignDraft(input.draft);
  } catch {
    throw new StudioCampaignPersistenceError("INVALID_CAMPAIGN_CONTEXT", 400);
  }
  const { data, error } = await client.rpc("save_studio_campaign_context", {
    p_workspace: actor.workspaceId,
    p_creator: actor.creatorId,
    p_brand: brand,
    p_campaign: input.expectedId,
    p_revision: input.expectedRevision,
    p_request: input.requestId,
    p_payload: draft,
  });
  if (error) throw databaseError(error);
  const saved = parseCampaign(data, brand);
  if (saved.revision !== input.expectedRevision + 1 || (input.expectedId && saved.id !== input.expectedId)) {
    throw new StudioCampaignPersistenceError("CAMPAIGN_CONTEXT_UNAVAILABLE", 503);
  }
  return saved;
}

export async function removeStudioCampaignContext(
  client: Pick<SupabaseClient, "rpc">,
  actor: StudioCampaignActor,
  input: {
    brandId: string | null;
    expectedId: string;
    expectedRevision: number;
    requestId: string;
  },
): Promise<{ removed: true }> {
  const brand = brandKey(actor, input.brandId);
  if (!input.expectedId || !Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new StudioCampaignPersistenceError("INVALID_CAMPAIGN_CONTEXT", 400);
  }
  const { data, error } = await client.rpc("remove_studio_campaign_context", {
    p_workspace: actor.workspaceId,
    p_creator: actor.creatorId,
    p_brand: brand,
    p_campaign: input.expectedId,
    p_revision: input.expectedRevision,
    p_request: input.requestId,
  });
  if (error) throw databaseError(error);
  if (!data || typeof data !== "object" || (data as { removed?: unknown }).removed !== true) {
    throw new StudioCampaignPersistenceError("CAMPAIGN_CONTEXT_UNAVAILABLE", 503);
  }
  return { removed: true };
}
