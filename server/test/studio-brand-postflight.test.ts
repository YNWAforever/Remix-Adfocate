// @vitest-environment node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { fixture } from "./helpers/integrations-fixture.js";

const print = (...args: string[]) =>
  execFileSync(process.execPath, ["scripts/studio-memory/postflight.mjs", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
const proposal = "supabase/proposals/studio-brand-profiles/20261213001000_studio_brand_profiles.sql";
const pinnedHistory = "42fdefca7a467c5dcf54a263f959610a60a8c814e09171c08685e5eacb1acaae";

it("does not accept an apply mode, target or alternate history", () => {
  for (const arg of ["--apply", "--db-url", "--history"]) expect(() => print(arg)).toThrow(/accepts no arguments/);
});

it("checks a single recorded upgrade, its active definitions and its access boundaries", async () => {
  const { db } = await fixture();
  try {
    const source = (await readFile(proposal, "utf8")).replace(/\r\n/g, "\n");
    await db.exec(`create schema supabase_migrations;
      create table supabase_migrations.schema_migrations(version text primary key, name text, statements text[]);
      insert into supabase_migrations.schema_migrations
        select '20000101'||lpad(n::text,6,'0'), 'fixture_'||n, array['select '||n] from generate_series(1,21)n;`);
    // Entirely local. Substitute the test history in memory and verify the real pin rejects it.
    const rows = await db.query<{ digest: string }>(`select encode(sha256(convert_to(
      jsonb_agg(jsonb_build_array(version,name,1,encode(sha256(convert_to(statements[1],'UTF8')),'hex'))
      order by version)::text,'UTF8')), 'hex') as digest from supabase_migrations.schema_migrations`);
    const printed = print();
    const simulated = printed.replace(pinnedHistory, rows.rows[0].digest);
    const inspect = async (query = simulated) => {
      const reports = (await db.exec(query)).flatMap((result) => result.rows);
      expect(reports).toHaveLength(1);
      const report = reports[0].report as { blockers: string[] };
      expect(report).toMatchObject({
        decision: "HOLD",
        readOnly: true,
        proposalSha256: createHash("sha256").update(source).digest("hex"),
      });
      return report.blockers;
    };
    const version = await db.query<{ major: number }>(
      "select current_setting('server_version_num')::int / 10000 as major",
    );
    const platform = version.rows[0].major === 17 ? [] : ["postgres-major"];
    await db.exec(source);
    expect(await inspect()).toContain("migration-entry");
    await db.query(
      `insert into supabase_migrations.schema_migrations values ('20261213001000','studio_brand_profiles',array[$1::text])`,
      [source],
    );
    expect(await inspect(printed)).toContain("history-changed");
    expect(await inspect()).toEqual(platform);

    async function drift(change: string, expected: string, revert: string) {
      await db.exec(change);
      expect(await inspect()).toContain(expected);
      await db.exec(revert);
      expect(await inspect()).toEqual(platform);
    }
    await drift(
      "update supabase_migrations.schema_migrations set statements=array['edited'] where name='fixture_1'",
      "history-changed",
      "update supabase_migrations.schema_migrations set statements=array['select 1'] where name='fixture_1'",
    );
    await drift(
      "insert into supabase_migrations.schema_migrations values ('20261214001000','extra',array['select 1'])",
      "migration-entry",
      "delete from supabase_migrations.schema_migrations where name='extra'",
    );
    await db.exec(
      "update supabase_migrations.schema_migrations set statements=array['wrong'] where version='20261213001000'",
    );
    expect(await inspect()).toContain("migration-sql");
    await db.query(
      "update supabase_migrations.schema_migrations set statements=array[$1::text] where version='20261213001000'",
      [source.replace(/\n/g, "\r\n")],
    );
    expect(await inspect()).toEqual(platform);

    await drift(
      "grant select on public.studio_brand_profiles to authenticated",
      "catalog-mismatch",
      "revoke select on public.studio_brand_profiles from authenticated",
    );
    await drift(
      "grant select(profile) on public.studio_brand_profiles to anon",
      "profile-access",
      "revoke select(profile) on public.studio_brand_profiles from anon",
    );
    await drift(
      "alter table public.creators disable trigger studio_z_brand_cleanup",
      "catalog-mismatch",
      "alter table public.creators enable trigger studio_z_brand_cleanup",
    );
    await drift(
      "create function public.save_studio_brand(text) returns text language sql as $$select $1$$",
      "brand-routines",
      "drop function public.save_studio_brand(text)",
    );
    await drift(
      "alter function private.studio_brand_cleanup() set search_path=public",
      "brand-routines",
      "alter function private.studio_brand_cleanup() set search_path=''",
    );
    // The same name and function can still fire on the wrong account transition.
    const originalTrigger = await db.query<{ definition: string }>(
      "select pg_get_triggerdef(oid) as definition from pg_trigger where tgname='studio_z_brand_cleanup'",
    );
    await drift(
      `drop trigger studio_z_brand_cleanup on public.creators;
       create trigger studio_z_brand_cleanup after update of status on public.creators
       for each row when (new.status='active') execute function private.studio_brand_cleanup();`,
      "cleanup-condition",
      "drop trigger studio_z_brand_cleanup on public.creators; " + originalTrigger.rows[0].definition,
    );
    await drift(
      "alter table public.studio_brand_profiles alter column profile drop not null",
      "profile-columns",
      "alter table public.studio_brand_profiles alter column profile set not null",
    );
    await drift(
      "alter table public.studio_threads alter column brand_id set default gen_random_uuid()",
      "personal-default",
      "alter table public.studio_threads alter column brand_id drop default",
    );
    await drift(
      "alter table public.creators disable trigger studio_account_cleanup",
      "account-cleanup",
      "alter table public.creators enable trigger studio_account_cleanup",
    );

    await db.exec(`create or replace function private.studio_brand_cleanup() returns trigger
      language plpgsql security definer set search_path='' as $$ begin return new; end $$;`);
    expect(await inspect()).toContain("brand-routines");
  } finally {
    await db.close();
  }
}, 45000);
