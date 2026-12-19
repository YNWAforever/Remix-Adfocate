import type { SupabaseClient } from "@supabase/supabase-js";
import {
  normalizeCampaignPlanDraft,
  type CampaignPlan,
  type CampaignPlanDraft,
  type CampaignPlanStep,
} from "../../../src/lib/studio/campaignPlan.js";

export type StudioCampaignPlanActor = Readonly<{
  workspaceId: string;
  creatorId: string;
}>;

export type StudioCampaignPlanLink = Readonly<{
  planId: string;
  planRevision: number;
  stepId: string;
}>;

export type StudioCampaignPlanState = Readonly<{
  plan: CampaignPlan | null;
  dismissedVersions: readonly string[];
  linkedStep: StudioCampaignPlanLink | null;
}>;

export class StudioCampaignPlanPersistenceError extends Error {
  constructor(public readonly code: string, public readonly status: number, message = code) {
    super(message);
    this.name = "StudioCampaignPlanPersistenceError";
  }
}

const PLAN_TABLE = "studio_campaign_plans";
const DISMISSAL_TABLE = "studio_campaign_plan_dismissals";
const LINK_TABLE = "studio_campaign_plan_links";
const PLAN_FIELDS = "id,thread_id,brand_id,campaign_id,campaign_version,campaign_title,revision,steps,updated_at";
const MISSING_SCHEMA = new Set(["42P01", "42703", "PGRST202", "PGRST205"]);
const CAMPAIGN_VERSION = /^campaign:[a-z][a-z0-9-]{1,31}:[0-9a-f]{16}$/;
const MAX_REVISION = 999_999;

function invalid(): StudioCampaignPlanPersistenceError {
  return new StudioCampaignPlanPersistenceError("INVALID_CAMPAIGN_PLAN", 400);
}

function unavailable(): StudioCampaignPlanPersistenceError {
  return new StudioCampaignPlanPersistenceError("CAMPAIGN_PLAN_UNAVAILABLE", 503);
}

function key(value: unknown, max = 200): string {
  if (typeof value !== "string") throw invalid();
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) throw invalid();
  return trimmed;
}

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") throw invalid();
  let out = "";
  for (const char of value.normalize("NFC")) {
    const code = char.codePointAt(0) ?? 0;
    out += code <= 0x1f || code === 0x7f ? " " : char;
  }
  const clean = out.replace(/\s+/g, " ").trim();
  if (!clean || Array.from(clean).length > max) throw invalid();
  return clean;
}

function campaignVersion(value: unknown): string {
  const version = key(value, 80);
  if (!CAMPAIGN_VERSION.test(version)) throw invalid();
  return version;
}

function revision(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > MAX_REVISION) throw invalid();
  return value;
}

// The Brand Profiles proposal uses the authenticated creator ID for personal threads.
function brandKey(actor: StudioCampaignPlanActor, brandId: string | null): string {
  if (brandId === null) return actor.creatorId;
  return key(brandId);
}

function databaseError(error: { code?: string; message?: string } | null): StudioCampaignPlanPersistenceError {
  if (error && error.code && MISSING_SCHEMA.has(error.code)) return unavailable();
  const message = error?.message ?? "";
  if (message.includes("STALE_CAMPAIGN_CONTEXT")) return new StudioCampaignPlanPersistenceError("STALE_CAMPAIGN_CONTEXT", 409);
  if (message.includes("STALE_CAMPAIGN_PLAN")) return new StudioCampaignPlanPersistenceError("STALE_CAMPAIGN_PLAN", 409);
  if (message.includes("CAMPAIGN_REQUEST_MISMATCH")) return new StudioCampaignPlanPersistenceError("CAMPAIGN_REQUEST_MISMATCH", 409);
  if (message.includes("INVALID_CAMPAIGN_PLAN")) return new StudioCampaignPlanPersistenceError("INVALID_CAMPAIGN_PLAN", 400);
  if (message.includes("NOT_FOUND")) return new StudioCampaignPlanPersistenceError("NOT_FOUND", 404);
  return unavailable();
}

