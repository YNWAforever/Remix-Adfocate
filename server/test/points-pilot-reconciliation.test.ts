// @vitest-environment node
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { openOriginalWorkflowFixture } from "./helpers/controlled-pilot-original-workflow.js";

const workspaceId = "00000000-0000-4000-8000-000000001001";
const missionId = "00000000-0000-4000-8000-000000001002";
const missionTemplateId = "00000000-0000-4000-8000-000000001003";
const operatorId = "00000000-0000-4000-8000-000000001004";
const creatorIds = [
  "00000000-0000-4000-8000-000000001101",
  "00000000-0000-4000-8000-000000001102",
  "00000000-0000-4000-8000-000000001103",
  "00000000-0000-4000-8000-000000001104",
  "00000000-0000-4000-8000-000000001105",
  "00000000-0000-4000-8000-000000001106",
];
const submissionId = "00000000-0000-4000-8000-000000001201";
const workflowId = "00000000-0000-4000-8000-000000001301";
const contractId = "00000000-0000-4000-8000-000000001401";
const workItemId = "00000000-0000-4000-8000-000000001501";
const decisionId = "00000000-0000-4000-8000-000000001601";
const pendingRewardId = "00000000-0000-4000-8000-000000001701";
const campaignId = "00000000-0000-4000-8000-000000002001";
const participantId = "00000000-0000-4000-8000-000000002101";

type Report = {
  status: string;
  scope: { workspaceId: string; missionId: string };
  roster: { configuredDistinct: number; invalidEntries: number; admittedCreators: number };
  mission: { pointsReward: number; cashReward: number; expectedWorkflowDeadline: string };
  findingCounts: Record<string, number>;
  findings: Array<{ code: string; entityId: string | null; details: Record<string, unknown> }>;
  metrics: Record<string, number>;
};

async function runReport(
  db: Awaited<ReturnType<typeof openOriginalWorkflowFixture>>,
  roster = creatorIds,
  since = "",
) {
  await db.query("select set_config('adfocate.workspace_id',$1,false)", [workspaceId]);
  await db.query("select set_config('adfocate.mission_id',$1,false)", [missionId]);
  await db.query("select set_config('adfocate.roster_ids',$1,false)", [roster.join(",")]);
  await db.query("select set_config('adfocate.since',$1,false)", [since]);
  const result = await db.query<{ reconciliation: Report }>(
    await readFile("docs/operations/points-pilot-reconciliation.sql", "utf8"),
  );
  return result.rows[0]!.reconciliation;
}

async function seedClean(db: Awaited<ReturnType<typeof openOriginalWorkflowFixture>>) {
  await db.query("insert into public.workspaces(id,slug,name) values($1,'points-pilot','Points pilot')", [workspaceId]);
  await db.query("insert into auth.users(id) values($1)", [operatorId]);
  for (const creatorId of creatorIds) {
    await db.query("insert into auth.users(id) values($1)", [creatorId]);
    await db.query("insert into public.creators(id,workspace_id) values($1,$2)", [creatorId, workspaceId]);
    await db.query("insert into public.point_balances(creator_id,workspace_id,balance) values($1,$2,0)", [creatorId, workspaceId]);
  }
  await db.query(`
    insert into public.missions(
      id,workspace_id,slug,title,mission_type,access_type,points_reward,cash_reward,
      deadline,quota,filled,status,creator_workflow_mode,updated_at
    ) values(
      $1,$2,'points-pilot','Points pilot','ugc','application',200,0,
      ((now() at time zone 'Asia/Hong_Kong')::date + 10),6,0,'draft','legacy','2026-12-25T00:00:00Z'
    )
  `, [missionId, workspaceId]);
}

it("reports a clean points-only roster as ready for owner review", async () => {
  const db = await openOriginalWorkflowFixture();
  try {
    await seedClean(db);
    const report = await runReport(db);
    expect(report.findings).toEqual([]);
    expect(report.findingCounts).toEqual({});
    expect(report.status).toBe("READY_FOR_OWNER_REVIEW");
    expect(report.roster).toMatchObject({ configuredDistinct: 6, invalidEntries: 0, admittedCreators: 0 });
    expect(report.mission).toMatchObject({ pointsReward: 200, cashReward: 0 });
  } finally {
    await db.close();
  }
}, 30_000);

