// @vitest-environment node
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { hasCapabilityValidator } from "../../scripts/release/preflight.js";
import { actor, colleague, fixture, otherWs, scalar, ws } from "./helpers/integrations-fixture.js";

const directory = "supabase/proposals/studio-campaign-contexts";
const proposalPath = directory + "/20261217001000_studio_campaign_contexts.sql";
const brandProposalPath = "supabase/proposals/studio-brand-profiles/20261213001000_studio_brand_profiles.sql";

it("pins the campaign proposal outside the active release and behind the brand profile proposal", async () => {
  const proposal = JSON.parse(await readFile(directory + "/manifest.json", "utf8"));
  const release = JSON.parse(await readFile("supabase/release-manifest.json", "utf8"));
  const versions = release.migrations.map((migration: { version: string }) => migration.version);
  const sql = (await readFile(proposalPath, "utf8")).replace(/\r\n/g, "\n");
  expect(proposal).toMatchObject({
    status: "proposed",
    path: proposalPath,
    version: "20261217001000",
    sha256: createHash("sha256").update(sql).digest("hex"),
    dependsOn: ["20261030195424", "20261031121000", "20261213001000"],
  });
  expect(versions).toEqual(expect.arrayContaining(["20261030195424", "20261031121000"]));
  expect(versions).not.toContain(proposal.version);
  expect(versions).not.toContain("20261213001000");
  expect(proposal.capabilities.every(hasCapabilityValidator)).toBe(true);
  expect(new Set(proposal.capabilities).size).toBe(52);
  expect(proposal.capabilities).toEqual(expect.arrayContaining([
    "table:public.studio_campaign_contexts",
    "table:public.studio_campaign_requests",
    "rls:public.studio_campaign_contexts",
    "rls:public.studio_campaign_requests",
    "constraint:public.studio_campaign_contexts.studio_campaign_brand",
    "constraint:public.studio_campaign_requests.studio_campaign_request_brand",
    "function:public.save_studio_campaign_context",
    "function:public.remove_studio_campaign_context",
    "grant:service_role.public.studio_campaign_contexts(select)",
    "grant-removed:authenticated.public.save_studio_campaign_context(uuid,uuid,uuid,uuid,integer,uuid,jsonb)",
  ]));
});

