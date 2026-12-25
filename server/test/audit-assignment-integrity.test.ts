// @vitest-environment node
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it } from "vitest";

const migrationPath = "supabase/migrations/20261225091000_audit_assignment_integrity.sql";
const workspaceId = "00000000-0000-4000-8000-000000000001";
const creatorId = "00000000-0000-4000-8000-000000000011";
const missionId = "00000000-0000-4000-8000-000000000021";
const submissionId = "00000000-0000-4000-8000-000000000031";
const databases: PGlite[] = [];

afterEach(async () => {
  await Promise.all(databases.splice(0).map((db) => db.close()));
});

async function assignmentDatabase() {
  const db = await PGlite.create("memory://");
  databases.push(db);
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create schema private;
    create function auth.uid() returns uuid language sql stable as $$ select '${creatorId}'::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select '{"role":"service_role"}'::jsonb $$;
    create function public.level_ordinal(level text) returns integer language sql immutable as $$
      select substring(level from 2)::integer + 1
    $$;
    create function private.valid_legacy_evidence(urls text[]) returns boolean language sql immutable as $$
      select urls is not null and cardinality(urls) > 0
    $$;
    create table public.creators (
      id uuid primary key, workspace_id uuid not null, level text not null default 'L0',
      xp integer not null default 0, status text not null default 'active'
    );
    create table public.creator_social_accounts (
      creator_id uuid not null, owner_verified boolean not null default false
    );
    create table public.missions (
      id uuid primary key, workspace_id uuid not null, slug text not null, title text not null,
      description text, mission_type text not null, category text, access_type text not null,
      required_level text not null, points_reward integer not null, cash_reward numeric,
      cpm_rate numeric, cpm_budget_pool numeric, deadline date, quota integer not null,
      filled integer not null default 0, deliverables text[], requirements text[], platforms text[],
      effort text, target_audience text, dos text[], donts text[], key_messages text[],
      reference_links text[], creator_workflow_mode text not null default 'legacy',
      fulfillment_required boolean not null default false, revision_limit smallint not null default 2,
      review_sla_hours integer not null default 48, revision_response_hours integer not null default 48,
      status text not null default 'active', published_at timestamptz, closed_at timestamptz,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now()
    );
    create table public.mission_submissions (
      id uuid primary key default gen_random_uuid(), mission_id uuid not null, creator_id uuid not null,
      workspace_id uuid not null, status text not null, xp_awarded integer not null default 0,
      points_awarded integer not null default 0, evidence_revision bigint not null default 0,
      resubmit_count smallint not null default 0, content_urls text[], submission_data jsonb,
      submitted_at timestamptz, review_deadline timestamptz, reviewed_at timestamptz,
      reviewer_notes text, unique (mission_id, creator_id)
    );
    create table public.mission_submission_events (
      id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
      mission_submission_id uuid not null, creator_id uuid not null, event text not null,
      previous_status text not null, reviewer_notes_snapshot text,
      points_snapshot integer not null default 0, xp_snapshot integer not null default 0,
      evidence_revision_snapshot bigint not null default 0, payload_hash text not null,
      request_id uuid not null, created_at timestamptz not null default now(),
      unique (mission_submission_id, request_id)
    );
    create table public.legacy_evidence_corrections (submission_id uuid, workspace_id uuid);
    create table public.mission_deliverable_templates (
      id uuid primary key default gen_random_uuid(), mission_id uuid not null, workspace_id uuid not null,
      title text not null, platform text not null, required boolean not null, position integer not null,
      draft_due_offset_hours integer
    );
    create table public.mission_deliverable_requirements (
      id uuid primary key, mission_deliverable_template_id uuid, workspace_id uuid,
      category text, requirement_text text, required boolean, position integer
    );
    create table public.mission_fulfillments (workspace_id uuid, mission_workflow_id uuid, status text);
    create table public.mission_workflows (
      id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
      mission_submission_id uuid not null unique, state text not null, accepted_at timestamptz,
      deadline timestamptz, fulfillment_required boolean not null, revision_limit integer not null,
      review_sla_hours integer not null, revision_response_hours integer not null
    );
    create table public.mission_work_items (
      id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
      mission_workflow_id uuid not null, source_template_id uuid, title text, platform text,
      requirements_snapshot jsonb, required boolean, position integer, deadline timestamptz, state text
    );
    create table public.mission_working_drafts (
      id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
      mission_work_item_id uuid not null
    );
    create table public.mission_workflow_events (
      id uuid primary key default gen_random_uuid(), workspace_id uuid, mission_workflow_id uuid,
      actor_type text, actor_id uuid, event_type text, entity_type text, entity_id uuid, metadata jsonb
    );
    create function private.refresh_mission_workflow_state(p_workflow uuid)
    returns public.mission_workflows language sql as $$
      select * from public.mission_workflows where id = p_workflow
    $$;
    create table public.audit_author_calls (payload jsonb);
    create function private.author_mission_workflow(
      p_mission_id uuid, p_mission jsonb, p_policy jsonb, p_templates jsonb
    ) returns jsonb language plpgsql as $$
    begin
      insert into public.audit_author_calls values (p_mission);
      return jsonb_build_object('id', p_mission_id);
    end;
    $$;
    insert into public.creators(id, workspace_id) values ('${creatorId}', '${workspaceId}');
    insert into public.missions
      (id, workspace_id, slug, title, mission_type, access_type, required_level,
       points_reward, quota, deadline)
    values
      ('${missionId}', '${workspaceId}', 'audit', 'Audit mission', 'ugc', 'open', 'L0',
       100, 5, (now() at time zone 'Asia/Hong_Kong')::date + 1);
  `);
  await db.exec(await readFile(migrationPath, "utf8"));
  return db;
}

async function rejected(db: PGlite, sql: string, values: unknown[], message: string) {
  const error = await db.query(sql, values).then(() => null, (reason: Error) => reason.message);
  expect(error).toContain(message);
}

describe("assignment and authoring integrity", () => {
  it("allows a rejection resubmission through the Hong Kong deadline day", async () => {
    const db = await assignmentDatabase();
    await db.exec("set timezone = 'Pacific/Kiritimati'");
    await db.query(`
      update public.missions
      set status = 'closed', deadline = (now() at time zone 'Asia/Hong_Kong')::date,
          review_sla_hours = 24
      where id = $1
    `, [missionId]);
    await db.query(`
      insert into public.mission_submissions
        (id, mission_id, creator_id, workspace_id, status, resubmit_count)
      values ($1, $2, $3, $4, 'rejected', 0)
    `, [submissionId, missionId, creatorId, workspaceId]);
    const row = (await db.query<{ status: string; resubmit_count: number }>(`
      select status, resubmit_count from public.resubmit_mission($1, $2, '{}'::jsonb, $3)
    `, [missionId, ["https://example.com/resubmitted"], "00000000-0000-4000-8000-000000000041"])).rows[0];
    expect(row).toEqual({ status: "submitted", resubmit_count: 1 });
  });

  it("uses the Hong Kong calendar for joining and applying", async () => {
    const db = await assignmentDatabase();
    await db.exec("set timezone = 'Pacific/Kiritimati'");
    await db.query("update public.missions set deadline=(now() at time zone 'Asia/Hong_Kong')::date where id=$1", [missionId]);
    const joined = await db.query<{ status: string }>("select status from public.join_mission($1)", [missionId]);
    expect(joined.rows[0]?.status).toBe("joined");
    await db.query("delete from public.mission_submissions where mission_id=$1", [missionId]);
    await db.exec("update public.missions set access_type='application', filled=0");
    const applied = await db.query<{ status: string }>("select status from public.apply_mission($1)", [missionId]);
    expect(applied.rows[0]?.status).toBe("applied");
  });

  it("enforces the deadline and configured SLA on a first submission", async () => {
    const db = await assignmentDatabase();
    await db.query(`
      insert into public.mission_submissions
        (id, mission_id, creator_id, workspace_id, status)
      values ($1, $2, $3, $4, 'joined')
    `, [submissionId, missionId, creatorId, workspaceId]);
    await db.query("update public.missions set status='closed', review_sla_hours=24 where id=$1", [missionId]);
    const row = (await db.query<{ status: string; elapsed_hours: string }>(`
      select status, round(extract(epoch from (review_deadline - submitted_at)) / 3600)::text as elapsed_hours
      from public.submit_mission($1, $2, '{}'::jsonb)
    `, [missionId, ["https://example.com/first"]] )).rows[0];
    expect(row).toEqual({ status: "submitted", elapsed_hours: "24" });

    await db.query(`
      update public.missions
      set status='active', deadline=(now() at time zone 'Asia/Hong_Kong')::date - 1
      where id=$1
    `, [missionId]);
    await db.query("update public.mission_submissions set status='joined' where id=$1", [submissionId]);
    await rejected(db, "select public.submit_mission($1,$2,'{}'::jsonb)", [missionId, ["https://example.com/late"]], "deadline_passed");
  });

  it("refuses to accept an application after the mission closes or expires", async () => {
    const db = await assignmentDatabase();
    await db.exec("update public.missions set access_type='application'");
    await db.query(`
      insert into public.mission_submissions(id, mission_id, creator_id, workspace_id, status)
      values ($1, $2, $3, $4, 'applied')
    `, [submissionId, missionId, creatorId, workspaceId]);
    await db.exec("update public.missions set status='closed'");
    await rejected(db, "select public.accept_application($1)", [submissionId], "closed");
    expect((await db.query<{ filled: number }>("select filled from public.missions")).rows[0]?.filled).toBe(0);
    await db.query(`
      update public.missions
      set status='active', deadline=(now() at time zone 'Asia/Hong_Kong')::date - 1
      where id=$1
    `, [missionId]);
    await rejected(db, "select public.accept_application($1)", [submissionId], "closed");
    expect((await db.query<{ filled: number }>("select filled from public.missions")).rows[0]?.filled).toBe(0);
  });

  it("rejects stale mission edits and engagement-locked changes inside the authoring transaction", async () => {
    const db = await assignmentDatabase();
    const updatedAt = "2026-12-25T00:00:00Z";
    await db.query("update public.missions set updated_at=$1 where id=$2", [updatedAt, missionId]);
    await rejected(db, "select public.author_mission_workflow($1,$2::jsonb,'{}'::jsonb,'[]'::jsonb)", [
      missionId, JSON.stringify({ expected_updated_at: "2026-12-25T00:00:01Z", title: "Stale write" }),
    ], "stale_edit");
    await db.exec("update public.missions set filled=1");
    await rejected(db, "select public.author_mission_workflow($1,$2::jsonb,'{}'::jsonb,'[]'::jsonb)", [
      missionId, JSON.stringify({ expected_updated_at: updatedAt, points_reward: 200 }),
    ], "engagement_locked");
    expect((await db.query<{ calls: number }>("select count(*)::int as calls from public.audit_author_calls")).rows[0]?.calls).toBe(0);

    await db.exec("update public.missions set filled=0");
    const saved = await db.query<{ id: string }>(
      "select result->>'id' as id from (select public.author_mission_workflow($1,$2::jsonb,'{}'::jsonb,'[]'::jsonb) result) saved",
      [missionId, JSON.stringify({ expected_updated_at: updatedAt, points_reward: 200 })],
    );
    expect(saved.rows[0]?.id).toBe(missionId);
    expect((await db.query<{ calls: number }>("select count(*)::int as calls from public.audit_author_calls")).rows[0]?.calls).toBe(1);
    expect((await db.query<{ points_reward: number }>("select points_reward from public.missions where id=$1", [missionId])).rows[0]?.points_reward).toBe(100);
  });

  it("sets a new active workflow deadline to the last instant of the Hong Kong calendar day", async () => {
    const db = await assignmentDatabase();
    const deadline = (await db.query<{ deadline: string }>("select deadline::text from public.missions where id=$1", [missionId])).rows[0]!.deadline;
    await db.exec("update public.missions set creator_workflow_mode='active_workspace'");
    await db.query("update public.mission_submissions set status='joined' where id=$1", [submissionId]);
    await db.query(`
      insert into public.mission_submissions(id, mission_id, creator_id, workspace_id, status)
      values ($1,$2,$3,$4,'joined') on conflict do nothing
    `, [submissionId, missionId, creatorId, workspaceId]);
    await db.query(`
      insert into public.mission_deliverable_templates
        (mission_id, workspace_id, title, platform, required, position)
      values ($1, $2, 'Reel', 'instagram', true, 0)
    `, [missionId, workspaceId]);
    const workflow = (await db.query<{ deadline: string }>(
      "select deadline::text from private.create_mission_workflow($1)", [submissionId])).rows[0]!.deadline;
    expect(new Date(workflow).toISOString()).toBe(`${deadline}T15:59:59.999Z`);
  });
});