function parsePlan(value: unknown, expected: { id?: string; threadId: string; brandId: string }): CampaignPlan {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw unavailable();
  const row = value as Record<string, unknown>;
  const id = row.id;
  const threadId = row.threadId ?? row.thread_id;
  const brandId = row.brandId ?? row.brand_id;
  const campaignId = row.campaignId ?? row.campaign_id;
  const version = row.campaignVersion ?? row.campaign_version;
  const campaignTitle = row.campaignTitle ?? row.campaign_title;
  const planRevision = row.revision;
  const updatedAt = row.updatedAt ?? row.updated_at;
  if (typeof id !== "string" || !id.trim() || threadId !== expected.threadId || brandId !== expected.brandId
    || (expected.id !== undefined && id !== expected.id)
    || typeof campaignId !== "string" || !campaignId.trim()
    || typeof version !== "string" || !CAMPAIGN_VERSION.test(version)
    || typeof campaignTitle !== "string" || !campaignTitle.trim() || campaignTitle.length > 80
    || typeof planRevision !== "number" || !Number.isInteger(planRevision) || planRevision < 1
    || typeof updatedAt !== "string" || !Number.isFinite(Date.parse(updatedAt))
    || !Array.isArray(row.steps)) throw unavailable();
  const steps: CampaignPlanStep[] = row.steps.map(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw unavailable();
    const step = item as Record<string, unknown>;
    if (typeof step.id !== "string" || typeof step.text !== "string" || typeof step.done !== "boolean") throw unavailable();
    return { id: step.id, text: step.text, done: step.done };
  });
  let normalized: CampaignPlanDraft;
  try {
    normalized = normalizeCampaignPlanDraft({ steps });
  } catch {
    throw unavailable();
  }
  return Object.freeze({
    id,
    threadId,
    brandId,
    campaignId,
    campaignVersion: version,
    campaignTitle,
    revision: planRevision,
    steps: Object.freeze(normalized.steps.map(step => Object.freeze({ ...step }))),
    updatedAt: new Date(Date.parse(updatedAt)).toISOString(),
  });
}

function parseLink(value: unknown): StudioCampaignPlanLink {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw unavailable();
  const row = value as Record<string, unknown>;
  if (typeof row.planId !== "string" || !row.planId.trim()
    || typeof row.planRevision !== "number" || !Number.isInteger(row.planRevision) || row.planRevision < 1
    || typeof row.stepId !== "string" || !row.stepId.trim()) throw unavailable();
  return Object.freeze({ planId: row.planId, planRevision: row.planRevision, stepId: row.stepId });
}

function normalizeDraft(input: CampaignPlanDraft): CampaignPlanDraft {
  let normalized: CampaignPlanDraft;
  try {
    normalized = normalizeCampaignPlanDraft(input);
  } catch {
    throw invalid();
  }
  if (normalized.steps.some(step => Array.from(step.id).length > 80)) throw invalid();
  return normalized;
}

/**
 * Inactive mapping for the proposed studio-campaign-plans SQL proposal.
 * No route composes this repository until a protected release is approved.
 * Reads and writes stay scoped to the authenticated actor and expected identities.
 */
export async function readStudioCampaignPlanState(
  client: Pick<SupabaseClient, "from">,
  actor: StudioCampaignPlanActor,
  input: { brandId: string | null; threadId: string },
): Promise<StudioCampaignPlanState> {
  const brand = brandKey(actor, input.brandId);
  const threadId = key(input.threadId);
  const planResult = await client.from(PLAN_TABLE).select(PLAN_FIELDS)
    .eq("workspace_id", actor.workspaceId)
    .eq("creator_id", actor.creatorId)
    .eq("thread_id", threadId)
    .eq("brand_id", brand)
    .maybeSingle();
  if (planResult.error) throw databaseError(planResult.error);
  const plan = planResult.data === null ? null : parsePlan(planResult.data, { threadId, brandId: brand });

  const dismissalResult = await client.from(DISMISSAL_TABLE).select("campaign_version")
    .eq("workspace_id", actor.workspaceId)
    .eq("creator_id", actor.creatorId)
    .eq("thread_id", threadId)
    .order("campaign_version", { ascending: true })
    .limit(50);
  if (dismissalResult.error) throw databaseError(dismissalResult.error);
  const dismissalRows = dismissalResult.data ?? [];
  if (!Array.isArray(dismissalRows)) throw unavailable();
  const dismissedVersions = dismissalRows.map(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw unavailable();
    const version = (item as Record<string, unknown>).campaign_version;
    if (typeof version !== "string" || !CAMPAIGN_VERSION.test(version)) throw unavailable();
    return version;
  });

  const linkResult = await client.from(LINK_TABLE).select("plan_id,plan_revision,step_id")
    .eq("workspace_id", actor.workspaceId)
    .eq("creator_id", actor.creatorId)
    .eq("thread_id", threadId)
    .maybeSingle();
  if (linkResult.error) throw databaseError(linkResult.error);
  let linkedStep: StudioCampaignPlanLink | null = null;
  if (linkResult.data !== null) {
    const row = linkResult.data as Record<string, unknown>;
    if (typeof row.plan_id !== "string" || typeof row.plan_revision !== "number"
      || typeof row.step_id !== "string") throw unavailable();
    linkedStep = parseLink({ planId: row.plan_id, planRevision: row.plan_revision, stepId: row.step_id });
  }
  return Object.freeze({ plan, dismissedVersions: Object.freeze(dismissedVersions), linkedStep });
}

