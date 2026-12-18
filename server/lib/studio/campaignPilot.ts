import { CREATOR_STUDIO_PLAN_SCOPE } from "../../../src/lib/planning/contracts.js";
import {
  createCampaignContext,
  normalizeCampaignDraft,
  projectCampaignContextForPlanner,
  type CampaignContext,
  type CampaignContextDraft,
  type CampaignContextProjection,
} from "../../../src/lib/planning/campaignContext.js";
import {
  campaignPlanIssue,
  normalizeCampaignPlanDraft,
  type CampaignPlan,
  type CampaignPlanDraft,
  type CampaignPlanStep,
} from "../../../src/lib/studio/campaignPlan.js";

const ACTOR_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CampaignPilotActor = Readonly<{
  workspaceId: string;
  creatorId: string;
}>;

export type CampaignPilotRecord = Readonly<{
  campaign: CampaignContext;
  plan: CampaignPlan | null;
  dismissedCampaignVersion: string | null;
  linkedStep: Readonly<{ planId: string; planRevision: number; stepId: string }> | null;
}>;

export type CampaignPilotProjection = Readonly<{
  campaign: CampaignContextProjection;
  campaignVersion: string;
  planRevision: number | null;
  linkedStep: Readonly<{ id: string; text: string }> | null;
}>;

export type CampaignPilotStore = {
  read(actor: CampaignPilotActor, brandId: string | null): Promise<CampaignPilotRecord | null>;
  saveCampaign(input: {
    actor: CampaignPilotActor;
    brandId: string | null;
    expectedId: string | null;
    expectedRevision: number;
    requestId: string;
    draft: CampaignContextDraft;
  }): Promise<CampaignPilotRecord>;
  savePlan(input: {
    actor: CampaignPilotActor;
    brandId: string | null;
    expectedCampaignId: string;
    expectedCampaignVersion: string;
    expectedPlanRevision: number;
    requestId: string;
    draft: CampaignPlanDraft;
  }): Promise<CampaignPilotRecord>;
  toggleStep(input: {
    actor: CampaignPilotActor;
    brandId: string | null;
    expectedPlanId: string;
    expectedPlanRevision: number;
    stepId: string;
    done: boolean;
    requestId: string;
  }): Promise<CampaignPilotRecord>;
  dismiss(input: {
    actor: CampaignPilotActor;
    brandId: string | null;
    campaignVersion: string;
    requestId: string;
  }): Promise<CampaignPilotRecord>;
  linkStep(input: {
    actor: CampaignPilotActor;
    brandId: string | null;
    planId: string;
    planRevision: number;
    stepId: string;
    requestId: string;
  }): Promise<CampaignPilotRecord>;
  clearLink(input: {
    actor: CampaignPilotActor;
    brandId: string | null;
    requestId: string;
  }): Promise<CampaignPilotRecord>;
  project(actor: CampaignPilotActor, brandId: string | null): Promise<CampaignPilotProjection | null>;
};

export class CampaignPilotError extends Error {
  constructor(public readonly code: string, public readonly status: number, message = code) {
    super(message);
    this.name = "CampaignPilotError";
  }
}

export type CampaignPilotRuntime = Readonly<{
  enabled: false;
  allows: (workspaceId: string, creatorId: string) => false;
  store: null;
}> | Readonly<{
  enabled: true;
  allows: (workspaceId: string, creatorId: string) => boolean;
  store: CampaignPilotStore;
}>;

function actorKey(workspaceId: string, creatorId: string): string {
  return `${workspaceId.trim().toLowerCase()}:${creatorId.trim().toLowerCase()}`;
}

/** Allowlist format is comma-separated workspaceUuid:creatorUuid pairs. Any bad pair closes the gate. */
export function parseCampaignPilotActors(raw: string | undefined): ReadonlySet<string> | null {
  if (!raw?.trim()) return null;
  const entries = raw.split(",").map(value => value.trim()).filter(Boolean);
  if (!entries.length || entries.length > 100) return null;
  const allowed = new Set<string>();
  for (const entry of entries) {
    const parts = entry.split(":").map(value => value.trim());
    if (parts.length !== 2 || !ACTOR_UUID.test(parts[0]) || !ACTOR_UUID.test(parts[1])) return null;
    const key = actorKey(parts[0], parts[1]);
    if (allowed.has(key)) return null;
    allowed.add(key);
  }
  return allowed;
}

function personalBrand(actor: CampaignPilotActor, brandId: string | null): string {
  if (brandId === null) return actor.creatorId;
  if (!brandId.trim()) throw new CampaignPilotError("INVALID_CAMPAIGN_CONTEXT", 400);
  return brandId;
}

function newId(): string {
  return crypto.randomUUID();
}