it("reports a clean live cohort created through the workflow RPC as ready for owner review", async () => {
  const db = await openOriginalWorkflowFixture();
  try {
    await seedClean(db);
    await db.query(`
      update public.missions
      set status='active', creator_workflow_mode='active_workspace', filled=6
      where id=$1
    `, [missionId]);
    await db.query(`
      insert into public.mission_deliverable_templates(
        id,workspace_id,mission_id,title,platform,position,required
      ) values($1,$2,$3,'Reel','instagram',0,true)
    `, [missionTemplateId, workspaceId, missionId]);
    for (const [index, creatorId] of creatorIds.entries()) {
      const submission = `00000000-0000-4000-8000-0000000030${String(index + 1).padStart(2, "0")}`;
      await db.query(`
        insert into public.mission_submissions(id,workspace_id,mission_id,creator_id,status)
        values($1,$2,$3,$4,'joined')
      `, [submission, workspaceId, missionId, creatorId]);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [creatorId]);
      const workflow = await db.query<{ id: string }>(
        "select (public.create_mission_workflow($1)).id as id",
        [submission],
      );
      expect(workflow.rows[0]?.id).toBeTruthy();
      await db.query(`
        insert into public.mission_reward_contracts(
          workspace_id,mission_workflow_id,mission_submission_id,mission_id,
          points_amount,cash_amount,currency,xp_amount,source,source_mission_updated_at
        ) values($1,$2,$3,$4,200,0,'HKD',0,'join','2026-12-25T00:00:00Z')
      `, [workspaceId, workflow.rows[0]!.id, submission, missionId]);
    }

    const report = await runReport(db);
    expect(report.findings).toEqual([]);
    expect(report.status).toBe("READY_FOR_OWNER_REVIEW");
    expect(report.roster.admittedCreators).toBe(6);
    expect(report.metrics.workflows).toBe(6);
  } finally {
    await db.close();
  }
}, 30_000);

