// @vitest-environment node
import { readFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { hasCapabilityValidator } from "../../scripts/release/preflight.js";
import { actor, colleague, fixture, otherWs, scalar, ws } from "./helpers/integrations-fixture.js";

const directory = "supabase/proposals/studio-campaign-plans";
const proposalPath = directory + "/20261218001000_studio_campaign_plans.sql";
const brandProposalPath = "supabase/proposals/studio-brand-profiles/20261213001000_studio_brand_profiles.sql";
const contextProposalPath = "supabase/proposals/studio-campaign-contexts/20261217001000_studio_campaign_contexts.sql";

type PlanResult = {
  id: string;
  threadId: string;
  brandId: string;
  campaignId: string;
  campaignVersion: string;
  campaignTitle: string;
  revision: number;
  steps: Array<{ id: string; text: string; done: boolean }>;
  updatedAt: string;
};

const version1 = "campaign:creator-studio:1111111111111111";
const version2 = "campaign:creator-studio:2222222222222222";
const version3 = "campaign:creator-studio:3333333333333333";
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
    { id: " caption ", text: "  Draft   the caption  ", done: false },
    { id: "shot-list", text: "Create the shot list", done: false },
  ],
};
const normalizedSteps = {
  steps: [
    { id: "caption", text: "Draft the caption", done: false },
    { id: "shot-list", text: "Create the shot list", done: false },
  ],
};
const threeSteps = {
  steps: [
    { id: "caption", text: "Draft the caption", done: false },
    { id: "shot-list", text: "Create the shot list", done: false },
    { id: "review", text: "Check the facts before sharing", done: false },
  ],
};

it("pins the plan-state proposal outside the active release and behind its dependencies", async () => {
  const proposal = JSON.parse(await readFile(directory + "/manifest.json", "utf8"));
  const release = JSON.parse(await readFile("supabase/release-manifest.json", "utf8"));
  const versions = release.migrations.map((migration: { version: string }) => migration.version);
  const sql = (await readFile(proposalPath, "utf8")).replace(/\r\n/g, "\n");
  expect(proposal).toMatchObject({
    status: "proposed",
    path: proposalPath,
    version: "20261218001000",
    phase: "studio_campaign_plans",
    sha256: createHash("sha256").update(sql).digest("hex"),
    dependsOn: ["20261030195424", "20261031121000", "20261213001000", "20261217001000"],
  });
  expect(versions).not.toContain(proposal.version);
  expect(versions).not.toContain("20261217001000");
  expect(proposal.capabilities.every(hasCapabilityValidator)).toBe(true);
  expect(new Set(proposal.capabilities).size).toBe(proposal.capabilities.length);
  expect(proposal.capabilities).toEqual(expect.arrayContaining([
    "table:public.studio_campaign_plans",
    "table:public.studio_campaign_plan_dismissals",
    "table:public.studio_campaign_plan_links",
    "table:public.studio_campaign_plan_requests",
    "function:public.save_studio_campaign_plan",
    "function:public.set_studio_campaign_plan_step",
    "function:public.remove_studio_campaign_plan",
    "grant:service_role.public.studio_campaign_plans(select)",
    "grant-removed:service_role.public.studio_campaign_plan_requests(select)",
    "grant-removed:authenticated.public.set_studio_campaign_plan_step(uuid,uuid,uuid,uuid,uuid,integer,text,boolean,uuid)",
  ]));
});

