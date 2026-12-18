import { Hono } from "hono";
import type { Env } from "../app.js";
import { CampaignPilotError, type CampaignPilotRuntime } from "../lib/studio/campaignPilot.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function disabled(c: { json: (body: unknown, status: number) => Response }) {
  return c.json({ code: "campaign_pilot_disabled" }, 404);
}

function fail(error: unknown) {
  if (error instanceof CampaignPilotError) return { code: error.code, status: error.status };
  return { code: "CAMPAIGN_CONTEXT_UNAVAILABLE", status: 503 };
}

/**
 * Authenticated local rehearsal only. The default runtime is closed, and this route
 * never creates a store, provider or database client on its own.
 */
export function createStudioCampaignPilotRoutes(runtime: CampaignPilotRuntime | null = null) {
  const routes = new Hono<Env>();
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    if (!runtime?.enabled || !runtime.allows(c.get("workspaceId"), c.get("userId"))) return disabled(c);
    await next();
  });

  routes.get("/threads/:threadId/campaign-pilot", async c => {
    if (!runtime?.enabled) return disabled(c);
    const brandId = c.req.query("brandId") ?? null;
    try {
      const record = await runtime.store.read({ workspaceId: c.get("workspaceId"), creatorId: c.get("userId") }, brandId);
      return c.json({ campaign: record?.campaign ?? null, plan: record?.plan ?? null, linkedStep: record?.linkedStep ?? null });
    } catch (error) {
      const result = fail(error);
      return c.json({ code: result.code }, result.status as 400);
    }
  });

  routes.post("/threads/:threadId/campaign-pilot/commands", async c => {
    if (!runtime?.enabled) return disabled(c);
    const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || !uuid.test(String(body.requestId ?? "")) || typeof body.action !== "string") {
      return c.json({ code: "INVALID_CAMPAIGN_CONTEXT" }, 400);
    }
    const actor = { workspaceId: c.get("workspaceId"), creatorId: c.get("userId") };
    const brandId = typeof body.brandId === "string" ? body.brandId : null;
    try {
      if (body.action === "save_campaign") {
        const record = await runtime.store.saveCampaign({
          actor,
          brandId,
          expectedId: typeof body.expectedId === "string" ? body.expectedId : null,
          expectedRevision: Number(body.expectedRevision),
          requestId: String(body.requestId),
          draft: body.draft as never,
        });
        return c.json(record);
      }
      return c.json({ code: "INVALID_CAMPAIGN_CONTEXT" }, 400);
    } catch (error) {
      const result = fail(error);
      return c.json({ code: result.code }, result.status as 400);
    }
  });

  return routes;
}