it("detects payout, roster, reward-ledger and deadline anomalies without mutating them", async () => {
  const db = await openOriginalWorkflowFixture();
  try {
    await seedClean(db);
    await db.query(`
      update public.missions
      set status='active', creator_workflow_mode='active_workspace', filled=1
      where id=$1
    `, [missionId]);
    await db.query(`
      insert into public.mission_deliverable_templates(
        id,workspace_id,mission_id,title,platform,position,required
      ) values($1,$2,$3,'Reel','instagram',0,true)
    `, [missionTemplateId, workspaceId, missionId]);
    await db.query(`
      insert into public.mission_submissions(id,workspace_id,mission_id,creator_id,status)
      values($1,$2,$3,$4,'joined')
    `, [submissionId, workspaceId, missionId, creatorIds[0]]);
    await db.query(`
      insert into public.mission_workflows(
        id,workspace_id,mission_submission_id,state,accepted_at,deadline,
        fulfillment_required,revision_limit,review_sla_hours,revision_response_hours
      )
      select $1,$2,$3,'reward_pending',now(),
             (deadline::timestamp at time zone 'UTC'),
             false,2,48,48
      from public.missions where id=$4
    `, [workflowId, workspaceId, submissionId, missionId]);
    await db.query(`
      insert into public.mission_reward_contracts(
        id,workspace_id,mission_workflow_id,mission_submission_id,mission_id,
        points_amount,cash_amount,currency,xp_amount,source,source_mission_updated_at
      ) values($1,$2,$3,$4,$5,200,0,'HKD',0,'join','2026-12-25T00:00:00Z')
    `, [contractId, workspaceId, workflowId, submissionId, missionId]);
    await db.query(`
      insert into public.mission_work_items(
        id,workspace_id,mission_workflow_id,source_template_id,title,platform,
        deadline,state,required,position
      )
      select $1,$2,$3,$4,'Reel','instagram',
             (deadline::timestamp at time zone 'UTC'),'drafting',true,0
      from public.missions where id=$5
    `, [workItemId, workspaceId, workflowId, missionTemplateId, missionId]);
    await db.query(`
      insert into public.mission_completion_decisions(
        id,workspace_id,mission_workflow_id,decision_kind,reward_contract_id,
        workflow_revision,required_item_count,verified_required_item_count,
        evidence_snapshot,decided_by,decided_at,idempotency_key,request_hash
      ) values(
        $1,$2,$3,'approved',$4,1,1,1,'{}'::jsonb,$5,now(),
        '00000000-0000-4000-8000-000000001602','audit-fixture'
      )
    `, [decisionId, workspaceId, workflowId, contractId, operatorId]);
    await db.query(`
      insert into public.mission_pending_rewards(
        id,workspace_id,mission_workflow_id,mission_submission_id,creator_id,mission_id,
        reward_contract_id,completion_decision_id,points_amount,cash_amount,currency,xp_amount,
        status,settled_at,settled_by,settlement_idempotency_key
      ) values(
        $1,$2,$3,$4,$5,$6,$7,$8,200,0,'HKD',0,
        'settled',now(),$9,'00000000-0000-4000-8000-000000001702'
      )
    `, [pendingRewardId, workspaceId, workflowId, submissionId, creatorIds[0], missionId, contractId, decisionId, operatorId]);

    await db.query(`
      insert into public.campaigns(
        id,workspace_id,slug,title,status,starts_at,ends_at,goal_target,
        completion_bonus_points,prize_tiers
      ) values(
        $1,$2,'draft-bonus','Draft bonus','draft',
        now()-interval '1 day',now()+interval '1 day',1,100,
        '[{"rank_from":1,"rank_to":1,"points":50,"cash":100,"xp":0}]'::jsonb
      )
    `, [campaignId, workspaceId]);
    await db.query(`
      insert into public.campaign_participants(
        id,campaign_id,creator_id,workspace_id,approved_count,goal_reached_at,
        bonus_granted_at,prize_rank,prize_granted_at
      ) values($1,$2,$3,$4,1,now(),now(),1,now())
    `, [participantId, campaignId, creatorIds[0], workspaceId]);
    await db.query(`
      insert into public.point_transactions(
        creator_id,workspace_id,type,delta,balance_after,source_ref
      ) values($1,$2,'bonus',80,80,$3)
    `, [creatorIds[0], workspaceId, `campaign_bonus:${campaignId}:${creatorIds[0]}`]);
    await db.query("update public.point_balances set balance=80 where creator_id=$1 and workspace_id=$2", [creatorIds[0], workspaceId]);
    await db.query("insert into public.workspace_budgets(workspace_id,balance,enforced) values($1,0,false)", [workspaceId]);
    await db.query(`
      insert into public.workspace_budget_transactions(workspace_id,type,delta,balance_after,source_ref)
      values($1,'topup',100,100,'fixture_topup'),($1,'debit',-100,0,'campaign_prize:'||$2||':'||$3::text)
    `, [workspaceId, campaignId, creatorIds[0]]);

    const before = await db.query("select (select count(*) from public.mission_pending_rewards)::int rewards, (select count(*) from public.point_transactions)::int tx, (select count(*) from public.campaign_participants)::int participants");
    const report = await runReport(db);
    const after = await db.query("select (select count(*) from public.mission_pending_rewards)::int rewards, (select count(*) from public.point_transactions)::int tx, (select count(*) from public.campaign_participants)::int participants");

    expect(report.status).toBe("HOLD");
    expect(report.findingCounts).toMatchObject({
      mission_reward_points_missing: 1,
      workflow_deadline_mismatch: 1,
      work_item_deadline_mismatch: 1,
      campaign_bonus_before_publication: 1,
      campaign_bonus_ledger_prepublication: 1,
      campaign_bonus_ledger_mismatch: 1,
      campaign_prize_ledger_mismatch: 1,
      budget_debit_without_enforcement: 1,
    });
    const deadline = report.findings.find((finding) => finding.code === "workflow_deadline_mismatch");
    expect(deadline?.details.legacyUtcMidnight).toBe(true);
    expect(after.rows).toEqual(before.rows);
  } finally {
    await db.close();
  }
}, 30_000);

