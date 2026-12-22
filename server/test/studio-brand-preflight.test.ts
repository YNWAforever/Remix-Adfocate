// @vitest-environment node
import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { compareSnapshots, snapshotQuery } from "../../scripts/studio-memory/restore.js";
import { actor, ws, fixture, studio } from "./helpers/integrations-fixture.js";

const printPlan = (...args: string[]) =>
  execFileSync(process.execPath, ["scripts/studio-memory/preflight.mjs", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

it("refuses a caller-specified target or execution mode", () => {
  expect(() => printPlan("--apply")).toThrow(/accepts no arguments/);
});

it("detects history drift, exposed calls and partial installations without changing the database", async () => {
  const query = printPlan();
  const { db } = await fixture();
  try {
    // The embedded fixture deliberately has no production ledger or user data.
    await db.exec(`
      create schema supabase_migrations;
      create table supabase_migrations.schema_migrations (version text primary key, name text, statements text[]);
      insert into supabase_migrations.schema_migrations
        select seq::text, 'fixture', array['select 1'] from generate_series(1,21) seq;
    `);
    const inspect = async () => {
      const results = await db.exec(query);
      const reports = results.flatMap((result) => result.rows);
      expect(reports).toHaveLength(1);
      const { report } = reports[0] as { report: { blockers: string[] } };
      expect(report).toMatchObject({ readOnly: true, decision: "HOLD", historyRows: 21 });
      return report.blockers;
    };
    const original = await studio(db, "create_thread", { title: "Retain this chat", topic: "creation" });
    // PGlite may run a different PostgreSQL major from the target and local Docker image.
    const version = await db.query<{ version: string }>("select version()");
    const expected = version.rows[0].version.startsWith("PostgreSQL 17.") ? [] : ["postgres-major"];
    expect(await inspect()).toEqual([...expected, "history-changed"]);
    await db.exec(`
      update supabase_migrations.schema_migrations set version='20261213001000' where version='21';
      grant execute on function public.studio_command(uuid,uuid,uuid,text,jsonb) to anon;
      alter table public.studio_threads add column brand_id uuid;
      alter table public.creators disable trigger studio_account_cleanup;
      create function public.save_studio_brand(text) returns text language sql as $$select $1$$;
    `);
    expect(await inspect()).toEqual(
      expect.arrayContaining([
        "history-changed",
        "already-recorded",
        "studio-routines",
        "account-cleanup",
        "brand-column-present",
        "brand-routines-present",
      ]),
    );
    const result = await db.query("select id from public.studio_threads");
    expect(result.rows).toEqual([{ id: original.id }]);
  } finally {
    await db.close();
  }
}, 45000);

it("detects a changed preference on restore even when all table counts match", async () => {
  const { db } = await fixture();
  try {
    const path = "supabase/proposals/studio-brand-profiles/20261213001000_studio_brand_profiles.sql";
    await db.exec(await readFile(path, "utf8"));
    await db.query("select public.save_studio_brand($1,$2,$2,0,$3::jsonb)", [
      ws,
      actor,
      JSON.stringify({ name: "Coffee", memories: ["短句"] }),
    ]);
    const capture = async () => {
      const { rows } = await db.query<{ relation_name: string; row_count: number; content_hash: string }>(
        snapshotQuery,
      );
      return rows.map((row) => [row.relation_name, row.row_count, row.content_hash].join("|"));
    };
    const before = await capture();
    expect(compareSnapshots(before, await capture()).studio_brand_profiles).toBe(1);
    expect(() => compareSnapshots(before, before.slice(1))).toThrow("recovery-inventory");
    await db.exec(`update public.studio_brand_profiles set profile=jsonb_set(profile,'{memories}','["長句"]')`);
    const changed = await capture();
    expect(() => compareSnapshots(before, changed)).toThrow("recovery-mismatch-studio_brand_profiles");
  } finally {
    await db.close();
  }
}, 45000);
