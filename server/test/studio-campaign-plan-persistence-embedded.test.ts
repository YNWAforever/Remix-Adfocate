// @vitest-environment node
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { actor, colleague, fixture, ws } from "./helpers/integrations-fixture.js";
import { supabaseAdapter } from "./helpers/campaignPlanSupabaseAdapter.js";
import {
  clearStudioCampaignPlanStepLink,
  dismissStudioCampaignPlanOffer,
  linkStudioCampaignPlanStep,
  readStudioCampaignPlanState,
  removeStudioCampaignPlan,
  restoreStudioCampaignPlanOffer,
  saveStudioCampaignPlan,
  setStudioCampaignPlanStep,
} from "../lib/studio/campaignPlanPersistence.js";

const brandProposalPath = "supabase/proposals/studio-brand-profiles/20261213001000_studio_brand_profiles.sql";
const contextProposalPath = "supabase/proposals/studio-campaign-contexts/20261217001000_studio_campaign_contexts.sql";
const planProposalPath = "supabase/proposals/studio-campaign-plans/20261218001000_studio_campaign_plans.sql";
const version1 = "campaign:creator-studio:1111111111111111";
const version2 = "campaign:creator-studio:2222222222222222";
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
const normalizedSteps = {
  steps: [
    { id: "caption", text: "Draft the caption", done: false },
    { id: "shot-list", text: "Create the shot list", done: false },
  ],
};