it("flags an out-of-roster admission and an invalid roster size", async () => {
  const db = await openOriginalWorkflowFixture();
  try {
    await seedClean(db);
    const outsider = "00000000-0000-4000-8000-000000001199";
    await db.query("insert into auth.users(id) values($1)", [outsider]);
    await db.query("insert into public.creators(id,workspace_id) values($1,$2)", [outsider, workspaceId]);
    await db.query("insert into public.point_balances(creator_id,workspace_id,balance) values($1,$2,0)", [outsider, workspaceId]);
    await db.query(`
      insert into public.mission_submissions(id,workspace_id,mission_id,creator_id,status)
      values('00000000-0000-4000-8000-000000001209',$1,$2,$3,'joined')
    `, [workspaceId, missionId, outsider]);
    await db.query("update public.missions set filled=1 where id=$1", [missionId]);

    const report = await runReport(db, creatorIds.slice(0, 5));
    expect(report.findingCounts.admission_outside_roster).toBe(1);
    expect(report.findings.find((finding) => finding.code === "admission_outside_roster")?.details)
      .toMatchObject({ creatorId: outsider, status: "joined" });

    const smallRoster = await runReport(db, creatorIds.slice(0, 4));
    expect(smallRoster.findingCounts.roster_size_out_of_bounds).toBe(1);
  } finally {
    await db.close();
  }
}, 30_000);

it("flags a misdirected and wrong-type reward credit plus unexpected cash ledger rows", async () => {
  const db = await openOriginalWorkflowFixture();
  try {
    await seedClean(db);
    await db.query(`
      update public.missions
      set status='active', creator_workflow_mode='active_workspace', filled=1
      where id=$1
    `, [missionId]);
    await db.query(`
      insert into public.mission_submissions(id,workspace_id,mission_id,creator_id,status)
      values($1,$2,$3,$4,'joined')
    `, [submissionId, workspaceId, missionId, creatorIds[0]]);
    await db.query(`
      insert into public.mission_workflows(
        id,workspace_id,mission_submission_id,state,accepted_at,deadline,
        fulfillment_required,revision_limit,review_sla_hours,revision_response_hours
      )
      select $1,$2,$3,'reward_pending',now(),
             ((deadline + 1)::timestamp at time zone 'Asia/Hong_Kong') - interval '1 microsecond',
             false,2,48,48
      from public.missions where id=$4
    `, [workflowId, workspaceId, submissionId, missionId]);
    await db.query(`
      insert into public.mission_deliverable_templates(
        id,workspace_id,mission_id,title,platform,position,required
      ) values($1,$2,$3,'Reel','instagram',0,true)
    `, [missionTemplateId, workspaceId, missionId]);
    await db.query(`
      insert into public.mission_work_items(
        id,workspace_id,mission_workflow_id,source_template_id,title,platform,
        deadline,state,required,position
      )
      select $1,$2,$3,$4,'Reel','instagram',deadline,'proof_verified',true,0
      from public.mission_workflows where id=$3
    `, [workItemId, workspaceId, workflowId, missionTemplateId]);
    await db.query(`
      insert into public.mission_reward_contracts(
        id,workspace_id,mission_workflow_id,mission_submission_id,mission_id,
        points_amount,cash_amount,currency,xp_amount,source,source_mission_updated_at
      ) values($1,$2,$3,$4,$5,200,0,'HKD',0,'join','2026-12-25T00:00:00Z')
    `, [contractId, workspaceId, workflowId, submissionId, missionId]);
    await db.query(`
      insert into public.mission_completion_decisions(
        id,workspace_id,mission_workflow_id,decision_kind,reward_contract_id,
        workflow_revision,required_item_count,verified_required_item_count,
        evidence_snapshot,decided_by,decided_at,idempotency_key,request_hash
      ) values(
        $1,$2,$3,'approved',$4,1,0,0,'{}'::jsonb,$5,now(),
        '00000000-0000-4000-8000-000000001612','audit-fixture'
      )
    `, [decisionId, workspaceId, workflowId, contractId, operatorId]);
    await db.query(`
      insert into public.mission_pending_rewards(
        id,workspace_id,mission_workflow_id,mission_submission_id,creator_id,mission_id,
        reward_contract_id,completion_decision_id,points_amount,cash_amount,currency,xp_amount,
        status,settled_at,settled_by,settlement_idempotency_key
      ) values(
        $1,$2,$3,$4,$5,$6,$7,$8,200,0,'HKD',0,
        'settled',now(),$9,'00000000-0000-4000-8000-000000001712'
      )
    `, [pendingRewardId, workspaceId, workflowId, submissionId, creatorIds[0], missionId, contractId, decisionId, operatorId]);
    await db.query(`
      insert into public.point_transactions(
        creator_id,workspace_id,type,delta,balance_after,source_ref
      ) values($1,$2,'bonus',50,50,$3)
    `, [creatorIds[1], workspaceId, `mission_reward:${pendingRewardId}`]);
    await db.query("update public.point_balances set balance=50 where creator_id=$1 and workspace_id=$2", [creatorIds[1], workspaceId]);
    await db.query(`
      insert into public.earnings_balances(id,creator_id,workspace_id,available)
      values('00000000-0000-4000-8000-000000001811',$1,$2,10)
    `, [creatorIds[1], workspaceId]);
    await db.query(`
      insert into public.earnings_transactions(
        creator_id,workspace_id,type,amount,balance_after,source_ref
      ) values($1,$2,'earn',10,10,$3)
    `, [creatorIds[1], workspaceId, `mission_reward:${pendingRewardId}`]);

    const report = await runReport(db);
    expect(report.findingCounts).toMatchObject({
      mission_reward_points_wrong: 1,
      mission_reward_cash_ledger_unexpected: 1,
    });
    expect(report.findingCounts.mission_reward_points_missing).toBeUndefined();
    expect(report.findingCounts.point_balance_ledger_variance).toBeUndefined();
    expect(report.findingCounts.earnings_balance_ledger_variance).toBeUndefined();
    expect(report.findings.find((finding) => finding.code === "mission_reward_points_wrong")?.details)
      .toMatchObject({ wrongCreator: true, wrongType: true, ledgerRows: 1, ledgerPoints: 50 });
  } finally {
    await db.close();
  }
}, 30_000);

