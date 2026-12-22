// @vitest-environment node
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
// @ts-expect-error The existing executable SQL parser has no declaration file.
import { topLevelStatements } from "../../scripts/audit/b2-bootstrap-profile.mjs";
import { hasCapabilityValidator } from "../../scripts/release/preflight.js";

// Runs the proposed functions over reduced tables. The real clock is used, so
// dates are computed by the database relative to the current Hong Kong day.
const directory = "supabase/proposals/mission-deadline-hkt";
const proposalPath = `${directory}/20261223003000_mission_deadline_hkt.sql`;
const workspace = "00000000-0000-4000-8000-0000000000aa";
const creator = "00000000-0000-4000-8000-000000000011";
const hkToday = "(now() at time zone 'Asia/Hong_Kong')::date";
const functions = ["private.join_mission(uuid)", "public.apply_mission(uuid)", "public.resubmit_mission(uuid,text[],jsonb,uuid)",
  "private.create_mission_workflow(uuid)", "public.redeem_gift(uuid)"];
let db: PGlite;
let before: unknown;
let bodiesBefore: Record<string, string>;

const base = `
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create schema private;
create function auth.uid() returns uuid language sql stable as $$select '${creator}'::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select '{"role":"authenticated"}'::jsonb$$;
create table public.creators(id uuid primary key,workspace_id uuid,level text default 'L0',xp integer default 0);
create table public.creator_social_accounts(creator_id uuid,owner_verified boolean);
create table public.missions(id uuid primary key default gen_random_uuid(),workspace_id uuid default '${workspace}',status text default 'active',
  access_type text default 'open',deadline date,required_level text default 'L0',quota integer default 9,filled integer default 0,
  creator_workflow_mode text default 'active_workspace',fulfillment_required boolean default false,revision_limit smallint default 2,
  review_sla_hours integer default 48,revision_response_hours integer default 48);
create table public.mission_submissions(id uuid primary key default gen_random_uuid(),mission_id uuid,creator_id uuid,workspace_id uuid,status text,
  xp_awarded integer default 0,points_awarded integer default 0,evidence_revision bigint default 0,resubmit_count smallint default 0,
  content_urls text[],submission_data jsonb,submitted_at timestamptz,review_deadline timestamptz,reviewed_at timestamptz,reviewer_notes text,
  unique(mission_id,creator_id));
create table public.mission_submission_events(id uuid primary key default gen_random_uuid(),workspace_id uuid,mission_submission_id uuid,creator_id uuid,
  event text,previous_status text,reviewer_notes_snapshot text,points_snapshot integer,xp_snapshot integer,evidence_revision_snapshot bigint,
  payload_hash text,request_id uuid);
create table public.mission_workflows(id uuid primary key default gen_random_uuid(),workspace_id uuid,mission_submission_id uuid unique,state text,
  accepted_at timestamptz,deadline timestamptz,fulfillment_required boolean,revision_limit integer,review_sla_hours integer,revision_response_hours integer);
create table public.mission_deliverable_templates(id uuid primary key default gen_random_uuid(),mission_id uuid,workspace_id uuid,required boolean default true,
  title text default 'Post',platform text default 'instagram',position integer default 0,draft_due_offset_hours integer);
create table public.mission_deliverable_requirements(id uuid,mission_deliverable_template_id uuid,workspace_id uuid,category text,requirement_text text,required boolean,position integer);
create table public.mission_work_items(id uuid primary key default gen_random_uuid(),workspace_id uuid,mission_workflow_id uuid,source_template_id uuid,
  title text,platform text,requirements_snapshot jsonb,required boolean,position integer,deadline timestamptz,state text);
create table public.mission_working_drafts(workspace_id uuid,mission_work_item_id uuid);
create table public.mission_fulfillments(workspace_id uuid,mission_workflow_id uuid,status text);
create table public.mission_workflow_events(workspace_id uuid,mission_workflow_id uuid,actor_type text,actor_id uuid,event_type text,entity_type text,entity_id uuid,metadata jsonb);
create function private.refresh_mission_workflow_state(p_workflow uuid) returns public.mission_workflows language sql as $$select * from public.mission_workflows where id=p_workflow$$;
create function private.valid_legacy_evidence(p_urls text[]) returns boolean language sql as $$select true$$;
create table public.redemption_gifts(id uuid primary key default gen_random_uuid(),workspace_id uuid default '${workspace}',status text default 'available',
  points_cost integer default 10,stock_remaining integer default 5,valid_from date,valid_to date,name text default 'Gift');
create table public.redemption_codes(id uuid primary key default gen_random_uuid(),gift_id uuid,code text default 'CODE',status text default 'available',issued_to uuid,issued_at timestamptz);
create table public.point_balances(creator_id uuid,workspace_id uuid,balance integer,updated_at timestamptz);
create table public.point_transactions(creator_id uuid,workspace_id uuid,type text,delta integer,balance_after integer,source_ref text,description text);
create table public.redemptions(id uuid primary key default gen_random_uuid(),creator_id uuid,workspace_id uuid,gift_id uuid,code_id uuid,code text,points_spent integer,status text);
insert into public.creators(id,workspace_id) values('${creator}','${workspace}');
insert into public.point_balances values('${creator}','${workspace}',100,now());
`;

