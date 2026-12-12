// @vitest-environment node
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { hasCapabilityValidator } from "../../scripts/release/preflight.js";
import { expect, it } from "vitest";
import { actor, colleague, fixture, otherWs, scalar, studio, ws } from "./helpers/integrations-fixture.js";

const directory = "supabase/proposals/studio-brand-profiles";
const proposalPath = directory + "/20261213001000_studio_brand_profiles.sql";

it("pins the separate Studio proposal without adding it to the current release", async () => {
  const proposal = JSON.parse(await readFile(directory + "/manifest.json", "utf8"));
  const release = JSON.parse(await readFile("supabase/release-manifest.json", "utf8"));
  const versions = release.migrations.map((m: {version: string}) => m.version);
  const sql = (await readFile(proposalPath, "utf8")).replace(/\r\n/g, "\n");
  expect(proposal).toMatchObject({
    status: "proposed", path: proposalPath, version: "20261213001000",
    sha256: createHash("sha256").update(sql).digest("hex"),
    dependsOn: ["20261030195424", "20261031121000"],
  });
  expect(versions).toEqual(expect.arrayContaining(proposal.dependsOn));
  expect(versions).not.toContain(proposal.version);
  expect(new Set(proposal.capabilities).size).toBe(30);
  expect(proposal.capabilities.every(hasCapabilityValidator)).toBe(true);
  expect(proposal.capabilities).toEqual(expect.arrayContaining([
    "rls:public.studio_brand_profiles", "constraint:public.studio_threads.studio_thread_brand",
    "trigger:public.creators.studio_z_brand_cleanup",
    "grant-removed:authenticated.public.studio_brand_profiles(select)",
    "grant-removed:authenticated.public.save_studio_brand(uuid,uuid,uuid,integer,jsonb)",
    "grant-removed:public.public.create_studio_brand_thread(uuid,uuid,uuid,jsonb)",
  ]));
});

it("isolates brand memory, binds new threads atomically and erases profiles on account deletion", async () => {
  const { db } = await fixture();
  try {
    const legacy = await studio(db, "create_thread", { title: "Legacy", topic: "creation" });
    await db.exec(await readFile(proposalPath, "utf8"));
    const id = crypto.randomUUID(), request = crypto.randomUUID();
    const save = (owner: string, revision: number, workspace = ws) => db.query<{ brand: {revision: number} }>(
      "select public.save_studio_brand($1, $2, $3, $4, $5) brand",
      [workspace, owner, id, revision, JSON.stringify({ name: "Tea", memories: ["Short captions"] })]);
    const create = (owner: string) => db.query<{ thread: { brand_id: string; id: string } }>(
      "select public.create_studio_brand_thread($1, $2, $3, $4) thread",
      [ws, owner, request, JSON.stringify({ title:"Reels", topic:"creation", brandId:id })]);
    expect((await save(actor, 0)).rows[0].brand.revision).toBe(1);
    await expect(save(actor, 0)).rejects.toThrow("STALE_BRAND");
    await expect(save(colleague, 1)).rejects.toThrow("STALE_BRAND");
    await expect(save(actor, 1, otherWs)).rejects.toThrow("NOT_FOUND");
    expect((await save(actor, 1)).rows[0].brand.revision).toBe(2);
    await expect(create(colleague)).rejects.toThrow("NOT_FOUND");
    const created = (await create(actor)).rows[0].thread;
    expect(created.brand_id).toBe(id);
    expect((await create(actor)).rows[0].thread).toEqual(created);
    expect(await scalar(db, "select count(*)::int n from studio_threads where brand_id=$1", [id])).toBe(1);
    expect(await scalar(db, "select count(*)::int n from studio_threads where id=$1 and brand_id is null", [legacy.id])).toBe(1);
    await db.exec("set role authenticated");
    await expect(db.query("select * from studio_brand_profiles")).rejects.toThrow(/permission denied/);
    await expect(save(actor, 2)).rejects.toThrow(/permission denied/);
    await db.exec("reset role");
    await db.query("update creators set status='deleted' where id=$1", [actor]);
    expect(await scalar(db, "select count(*)::int n from studio_brand_profiles")).toBe(0);
    expect(await scalar(db, "select count(*)::int n from studio_threads")).toBe(0);
  } finally { await db.close(); }
}, 45000);