it("stays ready after a real points-only settlement and does not change cash or budget ledgers", async () => {
  const db = await openOriginalWorkflowFixture();
  try {
    await seedClean(db);
    await db.query(`
      update public.missions
      set status='active', creator_workflow_mode='active_workspace', filled=1
      where id=$1
    `, [missionId]);
    await db.query(`
      insert into public.mission_submissions(id,workspace_id,mission_id,creator_id,status)
      values($1,$2,$3,$4,'joined')
    `, [submissionId, workspaceId, missionId, creatorIds[0]]);
    await db.query(`
      insert into public.mission_workflows(
        id,workspace_id,mission_submission_id,state,accepted_at,deadline,
        fulfillment_required,revision_limit,review_sla_hours,revision_response_hours
      )
      select $1,$2,$3,'reward_pending',now(),
             ((deadline + 1)::timestamp at time zone 'Asia/Hong_Kong') - interval '1 microsecond',
             false,2,48,48
      from public.missions where id=$4
    `, [workflowId, workspaceId, submissionId, missionId]);
    await db.query(`
      insert into public.mission_reward_contracts(
        id,workspace_id,mission_workflow_id,mission_submission_id,mission_id,
        points_amount,cash_amount,currency,xp_amount,source,source_mission_updated_at
      ) values($1,$2,$3,$4,$5,200,0,'HKD',0,'join','2026-12-25T00:00:00Z')
    `, [contractId, workspaceId, workflowId, submissionId, missionId]);
    await db.query(`
      insert into public.mission_completion_decisions(
        id,workspace_id,mission_workflow_id,decision_kind,reward_contract_id,
        workflow_revision,required_item_count,verified_required_item_count,
        evidence_snapshot,decided_by,decided_at,idempotency_key,request_hash
      ) values(
        $1,$2,$3,'approved',$4,1,0,0,'{}'::jsonb,$5,now(),
        '00000000-0000-4000-8000-000000001622','audit-fixture'
      )
    `, [decisionId, workspaceId, workflowId, contractId, operatorId]);
    await db.query(`
      insert into public.mission_pending_rewards(
        id,workspace_id,mission_workflow_id,mission_submission_id,creator_id,mission_id,
        reward_contract_id,completion_decision_id,points_amount,cash_amount,currency,xp_amount,
        status,processing_window_days,target_at
      ) values(
        $1,$2,$3,$4,$5,$6,$7,$8,200,0,'HKD',0,
        'pending',null,null
      )
    `, [pendingRewardId, workspaceId, workflowId, submissionId, creatorIds[0], missionId, contractId, decisionId]);
    await db.query(`
      insert into public.staff_users(user_id,email,active)
      values($1,'operator@example.test',true)
    `, [operatorId]);
    await db.query(`
      insert into public.brand_users(user_id,workspace_id,email,role,active)
      values($1,$2,'operator@example.test','member',true)
    `, [operatorId, workspaceId]);
    await db.query(`
      insert into public.staff_workspace_roles(user_id,workspace_id,role,active,granted_by)
      values($1,$2,'workspace_admin',true,$1)
    `, [operatorId, workspaceId]);
    await db.query(`
      insert into public.mission_deliverable_templates(
        id,workspace_id,mission_id,title,platform,position,required
      ) values($1,$2,$3,'Reel','instagram',0,true)
    `, [missionTemplateId, workspaceId, missionId]);
    await db.query(`
      insert into public.mission_work_items(
        id,workspace_id,mission_workflow_id,source_template_id,title,platform,
        deadline,state,required,position
      )
      select $1,$2,$3,$4,'Reel','instagram',deadline,'proof_verified',true,0
      from public.mission_workflows where id=$3
    `, [workItemId, workspaceId, workflowId, missionTemplateId]);

    const settled = await db.query<{ result: { status: string } }>(
      "select public.settle_mission_reward_handoff($1,$2,$3,$4) as result",
      [workspaceId, pendingRewardId, operatorId, "00000000-0000-4000-8000-000000001732"],
    );
    expect(settled.rows[0]?.result.status).toBe("settled");
    const replay = await db.query<{ result: { status: string } }>(
      "select public.settle_mission_reward_handoff($1,$2,$3,$4) as result",
      [workspaceId, pendingRewardId, operatorId, "00000000-0000-4000-8000-000000001732"],
    );
    expect(replay.rows[0]?.result.status).toBe("settled");
    await expect(db.query(
      "select public.settle_mission_reward_handoff($1,$2,$3,$4)",
      [workspaceId, pendingRewardId, operatorId, "00000000-0000-4000-8000-000000001733"],
    )).rejects.toThrow("wrong_state");

    const since = (await db.query<{ since: string }>("select (now()-interval '1 minute')::text as since")).rows[0]!.since;
    const report = await runReport(db, creatorIds, since);
    expect(report.findings).toEqual([]);
    expect(report.status).toBe("READY_FOR_OWNER_REVIEW");
    expect(report.metrics).toMatchObject({
      settledRewards: 1,
      settledRewardPoints: 200,
      missionRewardPointRows: 1,
      missionRewardCashRows: 0,
      missionRewardBudgetRows: 0,
    });
    const ledgers = await db.query<{ points: number; cash: number; budget: number }>(`
      select
        (select count(*)::int from public.point_transactions) as points,
        (select count(*)::int from public.earnings_transactions) as cash,
        (select count(*)::int from public.workspace_budget_transactions) as budget
    `);
    expect(ledgers.rows[0]).toEqual({ points: 1, cash: 0, budget: 0 });

    await db.query(`
      insert into public.point_transactions(
        creator_id,workspace_id,type,delta,balance_after,source_ref
      ) values($1,$2,'adjust',25,25,'manual-adjustment')
    `, [creatorIds[1], workspaceId]);
    await db.query("update public.point_balances set balance=25 where creator_id=$1 and workspace_id=$2", [creatorIds[1], workspaceId]);
    const afterUnexpectedMovement = await runReport(db, creatorIds, since);
    expect(afterUnexpectedMovement.findingCounts).toMatchObject({
      unexpected_roster_point_movement_since_baseline: 1,
    });
    expect(afterUnexpectedMovement.findingCounts.point_balance_ledger_variance).toBeUndefined();
  } finally {
    await db.close();
  }
}, 30_000);
