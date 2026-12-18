import { Hono, type Context } from "hono";
import type { Env } from "../app.js";
import type { CampaignPlanPreviewRuntime } from "../lib/studio/campaignPlanPreview.js";
import type { CampaignPlanDraft } from "../../src/lib/studio/campaignPlan.js";
import { StudioCampaignPlanPersistenceError } from "../lib/studio/campaignPlanPersistence.js";
import {
  clearStudioThreadCampaignPlanStepLink,
  dismissStudioThreadCampaignPlanOffer,
  linkStudioThreadCampaignPlanStep,
  readStudioThreadCampaignPlanState,
  removeStudioThreadCampaignPlan,
  restoreStudioThreadCampaignPlanOffer,
  saveStudioThreadCampaignPlan,
  setStudioThreadCampaignPlanStep,
} from "../lib/studio/campaignPlanService.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function disabled(c: Context<Env>) {
  return c.json({ code: "campaign_plan_preview_disabled" }, 404);
}

function invalid(c: Context<Env>) {
  return c.json({ code: "INVALID_CAMPAIGN_PLAN" }, 400);
}

function failure(c: Context<Env>, error: unknown) {
  if (error instanceof StudioCampaignPlanPersistenceError) {
    return c.json({ code: error.code }, error.status as 400);
  }
  return c.json({ code: "CAMPAIGN_PLAN_UNAVAILABLE" }, 503);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function requestIdOf(body: Record<string, unknown>): string | null {
  return typeof body.requestId === "string" && UUID.test(body.requestId) ? body.requestId : null;
}

/**
 * Host-injected internal preview only. No production entrypoint composes this runtime.
 * The actor always comes from workspaceAuth; the brand comes from the owned Studio thread.
 */
export function createStudioCampaignPlanPreviewRoutes(runtime: CampaignPlanPreviewRuntime | null = null) {
  const routes = new Hono<Env>();
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    if (!runtime || !runtime.allows(c.get("workspaceId"), c.get("userId"))) return disabled(c);
    await next();
  });

  routes.get("/campaign-plan-preview/threads/:threadId", async c => {
    if (!runtime) return disabled(c);
    const threadId = c.req.param("threadId");
    if (!UUID.test(threadId)) return invalid(c);
    const actor = { workspaceId: c.get("workspaceId"), creatorId: c.get("userId") };
    try {
      return c.json(await readStudioThreadCampaignPlanState(runtime.client, actor, threadId));
    } catch (error) {
      return failure(c, error);
    }
  });

  routes.post("/campaign-plan-preview/threads/:threadId/commands", async c => {
    if (!runtime) return disabled(c);
    const threadId = c.req.param("threadId");
    if (!UUID.test(threadId)) return invalid(c);
    const body = await c.req.json().catch(() => null) as unknown;
    if (!isRecord(body) || typeof body.action !== "string") return invalid(c);
    const actor = { workspaceId: c.get("workspaceId"), creatorId: c.get("userId") };
    const requestId = requestIdOf(body);
    try {
      if (body.action === "save_plan") {
        const reference = body.reference;
        if (!requestId || (body.expectedPlanId !== null && typeof body.expectedPlanId !== "string")
          || !isRevision(body.expectedRevision) || !isRecord(reference) || !isRecord(body.draft)
          || typeof reference.campaignId !== "string" || typeof reference.campaignVersion !== "string"
          || typeof reference.campaignTitle !== "string") return invalid(c);
        const plan = await saveStudioThreadCampaignPlan(runtime.client, actor, {
          threadId,
          expectedPlanId: body.expectedPlanId,
          expectedRevision: body.expectedRevision,
          requestId,
          reference: {
            campaignId: reference.campaignId,
            campaignVersion: reference.campaignVersion,
            campaignTitle: reference.campaignTitle,
          },
          draft: body.draft as CampaignPlanDraft,
        });
        return c.json(plan);
      }
      if (body.action === "toggle_step") {
        if (!requestId || typeof body.expectedPlanId !== "string" || !isRevision(body.expectedRevision)
          || typeof body.stepId !== "string" || typeof body.done !== "boolean") return invalid(c);
        const plan = await setStudioThreadCampaignPlanStep(runtime.client, actor, {
          threadId,
          expectedPlanId: body.expectedPlanId,
          expectedRevision: body.expectedRevision,
          stepId: body.stepId,
          done: body.done,
          requestId,
        });
        return c.json(plan);
      }
      if (body.action === "remove_plan") {
        if (!requestId || typeof body.expectedPlanId !== "string" || !isRevision(body.expectedRevision)) return invalid(c);
        return c.json(await removeStudioThreadCampaignPlan(runtime.client, actor, {
          threadId,
          expectedPlanId: body.expectedPlanId,
          expectedRevision: body.expectedRevision,
          requestId,
        }));
      }
      if (body.action === "dismiss_offer") {
        if (typeof body.campaignVersion !== "string") return invalid(c);
        return c.json(await dismissStudioThreadCampaignPlanOffer(runtime.client, actor, {
          threadId,
          campaignVersion: body.campaignVersion,
        }));
      }
      if (body.action === "restore_offer") {
        if (typeof body.campaignVersion !== "string") return invalid(c);
        return c.json(await restoreStudioThreadCampaignPlanOffer(runtime.client, actor, {
          threadId,
          campaignVersion: body.campaignVersion,
        }));
      }
      if (body.action === "link_step") {
        if (typeof body.planId !== "string" || !isRevision(body.planRevision) || typeof body.stepId !== "string") return invalid(c);
        return c.json(await linkStudioThreadCampaignPlanStep(runtime.client, actor, {
          threadId,
          planId: body.planId,
          planRevision: body.planRevision,
          stepId: body.stepId,
        }));
      }
      if (body.action === "clear_link") {
        return c.json(await clearStudioThreadCampaignPlanStepLink(runtime.client, actor, { threadId }));
      }
      return invalid(c);
    } catch (error) {
      return failure(c, error);
    }
  });

  return routes;
}