async function loadLatest(file: string, name: string) {
  const statements = topLevelStatements(await readFile(`supabase/migrations/${file}`, "utf8")) as string[];
  await db.exec(statements.filter((sql) => sql.toLowerCase().startsWith(`create or replace function ${name}(`)).at(-1)!);
}
const bodies = async () => Object.fromEntries((await db.query<{ name: string; body: string }>(
  "select p.pronamespace::regnamespace || '.' || p.proname as name, replace(p.prosrc, E'\\r\\n', E'\\n') as body from pg_proc p where p.oid = any($1::regprocedure[])", [functions]))
  .rows.map((row) => [row.name, row.body]));
const attributes = async () => (await db.query(`select p.oid::regprocedure::text as name,p.proacl::text,p.prosecdef,p.proconfig,p.provolatile,
  pg_get_function_result(p.oid) as result from pg_proc p where p.oid = any($1::regprocedure[]) order by 1`, [functions])).rows;
async function id(sql: string): Promise<string> { return (await db.query<{ id: string }>(sql)).rows[0]!.id; }
const mission = (offset: number, access = "open", mode = "active_workspace") =>
  id(`insert into public.missions(deadline,access_type,creator_workflow_mode) values(${hkToday}+(${offset}),'${access}','${mode}') returning id`);
async function refused(sql: string, params: unknown[], message: string) {
  await db.exec("savepoint refused");
  await expect(db.query(sql, params)).rejects.toThrow(message);
  await db.exec("rollback to savepoint refused");
}

beforeAll(async () => {
  db = await (await import("@electric-sql/pglite")).PGlite.create("memory://");
  await db.exec(base);
  await loadLatest("0005_mission_submissions.sql", "public.level_ordinal");
  // The live version: the XP change in 20261113090001 is held and must not ship with this file.
  await loadLatest("20260805120000_review_hardening.sql", "private.join_mission");
  await loadLatest("0017_social_verification.sql", "public.apply_mission");
  await loadLatest("20261113090000_creator_resubmission.sql", "public.resubmit_mission");
  await loadLatest("20260715163350_active_mission_workspace.sql", "private.create_mission_workflow");
  await loadLatest("0006_redemption.sql", "public.redeem_gift");
  await db.exec(`revoke all on function private.join_mission(uuid),private.create_mission_workflow(uuid) from public;
    revoke all on function public.apply_mission(uuid),public.resubmit_mission(uuid,text[],jsonb,uuid),public.redeem_gift(uuid) from public;
    grant execute on function public.apply_mission(uuid),public.resubmit_mission(uuid,text[],jsonb,uuid),public.redeem_gift(uuid) to authenticated,service_role;`);
  before = await attributes();
  bodiesBefore = await bodies();
  await db.exec(await readFile(proposalPath, "utf8"));
}, 60000);
beforeEach(async () => { await db.exec("begin"); });
afterEach(async () => { await db?.exec("rollback"); });
afterAll(async () => { await db?.close(); });

it("is an inactive, hash-pinned proposal", async () => {
  const proposal = JSON.parse(await readFile(`${directory}/manifest.json`, "utf8"));
  const release = JSON.parse(await readFile("supabase/release-manifest.json", "utf8"));
  const versions = release.migrations.map((entry: { version: string }) => entry.version);
  const sql = (await readFile(proposalPath, "utf8")).replace(/\r\n/g, "\n");
  expect(proposal).toMatchObject({ status: "proposed", path: proposalPath, version: "20261223003000", sha256: createHash("sha256").update(sql).digest("hex") });
  expect(versions).not.toContain(proposal.version);
  expect(versions).toEqual(expect.arrayContaining(proposal.dependsOn));
  expect(proposal.capabilities.filter((name: string) => !hasCapabilityValidator(name))).toEqual([]);
});

it("keeps every grant, search path, definer flag and return type", async () => {
  expect(before).toHaveLength(functions.length);
  expect(await attributes()).toEqual(before);
});

