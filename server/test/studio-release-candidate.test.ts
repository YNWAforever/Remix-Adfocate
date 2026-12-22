// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { actor, fixture, studio, ws } from "./helpers/integrations-fixture.js";
// @ts-expect-error The offline program builder is a Node ESM module.
import { brandReleaseReview } from "../../scripts/studio-memory/release-program.mjs";

const run = (...args: string[]) =>
  execFileSync(process.execPath, ["scripts/studio-memory/release-candidate.mjs", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
const candidatePath = "supabase/proposals/studio-brand-profiles/20261213001000_studio_brand_profiles.sql";

it("prints the review digests without accepting a target or an execution option", async () => {
  const packet = await brandReleaseReview();
  const review = JSON.parse(run());
  expect(review).toEqual(packet.review);
  expect(review).toMatchObject({
    decision: "HOLD",
    releaseApproved: false,
    version: "20261213001000",
    previousEntries: 21,
    expectedEntries: 22,
  });
  expect(review.programSha256).toMatch(/^[a-f0-9]{64}$/);
  for (const option of ["--apply", "--database-url", "--approval", "--sql"])
    expect(() => run(option)).toThrow(/no arguments/);
});

it("keeps the proposal, exact archive, existing conversations and retry decision atomic", async () => {
  const { db } = await fixture();
  try {
    const source = (await readFile(candidatePath, "utf8")).replace(/\r\n/g, "\n");
    const { program } = await brandReleaseReview();
    await db.exec(`create schema supabase_migrations;
    create table supabase_migrations.schema_migrations(version text primary key,name text,statements text[]);
    insert into supabase_migrations.schema_migrations select '20000101'||lpad(n::text,6,'0'),'fixture_'||n,array['select '||n] from generate_series(1,21)n;`);
    const request = crypto.randomUUID();
    const retry = () => studio(db, "create_thread", { title: "Private chat", topic: "creation" }, request);
    const original = await retry();
    const snapshot = async () =>
      (
        await db.query(`select count(*)::int as entries,
      to_regclass('public.studio_brand_profiles') is not null as present
      from supabase_migrations.schema_migrations`)
      ).rows[0];

    // The embedded server and the generated history differ from the real target.
    // Only this disposable test substitutes their expected identities.
    const identity = (
      await db.query<{ digest: string; major: number }>(`select
       encode(sha256(convert_to(jsonb_agg(jsonb_build_array(version,name,1,
         encode(sha256(convert_to(statements[1],'UTF8')),'hex')) order by version)::text,'UTF8')),'hex') as digest,
       current_setting('server_version_num')::int / 10000 as major
       from supabase_migrations.schema_migrations`)
    ).rows[0];
    const local = program
      .replaceAll("42fdefca7a467c5dcf54a263f959610a60a8c814e09171c08685e5eacb1acaae", identity.digest)
      .replaceAll("::integer / 10000 = 17", "::integer / 10000 = " + identity.major);
    const rejected = async (text: string, reason: RegExp) => {
      try {
        await expect(db.exec(text + "\ncommit;")).rejects.toThrow(reason);
      } finally {
        await db.exec("rollback;");
      }
    };
    await rejected(program, /BRAND_BASELINE/);
    await db.exec(
      "update supabase_migrations.schema_migrations set statements=array['changed'] where name='fixture_1'",
    );
    await rejected(local, /BRAND_BASELINE/);
    await db.exec(
      "update supabase_migrations.schema_migrations set statements=array['select 1'] where name='fixture_1'",
    );
    expect(await snapshot()).toEqual({ entries: 21, present: false });
    await db.exec(local + "\nrollback;");
    expect(await snapshot()).toEqual({ entries: 21, present: false });
    expect(await retry()).toEqual(original);

    // Simulate a late failure after all DDL and a changed migration receipt.
    await db.exec(`create function public.break_receipt() returns trigger language plpgsql as $$
      begin new.statements:=array['corrupt'];return new;end $$;
      create trigger change_receipt before insert on supabase_migrations.schema_migrations
      for each row execute function public.break_receipt();`);
    await rejected(local, /BRAND_POST/);
    expect(await snapshot()).toEqual({ entries: 21, present: false });
    await db.exec("drop trigger change_receipt on supabase_migrations.schema_migrations;");
    await db.exec(local + "\ncommit;");
    expect(await snapshot()).toEqual({ entries: 22, present: true });
    expect(
      (
        await db.query(
          "select name,statements from supabase_migrations.schema_migrations where version='20261213001000'",
        )
      ).rows,
    ).toEqual([{ name: "studio_brand_profiles", statements: [source] }]);
    expect((await db.query("select id,brand_id from public.studio_threads")).rows).toEqual([
      { id: original.id, brand_id: null },
    ]);
    expect(await retry()).toEqual(original);

    // A retry can happen after a creator has already saved a profile and started a chat.
    const brand = crypto.randomUUID();
    const profile = { name: "Coffee", memories: ["短句"] };
    await db.query("select public.save_studio_brand($1,$2,$3,0,$4::jsonb)", [
      ws,
      actor,
      brand,
      JSON.stringify(profile),
    ]);
    const thread = await db.query<{ id: string }>(
      "select public.create_studio_brand_thread($1,$2,$3,$4::jsonb)->>'id' as id",
      [ws, actor, crypto.randomUUID(), JSON.stringify({ title: "Launch", topic: "creation", brandId: brand })],
    );
    await db.exec(local + "\ncommit;");
    expect((await db.query("select id,profile,revision from public.studio_brand_profiles")).rows).toEqual([
      { id: brand, profile, revision: 1 },
    ]);
    expect((await db.query("select id,brand_id from public.studio_threads where brand_id is not null")).rows).toEqual(
      [{ id: thread.rows[0].id, brand_id: brand }],
    );
    expect(await snapshot()).toEqual({ entries: 22, present: true });
    await db.exec("grant select(profile) on public.studio_brand_profiles to anon;");
    await rejected(local, /BRAND_REPLAY/);
    expect(await snapshot()).toEqual({ entries: 22, present: true });
  } finally {
    await db.close();
  }
}, 45000);
