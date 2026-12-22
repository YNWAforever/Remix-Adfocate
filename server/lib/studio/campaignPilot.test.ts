// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  campaignProjectionForTurn,
  createCampaignPilotRuntime,
  createLocalCampaignPilotStore,
  parseCampaignPilotActors,
} from "./campaignPilot.js";

const WORKSPACE = "11111111-1111-4111-8111-111111111111";
const CREATOR = "22222222-2222-4222-8222-222222222222";
const actor = { workspaceId: WORKSPACE, creatorId: CREATOR };
const draft = {
  title: "Weekend brunch",
  objective: "Bring nearby office workers in",
  audience: "Hong Kong office workers",
  channels: ["Instagram"],
  deliverables: ["Caption"],
  keyFacts: ["Opens at 10:00"],
  deadline: "2026-12-20",
};

describe("disabled campaign workspace pilot", () => {
  it("parses exact actor pairs and rejects malformed entries", () => {
    expect(parseCampaignPilotActors(`${WORKSPACE}:${CREATOR}`)?.size).toBe(1);
    expect(parseCampaignPilotActors("")).toBeNull();
    expect(parseCampaignPilotActors(`${WORKSPACE}:${CREATOR},bad`)).toBeNull();
    expect(parseCampaignPilotActors(`${WORKSPACE}:${CREATOR},${WORKSPACE}:${CREATOR}`)).toBeNull();
  });

  it("stays closed in production, without local mode, actors or an injected store", async () => {
    const store = createLocalCampaignPilotStore();
    const base = {
      NODE_ENV: "test",
      STUDIO_CAMPAIGN_PILOT: "local",
      STUDIO_CAMPAIGN_PILOT_ACTORS: `${WORKSPACE}:${CREATOR}`,
    } as NodeJS.ProcessEnv;
    expect(createCampaignPilotRuntime({ ...base, NODE_ENV: "production" }, store).enabled).toBe(false);
    expect(createCampaignPilotRuntime({ ...base, STUDIO_CAMPAIGN_PILOT: "true" }, store).enabled).toBe(false);
    expect(createCampaignPilotRuntime(base).enabled).toBe(false);
    expect(createCampaignPilotRuntime({ ...base, STUDIO_CAMPAIGN_PILOT_ACTORS: "*" }, store).enabled).toBe(false);
    await expect(campaignProjectionForTurn(createCampaignPilotRuntime({ ...base, NODE_ENV: "production" }, store), actor, null)).resolves.toBeNull();
  });

  it("admits only the exact local actor and keeps campaign, plan and step progress in memory", async () => {
    const store = createLocalCampaignPilotStore();
    const runtime = createCampaignPilotRuntime({
      NODE_ENV: "test",
      STUDIO_CAMPAIGN_PILOT: "local",
      STUDIO_CAMPAIGN_PILOT_ACTORS: `${WORKSPACE}:${CREATOR}`,
    }, store);
    expect(runtime.enabled).toBe(true);
    if (!runtime.enabled) return;
    expect(runtime.allows(WORKSPACE.toUpperCase(), CREATOR.toUpperCase())).toBe(true);
    expect(runtime.allows(WORKSPACE, "33333333-3333-4333-8333-333333333333")).toBe(false);

    const saved = await runtime.store.saveCampaign({
      actor, brandId: null, expectedId: null, expectedRevision: 0, requestId: crypto.randomUUID(), draft,
    });
    expect(saved.campaign.revision).toBe(1);
    expect(saved.campaign.title).toBe("Weekend brunch");
    const planned = await runtime.store.savePlan({
      actor,
      brandId: null,
      expectedCampaignId: saved.campaign.id,
      expectedCampaignVersion: saved.campaign.contextVersion,
      expectedPlanRevision: 0,
      requestId: crypto.randomUUID(),
      draft: { steps: [{ id: "caption", text: "Draft the caption", done: false }] },
    });
    const linked = await runtime.store.linkStep({
      actor,
      brandId: null,
      planId: planned.plan!.id,
      planRevision: planned.plan!.revision,
      stepId: "caption",
      requestId: crypto.randomUUID(),
    });
    expect(linked.linkedStep?.stepId).toBe("caption");
    const done = await runtime.store.toggleStep({
      actor,
      brandId: null,
      expectedPlanId: planned.plan!.id,
      expectedPlanRevision: linked.plan!.revision,
      stepId: "caption",
      done: true,
      requestId: crypto.randomUUID(),
    });
    expect(done.plan?.steps[0]?.done).toBe(true);
    expect(done.linkedStep).toBeNull();
    const projection = await runtime.store.project(actor, null);
    expect(projection).toMatchObject({
      campaign: { title: "Weekend brunch", keyFacts: ["Opens at 10:00"] },
      campaignVersion: done.campaign.contextVersion,
      planRevision: done.plan?.revision,
      linkedStep: null,
    });
    expect(JSON.stringify(projection)).not.toContain(done.campaign.id);
    await expect(campaignProjectionForTurn(runtime, actor, null)).resolves.toEqual(projection);
    await expect(campaignProjectionForTurn(runtime, { ...actor, creatorId: "33333333-3333-4333-8333-333333333333" }, null)).resolves.toBeNull();
    const latest = await runtime.store.read(actor, null);
    await expect(runtime.store.saveCampaign({
      actor, brandId: null, expectedId: latest!.campaign.id, expectedRevision: latest!.campaign.revision - 1, requestId: crypto.randomUUID(), draft,
    })).rejects.toMatchObject({ code: "STALE_CAMPAIGN_CONTEXT", status: 409 });
  });
});
