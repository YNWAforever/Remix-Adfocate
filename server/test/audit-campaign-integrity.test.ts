// @vitest-environment node
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it } from "vitest";

const migrationPath = "supabase/migrations/20261225090000_audit_campaign_integrity.sql";
const workspaceId = "00000000-0000-4000-8000-000000000001";
const homeWorkspaceId = "00000000-0000-4000-8000-000000000002";
const creatorA = "00000000-0000-4000-8000-000000000011";
const creatorB = "00000000-0000-4000-8000-000000000012";
const missionId = "00000000-0000-4000-8000-000000000021";
const campaignId = "00000000-0000-4000-8000-000000000031";
const submissionA = "00000000-0000-4000-8000-000000000041";
const submissionB = "00000000-0000-4000-8000-000000000042";
const databases: PGlite[] = [];

afterEach(async () => {
  await Promise.all(databases.splice(0).map((db) => db.close()));
});

async function campaignDatabase() {
  const db = await PGlite.create("memory://");
  databases.push(db);
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema private;
    create table public.creators (
      id uuid primary key, workspace_id uuid not null, xp integer not null default 0
    );
    create table public.campaigns (
      id uuid primary key, workspace_id uuid not null, slug text not null, title text not null,
      status text not null, goal_target integer not null, starts_at timestamptz not null,
      ends_at timestamptz not null, completion_bonus_points integer not null default 0,
      completion_bonus_xp integer not null default 0, prize_tiers jsonb not null default '[]',
      published_at timestamptz, closed_at timestamptz, settled_at timestamptz, updated_at timestamptz
    );
    create table public.mission_submissions (
      id uuid primary key, creator_id uuid not null, mission_id uuid not null, workspace_id uuid not null,
      status text not null, submitted_at timestamptz not null, reviewed_at timestamptz,
      quality_rating smallint
    );
    create table public.campaign_missions (
      campaign_id uuid not null, mission_id uuid not null, workspace_id uuid not null,
      added_at timestamptz not null default now(), removed_at timestamptz
    );
    create table public.campaign_participants (
      id uuid primary key default gen_random_uuid(), campaign_id uuid not null, creator_id uuid not null,
      workspace_id uuid not null, approved_count integer not null default 0,
      goal_reached_at timestamptz, bonus_granted_at timestamptz, prize_rank integer,
      prize_granted_at timestamptz, first_approved_at timestamptz, last_approved_at timestamptz,
      unique (campaign_id, creator_id)
    );
    create table public.workspace_budgets (
      workspace_id uuid primary key, balance numeric not null check (balance >= 0),
      enforced boolean not null default false, updated_at timestamptz
    );
    create table public.workspace_budget_transactions (
      workspace_id uuid, type text, delta numeric, balance_after numeric,
      source_ref text, description text
    );
    create table public.earnings_balances (
      creator_id uuid, workspace_id uuid, available numeric not null default 0,
      updated_at timestamptz, primary key (creator_id, workspace_id)
    );
    create table public.earnings_transactions (
      creator_id uuid, workspace_id uuid, type text, amount numeric,
      balance_after numeric, source_ref text unique, description text
    );
    create table public.point_balances (
      creator_id uuid, workspace_id uuid, balance integer not null default 0,
      updated_at timestamptz, primary key (creator_id, workspace_id)
    );
    create table public.point_transactions (
      creator_id uuid, workspace_id uuid, type text, delta integer,
      balance_after integer, source_ref text unique, description text
    );
    create table public.notifications (
      user_id uuid, workspace_id uuid, type text, entity_type text, entity_id uuid, data jsonb
    );
    insert into public.creators(id, workspace_id) values
      ('${creatorA}', '${homeWorkspaceId}'), ('${creatorB}', '${homeWorkspaceId}');
    insert into public.mission_submissions
      (id, creator_id, mission_id, workspace_id, status, submitted_at, reviewed_at)
    values
      ('${submissionA}', '${creatorA}', '${missionId}', '${workspaceId}', 'submitted',
       '2026-06-10T00:00:00Z', '2026-06-15T00:00:00Z'),
      ('${submissionB}', '${creatorB}', '${missionId}', '${workspaceId}', 'submitted',
       '2026-06-11T00:00:00Z', '2026-06-15T00:00:00Z');
  `);
  await db.exec(await readFile(migrationPath, "utf8"));
  await db.exec(`
    create trigger campaign_progress_on_approval
      after update of status on public.mission_submissions
      for each row execute function public.campaign_progress_on_approval();
  `);
  return db;
}

async function seedCampaign(db: PGlite, options: { status: string; prizeTiers: unknown[]; bonusPoints?: number }) {
  await db.query(`
    insert into public.campaigns
      (id, workspace_id, slug, title, status, goal_target, starts_at, ends_at,
       completion_bonus_points, prize_tiers)
    values ($1,$2,'audit','Audit campaign',$3,1,'2026-06-01T00:00:00Z','2026-06-30T00:00:00Z',$4,$5::jsonb)
  `, [campaignId, workspaceId, options.status, options.bonusPoints ?? 0, JSON.stringify(options.prizeTiers)]);
  await db.query(`
    insert into public.campaign_missions(campaign_id, mission_id, workspace_id, added_at)
    values ($1,$2,$3,'2026-06-01T00:00:00Z')
  `, [campaignId, missionId, workspaceId]);
}

describe("campaign integrity fixes", () => {
  it("does not enroll or pay a completion bonus before the campaign is published", async () => {
    const db = await campaignDatabase();
    await seedCampaign(db, { status: "draft", prizeTiers: [], bonusPoints: 100 });
    expect((await db.query<{ status: string }>("select status from public.campaigns")).rows[0]?.status).toBe("draft");
    await db.query("update public.mission_submissions set status='approved' where id=$1", [submissionA]);
    const participants = await db.query<{ count: number }>("select count(*)::int as count from public.campaign_participants");
    const ledger = await db.query<{ count: number }>("select count(*)::int as count from public.point_transactions");
    expect(participants.rows[0]?.count).toBe(0);
    expect(ledger.rows[0]?.count).toBe(0);

    await db.query("update public.campaigns set status='active', published_at='2026-06-01T00:00:00Z'");
    await db.query("update public.mission_submissions set status='submitted' where id=$1", [submissionA]);
    await db.query("update public.mission_submissions set status='approved', reviewed_at=clock_timestamp() where id=$1", [submissionA]);
    const active = await db.query<{ approved_count: number; bonus_granted_at: string | null }>(
      "select approved_count, bonus_granted_at from public.campaign_participants where creator_id=$1", [creatorA]);
    expect(active.rows[0]).toMatchObject({ approved_count: 1 });
    expect(active.rows[0]?.bonus_granted_at).not.toBeNull();
  }, 15_000);

  it("timestamps publication in the database rather than using a stale request timestamp", async () => {
    const db = await campaignDatabase();
    await seedCampaign(db, { status: "draft", prizeTiers: [], bonusPoints: 100 });
    await db.query("update public.mission_submissions set status='approved' where id=$1", [submissionA]);
    await db.query("update public.campaigns set status='active', published_at='2026-06-01T00:00:00Z'");
    expect((await db.query("select creator_id from public.rank_campaign($1)", [campaignId])).rows).toEqual([]);
    expect((await db.query("select published_at > '2026-06-15T00:00:00Z'::timestamptz as stamped_at_transition from public.campaigns")).rows)
      .toEqual([{ stamped_at_transition: true }]);
  }, 15_000);

  it("breaks a prize tie by the eligible goal crossing, not by a previously paid draft bonus", async () => {
    const db = await campaignDatabase();
    await seedCampaign(db, { status: "active", prizeTiers: [{ rank_from: 1, rank_to: 1, cash: 100 }], bonusPoints: 100 });
    await db.query("update public.campaigns set published_at='2026-06-16T00:00:00Z'");
    await db.query(`
      insert into public.campaign_participants
        (campaign_id, creator_id, workspace_id, approved_count, goal_reached_at, bonus_granted_at)
      values ($1,$2,$3,1,'2026-06-15T00:00:00Z','2026-06-15T00:00:00Z')
    `, [campaignId, creatorA, workspaceId]);
    await db.query("update public.mission_submissions set status='approved', quality_rating=4, reviewed_at='2026-06-17T00:00:00Z' where id=$1", [submissionB]);
    await db.query("update public.mission_submissions set status='approved', quality_rating=4, reviewed_at='2026-06-18T00:00:00Z' where id=$1", [submissionA]);
    await db.query("update public.campaigns set status='closed'");
    await db.query("select public.settle_campaign($1)", [campaignId]);
    expect((await db.query("select creator_id from public.earnings_transactions")).rows).toEqual([{ creator_id: creatorB }]);
  }, 15_000);

  it("does not pay against progress carried over from before publication", async () => {
    const db = await campaignDatabase();
    await seedCampaign(db, { status: "active", prizeTiers: [], bonusPoints: 100 });
    const oldApproval = "00000000-0000-4000-8000-000000000043";
    const oldMission = "00000000-0000-4000-8000-000000000022";
    await db.query("update public.campaigns set published_at='2026-06-16T00:00:00Z', goal_target=2");
    await db.query(`
      insert into public.campaign_missions(campaign_id, mission_id, workspace_id, added_at)
      values ($1,$2,$3,'2026-06-01T00:00:00Z')
    `, [campaignId, oldMission, workspaceId]);
    await db.query(`
      insert into public.mission_submissions
        (id, creator_id, mission_id, workspace_id, status, submitted_at, reviewed_at)
      values ($1,$2,$3,$4,'approved','2026-06-10T00:00:00Z','2026-06-15T00:00:00Z')
    `, [oldApproval, creatorA, oldMission, workspaceId]);
    await db.query(`
      insert into public.campaign_participants(campaign_id,creator_id,workspace_id,approved_count)
      values ($1,$2,$3,1)
    `, [campaignId, creatorA, workspaceId]);
    await db.query("update public.mission_submissions set status='approved', reviewed_at='2026-06-17T00:00:00Z' where id=$1", [submissionA]);
    expect((await db.query("select approved_count, bonus_granted_at from public.campaign_participants")).rows)
      .toEqual([{ approved_count: 1, bonus_granted_at: null }]);
    expect((await db.query("select delta from public.point_transactions")).rows).toEqual([]);
  }, 15_000);

  it("uses the same publication boundary for bonus eligibility and ranking", async () => {
    const db = await campaignDatabase();
    await seedCampaign(db, { status: "active", prizeTiers: [], bonusPoints: 100 });
    await db.query("update public.campaigns set published_at='2026-06-16T00:00:00Z'");
    await db.query("update public.mission_submissions set status='approved', reviewed_at='2026-06-15T23:59:59Z' where id=$1", [submissionA]);
    expect((await db.query("select delta from public.point_transactions")).rows).toEqual([]);
    expect((await db.query("select creator_id from public.rank_campaign($1)", [campaignId])).rows).toEqual([]);
    await db.query("update public.mission_submissions set status='approved', reviewed_at='2026-06-16T00:00:00Z' where id=$1", [submissionB]);
    expect((await db.query("select creator_id, delta from public.point_transactions")).rows)
      .toEqual([{ creator_id: creatorB, delta: 100 }]);
    expect((await db.query("select creator_id from public.rank_campaign($1)", [campaignId])).rows)
      .toEqual([{ creator_id: creatorB }]);
  }, 15_000);

  it.each([
    { balance: 0, enforced: false, expected: 0 },
    { balance: 200, enforced: false, expected: 200 },
    { balance: 200, enforced: true, expected: 100 },
  ])("settles a cash prize with balance=$balance and enforcement=$enforced", async ({ balance, enforced, expected }) => {
    const db = await campaignDatabase();
    await seedCampaign(db, { status: "closed", prizeTiers: [{ rank_from: 1, rank_to: 1, cash: 100, points: 0, xp: 0 }] });
    await db.query("insert into public.workspace_budgets(workspace_id,balance,enforced) values($1,$2,$3)", [workspaceId, balance, enforced]);
    await db.query("update public.mission_submissions set status='approved' where id=$1", [submissionA]);
    await db.query("select public.settle_campaign($1)", [campaignId]);
    const wallet = (await db.query<{ balance: string }>("select balance from public.workspace_budgets")).rows[0]?.balance;
    expect(Number(wallet)).toBe(expected);
    expect(Number((await db.query<{ paid: string }>("select sum(amount)::text paid from public.earnings_transactions")).rows[0]?.paid)).toBe(100);
    expect((await db.query<{ count: number }>("select count(*)::int as count from public.workspace_budget_transactions")).rows[0]?.count).toBe(enforced ? 1 : 0);
  }, 15_000);

  it("rolls back a settlement when its enforced wallet cannot pay", async () => {
    const db = await campaignDatabase();
    await seedCampaign(db, { status: "closed", prizeTiers: [{ rank_from: 1, rank_to: 1, cash: 100, points: 0, xp: 0 }] });
    await db.query("insert into public.workspace_budgets(workspace_id,balance,enforced) values($1,99,true)", [workspaceId]);
    await db.query("update public.mission_submissions set status='approved' where id=$1", [submissionA]);
    await expect(db.query("select public.settle_campaign($1)", [campaignId])).rejects.toThrow("insufficient_budget");
    expect((await db.query("select status, settled_at from public.campaigns")).rows).toEqual([{ status: "closed", settled_at: null }]);
    expect((await db.query("select balance from public.workspace_budgets")).rows).toEqual([{ balance: "99" }]);
    expect((await db.query("select amount from public.earnings_transactions")).rows).toEqual([]);
  }, 15_000);

  it("keeps ranking fixed after settlement when new in-window approvals arrive", async () => {
    const db = await campaignDatabase();
    await seedCampaign(db, { status: "closed", prizeTiers: [{ rank_from: 1, rank_to: 1, cash: 100, points: 0, xp: 0 }] });
    await db.query("update public.mission_submissions set status='approved', quality_rating=3 where id=$1", [submissionA]);
    await db.query("select public.settle_campaign($1)", [campaignId]);
    const rankSql = "select creator_id, rank, approved::int as approved, avg_quality::int as quality from public.rank_campaign($1)";
    const settled = await db.query(rankSql, [campaignId]);
    expect(settled.rows).toEqual([{ creator_id: creatorA, rank: 1, approved: 1, quality: 3 }]);
    await db.query("update public.mission_submissions set status='approved', quality_rating=5 where id=$1", [submissionB]);
    const after = await db.query(rankSql, [campaignId]);
    expect(after.rows).toEqual(settled.rows);
    expect((await db.query<{ creator_id: string; prize_rank: number }>(
      "select creator_id, prize_rank from public.campaign_participants where prize_granted_at is not null")).rows)
      .toEqual([{ creator_id: creatorA, prize_rank: 1 }]);
  }, 15_000);
});