it("stores one plan per thread behind closed owner functions with replay and cleanup", async () => {
  const { db } = await fixture();
  try {
    await db.exec(await readFile(brandProposalPath, "utf8"));
    await db.exec(await readFile(contextProposalPath, "utf8"));
    // Exercise installations where new public tables and functions inherit broad default grants.
    await db.exec(`alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
    await db.exec(await readFile(proposalPath, "utf8"));

    const brand = randomUUID();
    await db.query("select public.save_studio_brand($1, $2, $3, 0, $4)", [ws, actor, brand, JSON.stringify({ name: "Island Coffee" })]);
    await db.query("select public.save_studio_brand($1, $2, $2, 0, $3)", [ws, actor, JSON.stringify({ name: "Personal" })]);
    let campaign = (await db.query<{ result: { id: string; revision: number; title: string } }>(
      "select public.save_studio_campaign_context($1, $2, $3, $4, $5, $6, $7) result",
      [ws, actor, brand, null, 0, randomUUID(), JSON.stringify(draft)],
    )).rows[0].result;

    const makeThread = async (owner: string, brandId: string | null, title: string) => {
      const thread = randomUUID();
      const conversation = randomUUID();
      await db.query("insert into public.assistant_conversations(id, creator_id, workspace) values($1, $2, $3)", [conversation, owner, ws]);
      await db.query(
        "insert into public.studio_threads(id, workspace_id, creator_id, title, topic, conversation_id, brand_id) values($1, $2, $3, $4, $5, $6, $7)",
        [thread, ws, owner, title, "creation", conversation, brandId],
      );
      return thread;
    };
    const thread = await makeThread(actor, brand, "Weekend plan");
    const otherThread = await makeThread(actor, brand, "Second plan");
    const personalThread = await makeThread(actor, null, "Personal plan");

    for (const role of ["authenticated", "anon"]) {
      await db.exec(`set role ${role}`);
      for (const table of ["studio_campaign_plans", "studio_campaign_plan_dismissals", "studio_campaign_plan_links", "studio_campaign_plan_requests"]) {
        await expect(db.query(`select * from public.${table}`)).rejects.toThrow(/permission denied/);
      }
      await expect(db.query("select public.save_studio_campaign_plan($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)", [
        ws, actor, brand, thread, null, 0, randomUUID(), campaign.id, version1, "Weekend brunch", JSON.stringify(normalizedSteps),
      ])).rejects.toThrow(/permission denied/);
      await expect(db.query("select public.dismiss_studio_campaign_plan($1,$2,$3,$4)", [ws, actor, thread, version1])).rejects.toThrow(/permission denied/);
      await db.exec("reset role");
    }

    let activePlanId: string | null = null;
    type SaveOptions = {
      owner?: string;
      workspace?: string;
      brandId?: string;
      threadId?: string;
      planId?: string | null;
      campaignId?: string;
      campaignVersion?: string;
      campaignTitle?: string;
    };
    const savePlan = (
      revision: number,
      requestId: string,
      payload: Record<string, unknown> = normalizedSteps,
      opts: SaveOptions = {},
    ) => db.query<{ result: PlanResult }>(
      "select public.save_studio_campaign_plan($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) result",
      [
        opts.workspace ?? ws,
        opts.owner ?? actor,
        opts.brandId ?? brand,
        opts.threadId ?? thread,
        opts.planId !== undefined ? opts.planId : (revision === 0 ? null : activePlanId),
        revision,
        requestId,
        opts.campaignId ?? campaign.id,
        opts.campaignVersion ?? version1,
        opts.campaignTitle ?? "Weekend brunch",
        JSON.stringify(payload),
      ],
    );
    const setStep = (
      planId: string,
      revision: number,
      stepId: string,
      done: boolean,
      requestId: string,
      opts: SaveOptions = {},
    ) => db.query<{ result: PlanResult }>(
      "select public.set_studio_campaign_plan_step($1,$2,$3,$4,$5,$6,$7,$8,$9) result",
      [opts.workspace ?? ws, opts.owner ?? actor, opts.brandId ?? brand, opts.threadId ?? thread, planId, revision, stepId, done, requestId],
    );
    const removePlan = (planId: string, revision: number, requestId: string, opts: SaveOptions = {}) => db.query<{ result: Record<string, unknown> }>(
      "select public.remove_studio_campaign_plan($1,$2,$3,$4,$5,$6,$7) result",
      [opts.workspace ?? ws, opts.owner ?? actor, opts.brandId ?? brand, opts.threadId ?? thread, planId, revision, requestId],
    );
    const dismiss = (targetThread: string, campaignVersion: string, owner = actor) => db.query<{ result: Record<string, unknown> }>(
      "select public.dismiss_studio_campaign_plan($1,$2,$3,$4) result",
      [ws, owner, targetThread, campaignVersion],
    );
    const restoreDismissal = (targetThread: string, campaignVersion: string, owner = actor) => db.query<{ result: Record<string, unknown> }>(
      "select public.restore_studio_campaign_plan_dismissal($1,$2,$3,$4) result",
      [ws, owner, targetThread, campaignVersion],
    );
    const linkStep = (planId: string, revision: number, stepId: string, opts: SaveOptions = {}) => db.query<{ result: Record<string, unknown> }>(
      "select public.link_studio_campaign_plan_step($1,$2,$3,$4,$5,$6) result",
      [opts.workspace ?? ws, opts.owner ?? actor, opts.threadId ?? thread, planId, revision, stepId],
    );
    const clearLink = (targetThread: string, owner = actor) => db.query<{ result: Record<string, unknown> }>(
      "select public.clear_studio_campaign_plan_step_link($1,$2,$3) result",
      [ws, owner, targetThread],
    );

    await db.exec("set role service_role");
    await expect(db.query("select id from public.studio_campaign_plans")).resolves.toBeDefined();
    await expect(db.query("select * from public.studio_campaign_plan_requests")).rejects.toThrow(/permission denied/);
    await expect(db.query("select private.studio_campaign_plan_steps('[]'::jsonb)")).rejects.toThrow(/permission denied/);
    await expect(db.query(
      "insert into public.studio_campaign_plans(id, workspace_id, creator_id, thread_id, brand_id, campaign_id, campaign_version, campaign_title, steps) values($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [randomUUID(), ws, actor, thread, brand, campaign.id, version1, "Weekend brunch", JSON.stringify(threeSteps.steps)],
    )).rejects.toThrow(/permission denied/);
    await expect(db.query("delete from public.studio_campaign_plan_links")).rejects.toThrow(/permission denied/);

    await expect(savePlan(0, randomUUID(), normalizedSteps, { campaignId: randomUUID() })).rejects.toThrow("STALE_CAMPAIGN_CONTEXT");
    await expect(savePlan(0, randomUUID(), normalizedSteps, { campaignVersion: "not-a-version" })).rejects.toThrow("INVALID_CAMPAIGN_PLAN");
    await expect(savePlan(0, randomUUID(), normalizedSteps, { planId: randomUUID() })).rejects.toThrow("INVALID_CAMPAIGN_PLAN");
    await expect(savePlan(0, randomUUID(), normalizedSteps, { owner: colleague })).rejects.toThrow("NOT_FOUND");
    await expect(savePlan(0, randomUUID(), normalizedSteps, { workspace: otherWs })).rejects.toThrow("NOT_FOUND");
    await expect(savePlan(0, randomUUID(), normalizedSteps, { threadId: randomUUID() })).rejects.toThrow("NOT_FOUND");
    await expect(savePlan(0, randomUUID(), normalizedSteps, { brandId: actor })).rejects.toThrow("INVALID_CAMPAIGN_PLAN");

    for (const badSteps of [
      { steps: [] },
      { steps: Array.from({ length: 9 }, (_, index) => ({ id: `s${index}`, text: "Step", done: false })) },
      { steps: [{ id: "same", text: "One", done: false }, { id: "same", text: "Two", done: false }] },
      { steps: [{ id: "a", text: "   ", done: false }] },
      { steps: [{ id: "a", text: "x".repeat(141), done: false }] },
      { steps: [{ id: "a", text: "One", done: false, extra: true }] },
      { steps: [{ id: "a", text: "One", done: "false" }] },
      { other: [] },
    ]) {
      await expect(savePlan(0, randomUUID(), badSteps)).rejects.toThrow("INVALID_CAMPAIGN_PLAN");
    }

    const createRequest = randomUUID();
    const created = (await savePlan(0, createRequest, rawSteps)).rows[0].result;
    activePlanId = created.id;
    expect(created).toMatchObject({
      threadId: thread,
      brandId: brand,
      campaignId: campaign.id,
      campaignVersion: version1,
      campaignTitle: "Weekend brunch",
      revision: 1,
      steps: normalizedSteps.steps,
    });
    expect(typeof created.updatedAt).toBe("string");
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plans")).toBe(1);
    expect((await savePlan(0, createRequest, normalizedSteps)).rows[0].result).toEqual(created);
    await expect(savePlan(0, createRequest, threeSteps)).rejects.toThrow("CAMPAIGN_REQUEST_MISMATCH");
    await expect(savePlan(0, randomUUID(), normalizedSteps)).rejects.toThrow("STALE_CAMPAIGN_PLAN");

    const updateRequest = randomUUID();
    let current = (await savePlan(1, updateRequest, threeSteps)).rows[0].result;
    expect(current).toMatchObject({ id: created.id, revision: 2 });
    expect(current.steps).toHaveLength(3);
    await expect(savePlan(0, createRequest, normalizedSteps)).rejects.toThrow("STALE_CAMPAIGN_PLAN");
    expect((await savePlan(1, updateRequest, threeSteps)).rows[0].result).toEqual(current);
    await expect(savePlan(1, updateRequest, normalizedSteps)).rejects.toThrow("CAMPAIGN_REQUEST_MISMATCH");
    await expect(savePlan(1, randomUUID(), threeSteps)).rejects.toThrow("STALE_CAMPAIGN_PLAN");

    expect((await linkStep(current.id, 2, "caption")).rows[0].result).toEqual({ planId: current.id, planRevision: 2, stepId: "caption" });
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plan_links")).toBe(1);
    await expect(linkStep(current.id, 1, "caption")).rejects.toThrow("STALE_CAMPAIGN_PLAN");
    await expect(linkStep(current.id, 2, "missing")).rejects.toThrow("INVALID_CAMPAIGN_PLAN");
    await expect(linkStep(current.id, 2, "caption", { owner: colleague })).rejects.toThrow("NOT_FOUND");
    await expect(linkStep(current.id, 2, "caption", { workspace: otherWs })).rejects.toThrow("NOT_FOUND");

    const toggleRequest = randomUUID();
    const toggled = (await setStep(current.id, 2, "caption", true, toggleRequest)).rows[0].result;
    current = toggled;
    expect(current.revision).toBe(3);
    expect(current.steps[0]).toEqual({ id: "caption", text: "Draft the caption", done: true });
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plan_links")).toBe(0);
    expect((await setStep(current.id, 2, "caption", true, toggleRequest)).rows[0].result).toEqual(toggled);
    await expect(setStep(current.id, 2, "caption", true, randomUUID())).rejects.toThrow("STALE_CAMPAIGN_PLAN");
    await expect(setStep(current.id, 3, "missing", true, randomUUID())).rejects.toThrow("INVALID_CAMPAIGN_PLAN");
    await expect(setStep(current.id, 3, "caption", false, randomUUID(), { owner: colleague })).rejects.toThrow("NOT_FOUND");
    await expect(linkStep(current.id, 3, "caption")).rejects.toThrow("INVALID_CAMPAIGN_PLAN");
    await expect(linkStep(current.id, 2, "shot-list")).rejects.toThrow("STALE_CAMPAIGN_PLAN");
    expect((await linkStep(current.id, 3, "shot-list")).rows[0].result).toEqual({ planId: current.id, planRevision: 3, stepId: "shot-list" });
    expect((await clearLink(thread)).rows[0].result).toEqual({ cleared: true });
    expect((await clearLink(thread)).rows[0].result).toEqual({ cleared: true });
    await expect(clearLink(thread, colleague)).rejects.toThrow("NOT_FOUND");
    expect((await linkStep(current.id, 3, "shot-list")).rows[0].result).toEqual({ planId: current.id, planRevision: 3, stepId: "shot-list" });

    campaign = (await db.query<{ result: { id: string; revision: number; title: string } }>(
      "select public.save_studio_campaign_context($1, $2, $3, $4, $5, $6, $7) result",
      [ws, actor, brand, campaign.id, campaign.revision, randomUUID(), JSON.stringify({ ...draft, title: "Weekend brunch and tasting" })],
    )).rows[0].result;
    const outdatedEdit = (await savePlan(3, randomUUID(), threeSteps)).rows[0].result;
    current = outdatedEdit;
    expect(current).toMatchObject({ revision: 4, campaignVersion: version1, campaignTitle: "Weekend brunch" });
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plan_links")).toBe(0);
    const refreshed = (await savePlan(current.revision, randomUUID(), threeSteps, {
      campaignVersion: version2,
      campaignTitle: "Weekend brunch and tasting",
    })).rows[0].result;
    current = refreshed;
    expect(current).toMatchObject({ revision: 5, campaignVersion: version2, campaignTitle: "Weekend brunch and tasting" });
    await expect(savePlan(current.revision, randomUUID(), threeSteps, {
      campaignVersion: version3,
      campaignTitle: "Wrong title",
    })).rejects.toThrow("STALE_CAMPAIGN_CONTEXT");

    expect((await dismiss(thread, version1)).rows[0].result).toEqual({ dismissed: true, campaignVersion: version1 });
    expect((await dismiss(thread, version1)).rows[0].result).toEqual({ dismissed: true, campaignVersion: version1 });
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plan_dismissals")).toBe(1);
    expect((await restoreDismissal(thread, version1)).rows[0].result).toEqual({ dismissed: false, campaignVersion: version1 });
    expect((await restoreDismissal(thread, version1)).rows[0].result).toEqual({ dismissed: false, campaignVersion: version1 });
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plan_dismissals")).toBe(0);
    await expect(dismiss(thread, "bad-version")).rejects.toThrow("INVALID_CAMPAIGN_PLAN");
    await expect(dismiss(thread, version1, colleague)).rejects.toThrow("NOT_FOUND");
    await expect(restoreDismissal(thread, version1, colleague)).rejects.toThrow("NOT_FOUND");
    await expect(dismiss(personalThread, version1, colleague)).rejects.toThrow("NOT_FOUND");
    expect((await dismiss(thread, version2)).rows[0].result).toEqual({ dismissed: true, campaignVersion: version2 });
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plan_dismissals")).toBe(1);
    current = (await savePlan(current.revision, randomUUID(), threeSteps, {
      campaignVersion: version2,
      campaignTitle: "Weekend brunch and tasting",
    })).rows[0].result;
    expect(current.revision).toBe(6);
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plan_dismissals")).toBe(0);

    expect((await linkStep(current.id, current.revision, "shot-list")).rows[0].result).toEqual({
      planId: current.id, planRevision: 6, stepId: "shot-list",
    });
    await expect(removePlan(current.id, 5, randomUUID())).rejects.toThrow("STALE_CAMPAIGN_PLAN");
    await expect(removePlan(current.id, 6, randomUUID(), { owner: colleague })).rejects.toThrow("NOT_FOUND");
    const removeRequest = randomUUID();
    expect((await removePlan(current.id, 6, removeRequest)).rows[0].result).toEqual({ removed: true });
    expect((await removePlan(current.id, 6, removeRequest)).rows[0].result).toEqual({ removed: true });
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plans")).toBe(0);
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plan_links")).toBe(0);

    const recreated = (await savePlan(0, randomUUID(), normalizedSteps, {
      campaignVersion: version2,
      campaignTitle: "Weekend brunch and tasting",
    })).rows[0].result;
    current = recreated;
    activePlanId = recreated.id;
    expect(current.id).not.toBe(created.id);
    expect(current.revision).toBe(1);
    await expect(removePlan(created.id, 6, removeRequest)).rejects.toThrow("STALE_CAMPAIGN_PLAN");
    await expect(savePlan(0, createRequest, normalizedSteps)).rejects.toThrow("STALE_CAMPAIGN_PLAN");

    await db.exec("reset role");
    await db.query("delete from public.studio_campaign_contexts where id = $1 and creator_id = $2", [campaign.id, actor]);
    await db.exec("set role service_role");
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plans where thread_id = $1", [thread])).toBe(1);
    current = (await savePlan(current.revision, randomUUID(), threeSteps, {
      campaignVersion: version2,
      campaignTitle: "Weekend brunch and tasting",
    })).rows[0].result;
    expect(current.revision).toBe(2);

    await db.exec("reset role");
    const receipts = (await db.query<{ payload_hash: Uint8Array }>("select * from public.studio_campaign_plan_requests")).rows;
    expect(receipts.length).toBeGreaterThan(0);
    expect(JSON.stringify(receipts)).not.toMatch(/Draft the caption|Create the shot list|Weekend brunch|Check the facts|Island Coffee/);
    expect(receipts.every(row => row.payload_hash.length === 32)).toBe(true);
    await db.exec("set role service_role");
    await db.query("select public.dismiss_studio_campaign_plan($1,$2,$3,$4)", [ws, actor, thread, version3]);
    await db.exec("reset role");
    await db.query("delete from public.studio_brand_profiles where id = $1 and creator_id = $2", [brand, actor]);
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plans where brand_id = $1", [brand])).toBe(0);
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plan_requests where brand_id = $1", [brand])).toBe(0);
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plan_dismissals where thread_id = $1", [thread])).toBe(0);
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plan_links where thread_id = $1", [thread])).toBe(0);
    expect(await scalar(db, "select count(*)::int n from public.studio_threads where id = $1", [otherThread])).toBe(0);

    const personalCampaign = (await db.query<{ result: { id: string; revision: number } }>(
      "select public.save_studio_campaign_context($1, $2, $3, $4, $5, $6, $7) result",
      [ws, actor, actor, null, 0, randomUUID(), JSON.stringify(draft)],
    )).rows[0].result;
    await db.exec("set role service_role");
    const personalPlan = (await savePlan(0, randomUUID(), normalizedSteps, {
      brandId: actor, threadId: personalThread, campaignId: personalCampaign.id,
    })).rows[0].result;
    expect(personalPlan).toMatchObject({ threadId: personalThread, brandId: actor, revision: 1 });
    expect((await linkStep(personalPlan.id, 1, "caption", { threadId: personalThread })).rows[0].result).toEqual({
      planId: personalPlan.id, planRevision: 1, stepId: "caption",
    });
    await db.query("select public.dismiss_studio_campaign_plan($1,$2,$3,$4)", [ws, actor, personalThread, version1]);
    await expect(dismiss(personalThread, version1, colleague)).rejects.toThrow("NOT_FOUND");
    await db.exec("reset role");
    await db.query("update public.creators set status = 'deleted' where id = $1", [actor]);
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plans")).toBe(0);
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plan_dismissals")).toBe(0);
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plan_links")).toBe(0);
    expect(await scalar(db, "select count(*)::int n from public.studio_campaign_plan_requests")).toBe(0);
    await db.query("delete from public.creators where id = $1", [actor]);
  } finally {
    await db.close();
  }
}, 60000);