export async function saveStudioCampaignPlan(
  client: Pick<SupabaseClient, "rpc">,
  actor: StudioCampaignPlanActor,
  input: {
    brandId: string | null;
    threadId: string;
    expectedPlanId: string | null;
    expectedRevision: number;
    requestId: string;
    reference: { campaignId: string; campaignVersion: string; campaignTitle: string };
    draft: CampaignPlanDraft;
  },
): Promise<CampaignPlan> {
  const brand = brandKey(actor, input.brandId);
  const threadId = key(input.threadId);
  const expectedRevision = revision(input.expectedRevision);
  if (expectedRevision === 0 ? input.expectedPlanId !== null : input.expectedPlanId === null) throw invalid();
  const planId = expectedRevision === 0 ? null : key(input.expectedPlanId);
  const requestId = key(input.requestId);
  const campaignId = key(input.reference.campaignId);
  const version = campaignVersion(input.reference.campaignVersion);
  const title = cleanText(input.reference.campaignTitle, 80);
  const draft = normalizeDraft(input.draft);
  const { data, error } = await client.rpc("save_studio_campaign_plan", {
    p_workspace: actor.workspaceId,
    p_creator: actor.creatorId,
    p_brand: brand,
    p_thread: threadId,
    p_plan: planId,
    p_revision: expectedRevision,
    p_request: requestId,
    p_campaign: campaignId,
    p_campaign_version: version,
    p_campaign_title: title,
    p_payload: { steps: draft.steps },
  });
  if (error) throw databaseError(error);
  const saved = parsePlan(data, { ...(planId ? { id: planId } : {}), threadId, brandId: brand });
  if (saved.revision !== expectedRevision + 1 || saved.campaignId !== campaignId
    || saved.campaignVersion !== version || saved.campaignTitle !== title) throw unavailable();
  return saved;
}

export async function setStudioCampaignPlanStep(
  client: Pick<SupabaseClient, "rpc">,
  actor: StudioCampaignPlanActor,
  input: {
    brandId: string | null;
    threadId: string;
    expectedPlanId: string;
    expectedRevision: number;
    stepId: string;
    done: boolean;
    requestId: string;
  },
): Promise<CampaignPlan> {
  const brand = brandKey(actor, input.brandId);
  const threadId = key(input.threadId);
  const planId = key(input.expectedPlanId);
  const expectedRevision = revision(input.expectedRevision);
  if (expectedRevision < 1 || typeof input.done !== "boolean") throw invalid();
  const stepId = key(input.stepId, 80);
  const requestId = key(input.requestId);
  const { data, error } = await client.rpc("set_studio_campaign_plan_step", {
    p_workspace: actor.workspaceId,
    p_creator: actor.creatorId,
    p_brand: brand,
    p_thread: threadId,
    p_plan: planId,
    p_revision: expectedRevision,
    p_step: stepId,
    p_done: input.done,
    p_request: requestId,
  });
  if (error) throw databaseError(error);
  const saved = parsePlan(data, { id: planId, threadId, brandId: brand });
  const step = saved.steps.find(candidate => candidate.id === stepId);
  if (saved.revision !== expectedRevision + 1 || !step || step.done !== input.done) throw unavailable();
  return saved;
}

