// @vitest-environment node
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { Env } from "../app.js";
import { createCampaignPilotRuntime, createLocalCampaignPilotStore } from "../lib/studio/campaignPilot.js";
import { createStudioCampaignPilotRoutes } from "../routes/studioCampaignPilot.js";

const WORKSPACE = "11111111-1111-4111-8111-111111111111";
const CREATOR = "22222222-2222-4222-8222-222222222222";
const THREAD = "33333333-3333-4333-8333-333333333333";

function appFor(runtime: ReturnType<typeof createCampaignPilotRuntime> | null = null) {
  return new Hono<Env>()
    .use("*", async (c, next) => {
      c.set("userId", CREATOR);
      c.set("workspaceId", WORKSPACE);
      c.set("jwt", "test");
      await next();
    })
    .route("/studio", createStudioCampaignPilotRoutes(runtime));
}

describe("campaign pilot route", () => {
  it("stays unavailable when production composition passes no runtime", async () => {
    const response = await appFor(null).request(`/studio/threads/${THREAD}/campaign-pilot`);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ code: "campaign_pilot_disabled" });
  });

  it("rejects an actor outside the explicit local allowlist", async () => {
    const runtime = createCampaignPilotRuntime({
      NODE_ENV: "test",
      STUDIO_CAMPAIGN_PILOT: "local",
      STUDIO_CAMPAIGN_PILOT_ACTORS: "44444444-4444-4444-8444-444444444444:55555555-5555-4555-8555-555555555555",
    }, createLocalCampaignPilotStore());
    const response = await appFor(runtime).request(`/studio/threads/${THREAD}/campaign-pilot`);
    expect(response.status).toBe(404);
  });
});