it("keeps campaign data brand-scoped, revision-safe, idempotent and owner-deletable", async () => {
  const { db } = await fixture();
  try {
    await db.exec(await readFile(brandProposalPath, "utf8"));
    // Exercise installations where new public tables inherit broad default grants.
    await db.exec(`alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
    await db.exec(await readFile(proposalPath, "utf8"));
    const brand = crypto.randomUUID();
    await db.query("select public.save_studio_brand($1, $2, $3, 0, $4)", [
      ws, actor, brand, JSON.stringify({ name: "Island Coffee" }),
    ]);
    const draft = {
      title: "Weekend brunch",
      objective: "Bring nearby office workers in",
      audience: "Hong Kong office workers",
      channels: ["Instagram", "instagram", " Reels "],
      deliverables: ["Caption", "Shot list"],
      keyFacts: ["Opens at 10:00", "opens at 10:00"],
      deadline: "2026-12-20",
    };
    let activeId: string | null = null;
    const save = (
      owner: string,
      revision: number,
      requestId: string,
      payload: Record<string, unknown> = draft,
      workspace = ws,
      brandId: string = brand,
      campaignId = revision === 0 ? null : activeId,
    ) => db.query<{ result: Record<string, unknown> }>(
      "select public.save_studio_campaign_context($1, $2, $3, $4, $5, $6, $7) result",
      [workspace, owner, brandId, campaignId, revision, requestId, JSON.stringify(payload)],
    );
    const remove = (owner: string, revision: number, requestId: string) => db.query<{ result: Record<string, unknown> }>(
      "select public.remove_studio_campaign_context($1, $2, $3, $4, $5, $6) result",
      [ws, owner, brand, activeId, revision, requestId],
    );

    for (const role of ["authenticated", "anon"]) {
      await db.exec(`set role ${role}`);
      await expect(db.query("select * from studio_campaign_contexts")).rejects.toThrow(/permission denied/);
      await expect(db.query("select * from studio_campaign_requests")).rejects.toThrow(/permission denied/);
      await expect(save(actor, 0, crypto.randomUUID())).rejects.toThrow(/permission denied/);
      await expect(remove(actor, 1, crypto.randomUUID())).rejects.toThrow(/permission denied/);
      await db.exec("reset role");
    }
    await db.exec("set role service_role");
    await expect(db.query("delete from studio_campaign_contexts")).rejects.toThrow(/permission denied/);
    await expect(db.query("select * from studio_campaign_requests")).rejects.toThrow(/permission denied/);
    await expect(db.query("delete from studio_campaign_requests")).rejects.toThrow(/permission denied/);
    await expect(save(actor, 0, crypto.randomUUID(), draft, ws, actor)).rejects.toThrow("NOT_FOUND");
    const firstRequest = crypto.randomUUID();
    const created = (await save(actor, 0, firstRequest)).rows[0].result;
    activeId = created.id as string;
    expect(await scalar(db, "select count(*)::int n from studio_campaign_contexts")).toBe(1);
    expect(created).toMatchObject({
      brandId: brand,
      revision: 1,
      title: "Weekend brunch",
      channels: ["Instagram", "Reels"],
      keyFacts: ["Opens at 10:00"],
      deadline: "2026-12-20",
    });
    expect((await save(actor, 0, firstRequest)).rows[0].result).toEqual(created);
    await expect(save(actor, 1, crypto.randomUUID(), draft, ws, brand, null)).rejects.toThrow("INVALID_CAMPAIGN_CONTEXT");
    await expect(save(actor, 0, crypto.randomUUID(), draft, ws, brand, activeId)).rejects.toThrow("INVALID_CAMPAIGN_CONTEXT");
    await expect(save(actor, 0, crypto.randomUUID())).rejects.toThrow("STALE_CAMPAIGN_CONTEXT");
    await expect(save(colleague, 1, crypto.randomUUID())).rejects.toThrow("NOT_FOUND");
    await expect(save(actor, 1, crypto.randomUUID(), draft, otherWs))
      .rejects.toThrow("NOT_FOUND");
    await expect(save(actor, 0, firstRequest, { ...draft, title: "Changed retry" }))
      .rejects.toThrow("CAMPAIGN_REQUEST_MISMATCH");
    await expect(save(actor, 1, crypto.randomUUID(), { ...draft, channels: ["one", "two", "three", "four", "five"] }))
      .rejects.toThrow("INVALID_CAMPAIGN_CONTEXT");
    await expect(save(actor, 1, crypto.randomUUID(), { ...draft, deadline: "2026-02-30" }))
      .rejects.toThrow("INVALID_CAMPAIGN_CONTEXT");

    await expect(save(actor, 1, crypto.randomUUID(), { ...draft, keyFacts: [null] })).rejects.toThrow("INVALID_CAMPAIGN_CONTEXT");
    await expect(save(actor, 1, crypto.randomUUID(), { ...draft, creatorId: colleague })).rejects.toThrow("INVALID_CAMPAIGN_CONTEXT");
    const updated = (await save(actor, 1, crypto.randomUUID(), {
      ...draft,
      title: "Weekend brunch and tasting",
      deadline: null,
    })).rows[0].result;
    expect(updated).toMatchObject({
      id: created.id,
      revision: 2,
      title: "Weekend brunch and tasting",
      deadline: null,
    });

    await expect(save(actor, 0, firstRequest)).rejects.toThrow("STALE_CAMPAIGN_CONTEXT");
    await expect(remove(actor, 2, firstRequest)).rejects.toThrow("CAMPAIGN_REQUEST_MISMATCH");
    await expect(remove(colleague, 2, crypto.randomUUID())).rejects.toThrow("STALE_CAMPAIGN_CONTEXT");
    await expect(remove(actor, 1, crypto.randomUUID())).rejects.toThrow("STALE_CAMPAIGN_CONTEXT");
    const removeRequest = crypto.randomUUID();
    expect((await remove(actor, 2, removeRequest)).rows[0].result).toEqual({ removed: true });
    expect((await remove(actor, 2, removeRequest)).rows[0].result).toEqual({ removed: true });
    expect(await scalar(db, "select count(*)::int n from studio_campaign_contexts where brand_id=$1", [brand])).toBe(0);

    await expect(save(actor, 0, firstRequest)).rejects.toThrow("STALE_CAMPAIGN_CONTEXT");
    await db.exec("reset role");
    const receipts = (await db.query("select * from studio_campaign_requests")).rows;
    expect(receipts).toHaveLength(3);
    expect(JSON.stringify(receipts)).not.toMatch(/brunch|Opens at|Hong Kong office workers|Instagram/);
    await db.exec("set role service_role");
    const recreated = (await save(actor, 0, crypto.randomUUID())).rows[0].result;
    expect(recreated.revision).toBe(1);
    expect(recreated.id).not.toBe(created.id);
    await expect(save(actor, 1, crypto.randomUUID())).rejects.toThrow("STALE_CAMPAIGN_CONTEXT");
    await expect(remove(actor, 1, crypto.randomUUID())).rejects.toThrow("STALE_CAMPAIGN_CONTEXT");
    await expect(remove(actor, 2, removeRequest)).rejects.toThrow("STALE_CAMPAIGN_CONTEXT");
    expect(await scalar(db, "select count(*)::int n from studio_campaign_contexts where id=$1", [recreated.id])).toBe(1);
    await db.exec("reset role");
    await db.query("delete from studio_brand_profiles where id=$1 and creator_id=$2", [brand, actor]);
    expect(await scalar(db, "select count(*)::int n from studio_campaign_contexts where brand_id=$1", [brand])).toBe(0);
    expect(await scalar(db, "select count(*)::int n from studio_campaign_requests where brand_id=$1", [brand])).toBe(0);

    for (const owner of [actor, colleague]) {
      await db.query("select public.save_studio_brand($1, $2, $2, 0, $3)", [ws, owner, JSON.stringify({ name: "Personal" })]);
      expect((await save(owner, 0, crypto.randomUUID(), draft, ws, owner)).rows[0].result.brandId).toBe(owner);
    }
    await db.query("update creators set status='deleted' where id=$1", [colleague]);
    await expect(save(colleague, 0, crypto.randomUUID(), draft, ws, colleague)).rejects.toThrow("NOT_FOUND");
    expect(await scalar(db, "select count(*)::int n from studio_campaign_contexts where creator_id=$1", [actor])).toBe(1);
    expect(await scalar(db, "select count(*)::int n from studio_campaign_requests where creator_id=$1", [colleague])).toBe(0);
    await db.query("delete from creators where id=$1", [actor]);
    expect(await scalar(db, "select count(*)::int n from studio_campaign_contexts")).toBe(0);
    expect(await scalar(db, "select count(*)::int n from studio_campaign_requests")).toBe(0);
  } finally {
    await db.close();
  }
}, 45000);
