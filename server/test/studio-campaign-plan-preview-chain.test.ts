// @vitest-environment node
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { expect, it } from "vitest";
import type { Env } from "../app.js";
import { createCampaignPlanPreviewRuntime } from "../lib/studio/campaignPlanPreview.js";
import { createStudioCampaignPlanPreviewRoutes } from "../routes/studioCampaignPlanPreview.js";
import {
  createCampaignPlanPreviewClient,
  type CampaignPlanPreviewRequest,
} from "../../src/lib/studio/campaignPlanPreviewClient.js";
import { actor, fixture, ws } from "./helpers/integrations-fixture.js";
import { supabaseAdapter } from "./helpers/campaignPlanSupabaseAdapter.js";

const brandProposalPath = "supabase/proposals/studio-brand-profiles/20261213001000_studio_brand_profiles.sql";
const contextProposalPath = "supabase/proposals/studio-campaign-contexts/20261217001000_studio_campaign_contexts.sql";
const planProposalPath = "supabase/proposals/studio-campaign-plans/20261218001000_studio_campaign_plans.sql";
const version1 = "campaign:creator-studio:1111111111111111";
const draft = {
  title: "Weekend brunch",
  objective: "Bring nearby office workers in",
  audience: "Hong Kong office workers",
  channels: ["Instagram"],
  deliverables: ["Caption", "Shot list"],
  keyFacts: ["Opens at 10:00"],
  deadline: "2026-12-20",
};
const rawSteps = {
  steps: [
    { id: " caption ", text: " Draft   the caption ", done: false },
    { id: "shot-list", text: "Create the shot list", done: false },
  ],
};
const normalizedSteps = [
  { id: "caption", text: "Draft the caption", done: false },
  { id: "shot-list", text: "Create the shot list", done: false },
];

function requestFor(app: Hono<Env>): CampaignPlanPreviewRequest {
  return async <T,>(path: string, init?: RequestInit) => {
    const response = await app.request(path, init);
    if (!response.ok) {
      const body = await response.json().catch(() => ({})) as { code?: string; error?: string };
      throw Object.assign(new Error(body.error ?? response.statusText), {
        status: response.status,
        code: body.code ?? "error",
      });
    }
    return response.json() as Promise<T>;
  };
}