function campaignFrom(input: {
  id: string;
  revision: number;
  updatedAt: string;
  draft: CampaignContextDraft;
}): CampaignContext {
  try {
    return createCampaignContext({
      scope: CREATOR_STUDIO_PLAN_SCOPE,
      id: input.id,
      revision: input.revision,
      updatedAt: input.updatedAt,
      ...normalizeCampaignDraft(input.draft),
    });
  } catch {
    throw new CampaignPilotError("INVALID_CAMPAIGN_CONTEXT", 400);
  }
}

function planFrom(input: {
  id: string;
  threadId: string;
  brandId: string | null;
  campaign: CampaignContext;
  revision: number;
  updatedAt: string;
  draft: CampaignPlanDraft;
}): CampaignPlan {
  if (campaignPlanIssue(input.draft)) throw new CampaignPilotError("INVALID_CAMPAIGN_PLAN", 400);
  const draft = normalizeCampaignPlanDraft(input.draft);
  return {
    id: input.id,
    threadId: input.threadId,
    brandId: input.brandId,
    campaignId: input.campaign.id,
    campaignVersion: input.campaign.contextVersion,
    campaignTitle: input.campaign.title,
    revision: input.revision,
    steps: draft.steps,
    updatedAt: input.updatedAt,
  };
}

function unfinished(plan: CampaignPlan, stepId: string): CampaignPlanStep | undefined {
  return plan.steps.find(step => step.id === stepId && !step.done);
}

/**
 * Local, process-memory rehearsal for one creator and one brand.
 * It has no database, network, provider or shared persistence.
 */
export function createLocalCampaignPilotStore(): CampaignPilotStore {
  const rows = new Map<string, CampaignPilotRecord>();
  const requests = new Map<string, string>();

  function key(actor: CampaignPilotActor, brandId: string | null): string {
    return JSON.stringify([actor.workspaceId, actor.creatorId, personalBrand(actor, brandId)]);
  }

  function claim(actor: CampaignPilotActor, requestId: string, fingerprint: string): void {
    const requestKey = JSON.stringify([actor.workspaceId, actor.creatorId, requestId]);
    const previous = requests.get(requestKey);
    if (previous && previous !== fingerprint) throw new CampaignPilotError("CAMPAIGN_REQUEST_MISMATCH", 409);
    if (previous) throw new CampaignPilotError("STALE_CAMPAIGN_CONTEXT", 409);
    requests.set(requestKey, fingerprint);
  }

  return {
    async read(actor, brandId) {
      return rows.get(key(actor, brandId)) ?? null;
    },
    async saveCampaign(input) {
      const current = rows.get(key(input.actor, input.brandId)) ?? null;
      const fingerprint = JSON.stringify(["campaign", input.expectedId, input.expectedRevision, normalizeCampaignDraft(input.draft)]);
      if (input.expectedRevision === 0) {
        if (input.expectedId !== null || current) throw new CampaignPilotError("STALE_CAMPAIGN_CONTEXT", 409);
        const campaign = campaignFrom({ id: newId(), revision: 1, updatedAt: new Date().toISOString(), draft: input.draft });
        const record: CampaignPilotRecord = { campaign, plan: null, dismissedCampaignVersion: null, linkedStep: null };
        claim(input.actor, input.requestId, fingerprint);
        rows.set(key(input.actor, input.brandId), record);
        return record;
      }
      if (!current || current.campaign.id !== input.expectedId || current.campaign.revision !== input.expectedRevision) {
        throw new CampaignPilotError("STALE_CAMPAIGN_CONTEXT", 409);
      }
      const campaign = campaignFrom({
        id: current.campaign.id,
        revision: current.campaign.revision + 1,
        updatedAt: new Date().toISOString(),
        draft: input.draft,
      });
      const record: CampaignPilotRecord = {
        campaign,
        plan: current.plan,
        dismissedCampaignVersion: current.dismissedCampaignVersion,
        linkedStep: current.linkedStep,
      };
      claim(input.actor, input.requestId, fingerprint);
      rows.set(key(input.actor, input.brandId), record);
      return record;
    },
    async savePlan(input) {
      const current = rows.get(key(input.actor, input.brandId));
      if (!current || current.campaign.id !== input.expectedCampaignId || current.campaign.contextVersion !== input.expectedCampaignVersion) {
        throw new CampaignPilotError("STALE_CAMPAIGN_CONTEXT", 409);
      }
      const expected = current.plan?.revision ?? 0;
      if (expected !== input.expectedPlanRevision) throw new CampaignPilotError("STALE_CAMPAIGN_PLAN", 409);
      const plan = planFrom({
        id: current.plan?.id ?? newId(),
        threadId: current.plan?.threadId ?? "local-rehearsal",
        brandId: input.brandId,
        campaign: current.campaign,
        revision: expected + 1,
        updatedAt: new Date().toISOString(),
        draft: input.draft,
      });
      const record: CampaignPilotRecord = {
        ...current,
        plan,
        dismissedCampaignVersion: null,
        linkedStep: current.linkedStep?.planId === plan.id ? current.linkedStep : null,
      };
      claim(input.actor, input.requestId, JSON.stringify(["plan", input.expectedPlanRevision, plan.steps]));
      rows.set(key(input.actor, input.brandId), record);
      return record;
    },
    async toggleStep(input) {
      const current = rows.get(key(input.actor, input.brandId));
      if (!current?.plan || current.plan.id !== input.expectedPlanId || current.plan.revision !== input.expectedPlanRevision) {
        throw new CampaignPilotError("STALE_CAMPAIGN_PLAN", 409);
      }
      if (!current.plan.steps.some(step => step.id === input.stepId)) throw new CampaignPilotError("INVALID_CAMPAIGN_PLAN", 400);
      const plan: CampaignPlan = {
        ...current.plan,
        revision: current.plan.revision + 1,
        updatedAt: new Date().toISOString(),
        steps: current.plan.steps.map(step => step.id === input.stepId ? { ...step, done: input.done } : step),
      };
      const linked = current.linkedStep?.planId === plan.id && current.linkedStep.stepId === input.stepId && input.done
        ? null : current.linkedStep;
      const record = { ...current, plan, linkedStep: linked };
      claim(input.actor, input.requestId, JSON.stringify(["toggle", input.expectedPlanRevision, input.stepId, input.done]));
      rows.set(key(input.actor, input.brandId), record);
      return record;
    },
    async dismiss(input) {
      const current = rows.get(key(input.actor, input.brandId));
      if (!current || current.campaign.contextVersion !== input.campaignVersion) throw new CampaignPilotError("STALE_CAMPAIGN_CONTEXT", 409);
      const record = { ...current, dismissedCampaignVersion: input.campaignVersion };
      claim(input.actor, input.requestId, JSON.stringify(["dismiss", input.campaignVersion]));
      rows.set(key(input.actor, input.brandId), record);
      return record;
    },
    async linkStep(input) {
      const current = rows.get(key(input.actor, input.brandId));
      if (!current?.plan || current.plan.id !== input.planId || current.plan.revision !== input.planRevision) {
        throw new CampaignPilotError("STALE_CAMPAIGN_PLAN", 409);
      }
      if (!unfinished(current.plan, input.stepId)) throw new CampaignPilotError("INVALID_CAMPAIGN_PLAN", 400);
      const record = { ...current, linkedStep: { planId: input.planId, planRevision: input.planRevision, stepId: input.stepId } };
      claim(input.actor, input.requestId, JSON.stringify(["link", input.planId, input.planRevision, input.stepId]));
      rows.set(key(input.actor, input.brandId), record);
      return record;
    },
    async clearLink(input) {
      const current = rows.get(key(input.actor, input.brandId));
      if (!current) throw new CampaignPilotError("NOT_FOUND", 404);
      const record = { ...current, linkedStep: null };
      claim(input.actor, input.requestId, JSON.stringify(["clear-link"]));
      rows.set(key(input.actor, input.brandId), record);
      return record;
    },
    async project(actor, brandId) {
      const current = rows.get(key(actor, brandId));
      if (!current) return null;
      const linked = current.plan && current.linkedStep && current.linkedStep.planId === current.plan.id
        && current.linkedStep.planRevision === current.plan.revision
        ? current.plan.steps.find(step => step.id === current.linkedStep?.stepId && !step.done)
        : null;
      return {
        campaign: projectCampaignContextForPlanner(current.campaign),
        campaignVersion: current.campaign.contextVersion,
        planRevision: current.plan?.revision ?? null,
        linkedStep: linked ? { id: linked.id, text: linked.text } : null,
      };
    },
  };
}

