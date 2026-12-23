// @vitest-environment node
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { hasCapabilityValidator } from "../../scripts/release/preflight.js";

const directory = "supabase/proposals/campaign-settlement-budget";
const proposalPath = `${directory}/20261223002000_campaign_settlement_budget.sql`;
const text = async (path: string) => (await readFile(path, "utf8")).replace(/\r\n/g, "\n");
const settleFunction = (sql: string) => {
  const end = "grant execute on function public.settle_campaign(uuid) to service_role;";
  return sql.slice(sql.indexOf("create or replace function public.settle_campaign"), sql.indexOf(end) + end.length);
};
const currentFunction = async () => settleFunction(await text("supabase/migrations/20260805120000_review_hardening.sql"));

const ws = "00000000-0000-4000-8000-000000000001";
const creator = "00000000-0000-4000-8000-000000000011";
const campaign = "00000000-0000-4000-8000-000000000021";

/** In-process PostgreSQL holding only the tables settle_campaign touches. */
async function settle(fn: string, budget: { balance: number; enforced: boolean }) {
  const db = await PGlite.create("memory://");
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table public.campaigns(id uuid primary key, workspace_id uuid, slug text, title text, status text,
        prize_tiers jsonb, settled_at timestamptz, updated_at timestamptz);
      create table public.creators(id uuid primary key, workspace_id uuid, xp int default 0);
      create table public.campaign_participants(id uuid primary key default gen_random_uuid(), campaign_id uuid, creator_id uuid,
        workspace_id uuid, approved_count int, prize_rank int, prize_granted_at timestamptz, unique(campaign_id, creator_id));
      create table public.workspace_budgets(workspace_id uuid primary key, balance numeric check (balance >= 0), enforced boolean, updated_at timestamptz);
      create table public.workspace_budget_transactions(workspace_id uuid, type text, delta numeric, balance_after numeric, source_ref text, description text);
      create table public.earnings_balances(creator_id uuid, workspace_id uuid, available numeric, updated_at timestamptz, primary key(creator_id, workspace_id));
      create table public.earnings_transactions(creator_id uuid, workspace_id uuid, type text, amount numeric, balance_after numeric, source_ref text, description text);
      create table public.point_balances(creator_id uuid, workspace_id uuid, balance int, updated_at timestamptz, primary key(creator_id, workspace_id));
      create table public.point_transactions(creator_id uuid, workspace_id uuid, type text, delta int, balance_after int, source_ref text, description text);
      create table public.notifications(user_id uuid, workspace_id uuid, type text, entity_type text, entity_id uuid, data jsonb);
      create function public.rank_campaign(p_campaign uuid) returns table(creator_id uuid, approved int, rank int)
        language sql as $$ select '${creator}'::uuid, 3, 1 $$;
      insert into public.creators values('${creator}', '${ws}', 0);
      insert into public.campaigns values('${campaign}', '${ws}', 'c', 'C', 'closed', '[{"rank_from":1,"rank_to":1,"cash":100}]', null, null);
      insert into public.workspace_budgets values('${ws}', ${budget.balance}, ${budget.enforced}, null);`);
    await db.exec(fn);
    const error = await db.query("select public.settle_campaign($1)", [campaign]).then(() => null, (e: Error) => e.message);
    const one = async (sql: string) => Number(((await db.query<{ v: unknown }>(sql)).rows[0])?.v ?? 0);
    return {
      error,
      wallet: await one("select balance v from public.workspace_budgets"),
      paid: await one("select sum(amount) v from public.earnings_transactions"),
      debits: await one("select count(*) v from public.workspace_budget_transactions"),
    };
  } finally {
    await db.close();
  }
}

describe("campaign settlement budget proposal", () => {
  it("is pinned outside the active release", async () => {
    const manifest = JSON.parse(await text(`${directory}/manifest.json`));
    const release = JSON.parse(await text("supabase/release-manifest.json"));
    expect(manifest).toMatchObject({
      status: "proposed", version: "20261223002000", path: proposalPath, dependsOn: ["20260805120000"],
      sha256: createHash("sha256").update(await text(proposalPath)).digest("hex"),
    });
    expect(release.migrations.map((m: { version: string }) => m.version)).not.toContain(manifest.version);
    expect(manifest.capabilities.every(hasCapabilityValidator)).toBe(true);
  });

  it("changes only the cash debit condition", async () => {
    expect(settleFunction(await text(proposalPath)))
      .toBe((await currentFunction()).replace("if v_bgt_bal is not null then", "if v_bgt_enf is true then"));
  });

  it("settles without touching an unenforced wallet, which the current function cannot do", async () => {
    const budget = { balance: 10, enforced: false };
    expect((await settle(await currentFunction(), budget)).error).toMatch(/check constraint/);
    expect(await settle(await text(proposalPath), budget)).toEqual({ error: null, wallet: 10, paid: 100, debits: 0 });
  });

  it("still debits and caps an enforced wallet", async () => {
    const sql = await text(proposalPath);
    expect(await settle(sql, { balance: 150, enforced: true })).toEqual({ error: null, wallet: 50, paid: 100, debits: 1 });
    expect(await settle(sql, { balance: 10, enforced: true })).toEqual({ error: "insufficient_budget", wallet: 10, paid: 0, debits: 0 });
  });
});