it("drives the guarded preview from the browser adapter through the real routes to proposed SQL", async () => {
  const { db } = await fixture();
  try {
    await db.exec(await readFile(brandProposalPath, "utf8"));
    await db.exec(await readFile(contextProposalPath, "utf8"));
    await db.exec(await readFile(planProposalPath, "utf8"));
    const databaseClient = supabaseAdapter(db);
    const runtime = createCampaignPlanPreviewRuntime({
      VERCEL_ENV: "preview",
      STUDIO_CAMPAIGN_PLAN_PREVIEW: "true",
      STUDIO_CAMPAIGN_PLAN_PREVIEW_ACTORS: `${ws}:${actor}`,
    } as NodeJS.ProcessEnv, databaseClient);
    if (!runtime) throw new Error("preview runtime did not open");

    const brand = randomUUID();
    await db.query("select public.save_studio_brand($1, $2, $3, 0, $4)", [ws, actor, brand, JSON.stringify({ name: "Island Coffee" })]);
    const campaign = (await db.query<{ result: { id: string } }>(
      "select public.save_studio_campaign_context($1, $2, $3, $4, $5, $6, $7) result",
      [ws, actor, brand, null, 0, randomUUID(), JSON.stringify(draft)],
    )).rows[0].result;
    const thread = randomUUID();
    const conversation = randomUUID();
    await db.query("insert into public.assistant_conversations(id, creator_id, workspace) values($1, $2, $3)", [conversation, actor, ws]);
    await db.query(
      "insert into public.studio_threads(id, workspace_id, creator_id, title, topic, conversation_id, brand_id) values($1, $2, $3, $4, $5, $6, $7)",
      [thread, ws, actor, "Weekend plan", "creation", conversation, brand],
    );

    const authenticated = (userId: string) => new Hono<Env>()
      .use("*", async (c, next) => {
        c.set("userId", userId);
        c.set("workspaceId", ws);
        c.set("jwt", "test");
        await next();
      })
      .route("/studio", createStudioCampaignPlanPreviewRoutes(runtime));
    const browser = createCampaignPlanPreviewClient(requestFor(authenticated(actor)));

    await expect(browser.read(thread)).resolves.toEqual({ plan: null, dismissedVersions: [], linkedStep: null });
    const created = await browser.save({
      threadId: thread,
      expectedPlanId: null,
      expectedRevision: 0,
      requestId: randomUUID(),
      reference: { campaignId: campaign.id, campaignVersion: version1, campaignTitle: "Weekend brunch" },
      draft: rawSteps,
    });
    expect(created).toMatchObject({
      threadId: thread, brandId: brand, campaignId: campaign.id, campaignVersion: version1,
      campaignTitle: "Weekend brunch", revision: 1, steps: normalizedSteps,
    });
    expect(await browser.read(thread)).toEqual({ plan: created, dismissedVersions: [], linkedStep: null });

    const updated = await browser.save({
      threadId: thread,
      expectedPlanId: created.id,
      expectedRevision: 1,
      requestId: randomUUID(),
      reference: { campaignId: campaign.id, campaignVersion: version1, campaignTitle: "Weekend brunch" },
      draft: { steps: [...created.steps, { id: "review", text: "Check the facts before sharing", done: false }] },
    });
    expect(updated).toMatchObject({ id: created.id, revision: 2 });

    const linked = await browser.linkStep({ threadId: thread, planId: updated.id, planRevision: 2, stepId: "caption" });
    expect(linked).toEqual({ planId: updated.id, planRevision: 2, stepId: "caption" });
    expect((await browser.read(thread)).linkedStep).toEqual(linked);

    const toggled = await browser.toggleStep({
      threadId: thread, expectedPlanId: updated.id, expectedRevision: 2, stepId: "caption", done: true, requestId: randomUUID(),
    });
    expect(toggled).toMatchObject({ id: updated.id, revision: 3 });
    expect(toggled.steps[0].done).toBe(true);
    expect((await browser.read(thread)).linkedStep).toBeNull();
    await expect(browser.linkStep({ threadId: thread, planId: updated.id, planRevision: 2, stepId: "shot-list" }))
      .rejects.toMatchObject({ status: 409, code: "STALE_CAMPAIGN_PLAN" });

    await expect(browser.dismissOffer({ threadId: thread, campaignVersion: version1 }))
      .resolves.toEqual({ dismissed: true, campaignVersion: version1 });
    expect((await browser.read(thread)).dismissedVersions).toEqual([version1]);
    await expect(browser.restoreOffer({ threadId: thread, campaignVersion: version1 }))
      .resolves.toEqual({ dismissed: false, campaignVersion: version1 });
    expect((await browser.read(thread)).dismissedVersions).toEqual([]);

    await expect(browser.save({
      threadId: thread,
      expectedPlanId: updated.id,
      expectedRevision: 2,
      requestId: randomUUID(),
      reference: { campaignId: campaign.id, campaignVersion: version1, campaignTitle: "Weekend brunch" },
      draft: { steps: normalizedSteps },
    })).rejects.toMatchObject({ status: 409, code: "STALE_CAMPAIGN_PLAN" });
    await expect(browser.removePlan({ threadId: thread, expectedPlanId: updated.id, expectedRevision: 3, requestId: randomUUID() }))
      .resolves.toEqual({ removed: true });
    await expect(browser.read(thread)).resolves.toEqual({ plan: null, dismissedVersions: [], linkedStep: null });

    const otherActor = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    const denied = createCampaignPlanPreviewClient(requestFor(authenticated(otherActor)));
    await expect(denied.read(thread)).rejects.toMatchObject({ status: 404, code: "campaign_plan_preview_disabled" });
    await expect(browser.read(randomUUID())).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  } finally {
    await db.close();
  }
}, 60000);