/**
 * The campaign workspace pilot stays closed unless a local rehearsal explicitly injects a store.
 * Production entrypoints never call this with a store. The module creates no provider and no database client.
 */
export function createCampaignPilotRuntime(
  env: NodeJS.ProcessEnv = process.env,
  store?: CampaignPilotStore,
): CampaignPilotRuntime {
  const allowed = parseCampaignPilotActors(env.STUDIO_CAMPAIGN_PILOT_ACTORS);
  const requested = env.STUDIO_CAMPAIGN_PILOT === "local" && env.NODE_ENV !== "production" && Boolean(store) && Boolean(allowed);
  if (!requested || !store || !allowed) {
    return Object.freeze({ enabled: false, allows: () => false, store: null });
  }
  return Object.freeze({
    enabled: true,
    store,
    allows(workspaceId: string, creatorId: string) {
      return Boolean(workspaceId && creatorId && allowed.has(actorKey(workspaceId, creatorId)));
    },
  });
}

/** Returns the bounded rehearsal projection only for an admitted local actor. */
export async function campaignProjectionForTurn(
  runtime: CampaignPilotRuntime | null | undefined,
  actor: CampaignPilotActor,
  brandId: string | null | undefined,
): Promise<CampaignPilotProjection | null> {
  if (!runtime?.enabled || !runtime.allows(actor.workspaceId, actor.creatorId)) return null;
  return runtime.store.project(actor, brandId ?? null);
}