it("changes only the date expressions", async () => {
  const dateOnly = (body: string) => body
    .replaceAll("(now() at time zone 'Asia/Hong_Kong')::date", "current_date")
    .replace(/--.*$/gm, "").replace(/\s+/g, " ");
  const after = await bodies();
  for (const name of ["private.join_mission", "public.apply_mission", "public.redeem_gift"]) {
    expect(after[name]).not.toBe(bodiesBefore[name]);
    expect(dateOnly(after[name]!)).toBe(dateOnly(bodiesBefore[name]!));
  }
});

it.each(["legacy", "active_workspace"])("still awards 10 XP for joining a %s mission", async (mode) => {
  const { rows } = await db.query("select xp_awarded from private.join_mission($1)", [await mission(0, "open", mode)]);
  expect(rows).toEqual([{ xp_awarded: 10 }]);
  expect((await db.query("select xp from public.creators where id=$1", [creator])).rows).toEqual([{ xp: 10 }]);
});

it("refuses to run once the XP change is live, and leaves it in place", async () => {
  await loadLatest("20261113090001_active_assignment_xp_neutrality.sql", "private.join_mission");
  const live = await bodies();
  const sql = (await readFile(proposalPath, "utf8")).replace(/^(begin|commit);\r?$/gm, "");
  await db.exec("savepoint refused");
  await expect(db.exec(sql)).rejects.toThrow("unexpected_join_mission_version");
  await db.exec("rollback to savepoint refused");
  expect(await bodies()).toEqual(live);
});

// The session time zone moves current_date but must not move the Hong Kong day.
describe.each(["UTC", "Etc/GMT+12", "Pacific/Kiritimati"])("Hong Kong day boundary with session time zone %s", (zone) => {
  beforeEach(async () => { await db.exec(`set local time zone '${zone}'`); });

  it("joins and applies through the deadline day only", async () => {
    await db.query("select private.join_mission($1)", [await mission(0)]);
    await db.query("select public.apply_mission($1)", [await mission(0, "application")]);
    await refused("select private.join_mission($1)", [await mission(-1)], "closed");
    await refused("select public.apply_mission($1)", [await mission(-1, "application")], "closed");
  });

  it("gives a workflow created on the deadline day until the end of that day", async () => {
    const target = await mission(0);
    await db.query("insert into public.mission_deliverable_templates(mission_id,workspace_id) values($1,$2)", [target, workspace]);
    const submission = await id(`select id from private.join_mission('${target}')`);
    await db.query("select private.create_mission_workflow($1)", [submission]);
    const { rows } = await db.query(`select w.deadline > now() as open, i.deadline = w.deadline as item_matches,
      (w.deadline at time zone 'Asia/Hong_Kong')::date = ${hkToday} as same_day,
      w.deadline + interval '1 microsecond' = ((${hkToday} + 1)::timestamp at time zone 'Asia/Hong_Kong') as ends_at_midnight
      from public.mission_workflows w join public.mission_work_items i on i.mission_workflow_id = w.id where w.mission_submission_id = $1`, [submission]);
    expect(rows).toEqual([{ open: true, item_matches: true, same_day: true, ends_at_midnight: true }]);
  });

  it("leaves a workflow without a mission deadline open-ended", async () => {
    const target = await id("insert into public.missions default values returning id");
    await db.query("insert into public.mission_deliverable_templates(mission_id,workspace_id) values($1,$2)", [target, workspace]);
    const submission = await id(`select id from private.join_mission('${target}')`);
    await db.query("select private.create_mission_workflow($1)", [submission]);
    expect((await db.query("select deadline from public.mission_workflows where mission_submission_id=$1", [submission])).rows).toEqual([{ deadline: null }]);
  });

  it("resubmits through the deadline day only", async () => {
    const sql = "select public.resubmit_mission($1,array['https://example.test/a'],'{}'::jsonb,$2)";
    const rejected = async (offset: number) => {
      const target = await mission(offset, "open", "legacy");
      await db.query("insert into public.mission_submissions(mission_id,creator_id,workspace_id,status) values($1,$2,$3,'rejected')", [target, creator, workspace]);
      return [target, randomUUID()];
    };
    await db.query(sql, await rejected(0));
    await refused(sql, await rejected(-1), "deadline_passed");
  });

  it("redeems gifts from the first through the last valid day", async () => {
    const gift = async (from: number, until: number) => {
      const target = await id(`insert into public.redemption_gifts(valid_from,valid_to) values(${hkToday}+(${from}),${hkToday}+(${until})) returning id`);
      await db.query("insert into public.redemption_codes(gift_id) values($1)", [target]);
      return [target];
    };
    const sql = "select public.redeem_gift($1)";
    await db.query(sql, await gift(0, 0));
    await refused(sql, await gift(-2, -1), "closed");
    await refused(sql, await gift(1, 2), "closed");
  });
});