export async function removeStudioCampaignPlan(
  client: Pick<SupabaseClient, "rpc">,
  actor: StudioCampaignPlanActor,
  input: {
    brandId: string | null;
    threadId: string;
    expectedPlanId: string;
    expectedRevision: number;
    requestId: string;
  },
): Promise<{ removed: true }> {
  const brand = brandKey(actor, input.brandId);
  const threadId = key(input.threadId);
  const planId = key(input.expectedPlanId);
  const expectedRevision = revision(input.expectedRevision);
  if (expectedRevision < 1) throw invalid();
  const requestId = key(input.requestId);
  const { data, error } = await client.rpc("remove_studio_campaign_plan", {
    p_workspace: actor.workspaceId,
    p_creator: actor.creatorId,
    p_brand: brand,
    p_thread: threadId,
    p_plan: planId,
    p_revision: expectedRevision,
    p_request: requestId,
  });
  if (error) throw databaseError(error);
  if (!data || typeof data !== "object" || Array.isArray(data) || (data as { removed?: unknown }).removed !== true) {
    throw unavailable();
  }
  return { removed: true };
}

export async function dismissStudioCampaignPlanOffer(
  client: Pick<SupabaseClient, "rpc">,
  actor: StudioCampaignPlanActor,
  input: { threadId: string; campaignVersion: string },
): Promise<{ dismissed: true; campaignVersion: string }> {
  const threadId = key(input.threadId);
  const version = campaignVersion(input.campaignVersion);
  const { data, error } = await client.rpc("dismiss_studio_campaign_plan", {
    p_workspace: actor.workspaceId,
    p_creator: actor.creatorId,
    p_thread: threadId,
    p_campaign_version: version,
  });
  if (error) throw databaseError(error);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw unavailable();
  const result = data as Record<string, unknown>;
  if (result.dismissed !== true || result.campaignVersion !== version) throw unavailable();
  return { dismissed: true, campaignVersion: version };
}

export async function restoreStudioCampaignPlanOffer(
  client: Pick<SupabaseClient, "rpc">,
  actor: StudioCampaignPlanActor,
  input: { threadId: string; campaignVersion: string },
): Promise<{ dismissed: false; campaignVersion: string }> {
  const threadId = key(input.threadId);
  const version = campaignVersion(input.campaignVersion);
  const { data, error } = await client.rpc("restore_studio_campaign_plan_dismissal", {
    p_workspace: actor.workspaceId,
    p_creator: actor.creatorId,
    p_thread: threadId,
    p_campaign_version: version,
  });
  if (error) throw databaseError(error);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw unavailable();
  const result = data as Record<string, unknown>;
  if (result.dismissed !== false || result.campaignVersion !== version) throw unavailable();
  return { dismissed: false, campaignVersion: version };
}

export async function linkStudioCampaignPlanStep(
  client: Pick<SupabaseClient, "rpc">,
  actor: StudioCampaignPlanActor,
  input: { threadId: string; planId: string; planRevision: number; stepId: string },
): Promise<StudioCampaignPlanLink> {
  const threadId = key(input.threadId);
  const planId = key(input.planId);
  const planRevision = revision(input.planRevision);
  if (planRevision < 1) throw invalid();
  const stepId = key(input.stepId, 80);
  const { data, error } = await client.rpc("link_studio_campaign_plan_step", {
    p_workspace: actor.workspaceId,
    p_creator: actor.creatorId,
    p_thread: threadId,
    p_plan: planId,
    p_revision: planRevision,
    p_step: stepId,
  });
  if (error) throw databaseError(error);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw unavailable();
  const result = data as Record<string, unknown>;
  if (result.planId !== planId || result.planRevision !== planRevision || result.stepId !== stepId) throw unavailable();
  return parseLink(result);
}

export async function clearStudioCampaignPlanStepLink(
  client: Pick<SupabaseClient, "rpc">,
  actor: StudioCampaignPlanActor,
  input: { threadId: string },
): Promise<{ cleared: true }> {
  const threadId = key(input.threadId);
  const { data, error } = await client.rpc("clear_studio_campaign_plan_step_link", {
    p_workspace: actor.workspaceId,
    p_creator: actor.creatorId,
    p_thread: threadId,
  });
  if (error) throw databaseError(error);
  if (!data || typeof data !== "object" || Array.isArray(data) || (data as { cleared?: unknown }).cleared !== true) {
    throw unavailable();
  }
  return { cleared: true };
}