it("runs the inactive plan repository against the proposed SQL end to end", async () => {
  const { db } = await fixture();
  try {
    await db.exec(await readFile(brandProposalPath, "utf8"));
    await db.exec(await readFile(contextProposalPath, "utf8"));
    await db.exec(await readFile(planProposalPath, "utf8"));
    const client = supabaseAdapter(db);
    const currentActor = { workspaceId: ws, creatorId: actor };

    const brand = randomUUID();
    await db.query("select public.save_studio_brand($1, $2, $3, 0, $4)", [ws, actor, brand, JSON.stringify({ name: "Island Coffee" })]);
    const campaign = (await db.query<{ result: { id: string; revision: number } }>(
      "select public.save_studio_campaign_context($1, $2, $3, $4, $5, $6, $7) result",
      [ws, actor, brand, null, 0, randomUUID(), JSON.stringify(draft)],
    )).rows[0].result;
    const makeThread = async (brandId: string | null, title: string) => {
      const id = randomUUID();
      const conversation = randomUUID();
      await db.query("insert into public.assistant_conversations(id, creator_id, workspace) values($1, $2, $3)", [conversation, actor, ws]);
      await db.query(
        "insert into public.studio_threads(id, workspace_id, creator_id, title, topic, conversation_id, brand_id) values($1, $2, $3, $4, $5, $6, $7)",
        [id, ws, actor, title, "creation", conversation, brandId],
      );
      return id;
    };
    const thread = await makeThread(brand, "Weekend plan");

    await expect(readStudioCampaignPlanState(client, currentActor, { brandId: brand, threadId: thread }))
      .resolves.toEqual({ plan: null, dismissedVersions: [], linkedStep: null });

    const createRequest = randomUUID();
    const createInput = {
      brandId: brand,
      threadId: thread,
      expectedPlanId: null,
      expectedRevision: 0,
      reference: { campaignId: campaign.id, campaignVersion: version1, campaignTitle: "Weekend brunch" },
    };
    const created = await saveStudioCampaignPlan(client, currentActor, { ...createInput, requestId: createRequest, draft: rawSteps });
    expect(created).toMatchObject({
      threadId: thread,
      brandId: brand,
      campaignId: campaign.id,
      campaignVersion: version1,
      campaignTitle: "Weekend brunch",
      revision: 1,
      steps: normalizedSteps.steps,
    });
    expect(Number.isFinite(Date.parse(created.updatedAt))).toBe(true);
    expect(await saveStudioCampaignPlan(client, currentActor, { ...createInput, requestId: createRequest, draft: normalizedSteps })).toEqual(created);
    await expect(saveStudioCampaignPlan(client, currentActor, {
      ...createInput, requestId: createRequest, draft: { steps: [{ id: "other", text: "Other", done: false }] },
    })).rejects.toMatchObject({ code: "CAMPAIGN_REQUEST_MISMATCH", status: 409 });
    await expect(saveStudioCampaignPlan(client, currentActor, { ...createInput, requestId: randomUUID(), draft: normalizedSteps }))
      .rejects.toMatchObject({ code: "STALE_CAMPAIGN_PLAN", status: 409 });
    expect(await readStudioCampaignPlanState(client, currentActor, { brandId: brand, threadId: thread }))
      .toEqual({ plan: created, dismissedVersions: [], linkedStep: null });
    await expect(readStudioCampaignPlanState(client, { workspaceId: ws, creatorId: colleague }, { brandId: brand, threadId: thread }))
      .resolves.toEqual({ plan: null, dismissedVersions: [], linkedStep: null });

    const updated = await saveStudioCampaignPlan(client, currentActor, {
      brandId: brand,
      threadId: thread,
      expectedPlanId: created.id,
      expectedRevision: 1,
      requestId: randomUUID(),
      reference: { campaignId: campaign.id, campaignVersion: version1, campaignTitle: "Weekend brunch" },
      draft: { steps: [...created.steps, { id: "review", text: "Check the facts before sharing", done: false }] },
    });
    expect(updated).toMatchObject({ id: created.id, revision: 2 });
    expect(updated.steps).toHaveLength(3);

    const link = await linkStudioCampaignPlanStep(client, currentActor, {
      threadId: thread, planId: updated.id, planRevision: 2, stepId: "caption",
    });
    expect(link).toEqual({ planId: updated.id, planRevision: 2, stepId: "caption" });
    expect((await readStudioCampaignPlanState(client, currentActor, { brandId: brand, threadId: thread })).linkedStep).toEqual(link);
    expect(await clearStudioCampaignPlanStepLink(client, currentActor, { threadId: thread })).toEqual({ cleared: true });
    expect((await readStudioCampaignPlanState(client, currentActor, { brandId: brand, threadId: thread })).linkedStep).toBeNull();
    await linkStudioCampaignPlanStep(client, currentActor, { threadId: thread, planId: updated.id, planRevision: 2, stepId: "caption" });

    const toggled = await setStudioCampaignPlanStep(client, currentActor, {
      brandId: brand,
      threadId: thread,
      expectedPlanId: updated.id,
      expectedRevision: 2,
      stepId: "caption",
      done: true,
      requestId: randomUUID(),
    });
    expect(toggled).toMatchObject({ id: updated.id, revision: 3 });
    expect(toggled.steps[0]).toEqual({ id: "caption", text: "Draft the caption", done: true });
    expect((await readStudioCampaignPlanState(client, currentActor, { brandId: brand, threadId: thread })).linkedStep).toBeNull();
    await expect(linkStudioCampaignPlanStep(client, currentActor, { threadId: thread, planId: updated.id, planRevision: 2, stepId: "shot-list" }))
      .rejects.toMatchObject({ code: "STALE_CAMPAIGN_PLAN", status: 409 });

    expect(await dismissStudioCampaignPlanOffer(client, currentActor, { threadId: thread, campaignVersion: version1 }))
      .toEqual({ dismissed: true, campaignVersion: version1 });
    expect((await readStudioCampaignPlanState(client, currentActor, { brandId: brand, threadId: thread })).dismissedVersions)
      .toEqual([version1]);
    expect(await restoreStudioCampaignPlanOffer(client, currentActor, { threadId: thread, campaignVersion: version1 }))
      .toEqual({ dismissed: false, campaignVersion: version1 });
    expect((await readStudioCampaignPlanState(client, currentActor, { brandId: brand, threadId: thread })).dismissedVersions)
      .toEqual([]);

    await expect(saveStudioCampaignPlan(client, currentActor, {
      brandId: brand,
      threadId: thread,
      expectedPlanId: updated.id,
      expectedRevision: 3,
      requestId: randomUUID(),
      reference: { campaignId: campaign.id, campaignVersion: version2, campaignTitle: "Wrong title" },
      draft: normalizedSteps,
    })).rejects.toMatchObject({ code: "STALE_CAMPAIGN_CONTEXT", status: 409 });
    await expect(removeStudioCampaignPlan(client, currentActor, {
      brandId: brand, threadId: thread, expectedPlanId: updated.id, expectedRevision: 2, requestId: randomUUID(),
    })).rejects.toMatchObject({ code: "STALE_CAMPAIGN_PLAN", status: 409 });
    expect(await removeStudioCampaignPlan(client, currentActor, {
      brandId: brand, threadId: thread, expectedPlanId: updated.id, expectedRevision: 3, requestId: randomUUID(),
    })).toEqual({ removed: true });
    expect(await readStudioCampaignPlanState(client, currentActor, { brandId: brand, threadId: thread }))
      .toEqual({ plan: null, dismissedVersions: [], linkedStep: null });

    const recreated = await saveStudioCampaignPlan(client, currentActor, {
      ...createInput, requestId: randomUUID(), draft: normalizedSteps,
    });
    expect(recreated.id).not.toBe(created.id);
    expect(recreated.revision).toBe(1);
    await expect(setStudioCampaignPlanStep(client, currentActor, {
      brandId: brand, threadId: thread, expectedPlanId: created.id, expectedRevision: 3, stepId: "caption", done: false, requestId: randomUUID(),
    })).rejects.toMatchObject({ code: "STALE_CAMPAIGN_PLAN", status: 409 });

    await db.query("select public.save_studio_brand($1, $2, $2, 0, $3)", [ws, actor, JSON.stringify({ name: "Personal" })]);
    const personalCampaign = (await db.query<{ result: { id: string } }>(
      "select public.save_studio_campaign_context($1, $2, $3, $4, $5, $6, $7) result",
      [ws, actor, actor, null, 0, randomUUID(), JSON.stringify(draft)],
    )).rows[0].result;
    const personalThread = await makeThread(null, "Personal plan");
    const personal = await saveStudioCampaignPlan(client, currentActor, {
      brandId: null,
      threadId: personalThread,
      expectedPlanId: null,
      expectedRevision: 0,
      requestId: randomUUID(),
      reference: { campaignId: personalCampaign.id, campaignVersion: version1, campaignTitle: "Weekend brunch" },
      draft: normalizedSteps,
    });
    expect(personal.brandId).toBe(actor);
    expect((await readStudioCampaignPlanState(client, currentActor, { brandId: null, threadId: personalThread })).plan?.id)
      .toBe(personal.id);
  } finally {
    await db.close();
  }
}, 60000);
