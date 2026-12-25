-- Read-only preflight and daily reconciliation report for the points-only pilot.
-- Set these session settings inside a read-only transaction before running:
--   select set_config('adfocate.workspace_id', '<workspace uuid>', true);
--   select set_config('adfocate.mission_id', '<mission uuid>', true);
--   select set_config('adfocate.roster_ids', '<5-10 comma-separated creator uuids>', true);
--   select set_config('adfocate.since', '<optional baseline ISO timestamp>', true);
-- The result contains opaque identifiers and numeric/state summaries only.

with settings as (
  select
    nullif(current_setting('adfocate.workspace_id', true), '')::uuid as workspace_id,
    nullif(current_setting('adfocate.mission_id', true), '')::uuid as mission_id,
    coalesce(current_setting('adfocate.roster_ids', true), '') as roster_ids,
    nullif(current_setting('adfocate.since', true), '')::timestamptz as since
),
roster_tokens as (
  select btrim(token.raw_value) as raw_id
  from settings s
  cross join lateral regexp_split_to_table(s.roster_ids, ',') as token(raw_value)
  where btrim(token.raw_value) <> ''
),
roster_parsed as (
  select
    raw_id,
    case
      when raw_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then raw_id::uuid
      else null
    end as creator_id
  from roster_tokens
),
roster as (
  select distinct creator_id from roster_parsed where creator_id is not null
),
mission as (
  select
    m.*,
    ((m.deadline + 1)::timestamp at time zone 'Asia/Hong_Kong') - interval '1 microsecond'
      as expected_workflow_deadline,
    (m.deadline::timestamp at time zone 'UTC') as legacy_utc_midnight
  from public.missions m
  join settings s on s.workspace_id = m.workspace_id and s.mission_id = m.id
),
mission_submissions as (
  select s.*
  from public.mission_submissions s
  join mission m on m.id = s.mission_id and m.workspace_id = s.workspace_id
),
mission_workflows as (
  select w.*, s.mission_id, s.creator_id
  from public.mission_workflows w
  join mission_submissions s
    on s.id = w.mission_submission_id and s.workspace_id = w.workspace_id
),
mission_work_items as (
  select i.*, w.mission_id, w.creator_id, w.deadline as workflow_deadline
  from public.mission_work_items i
  join mission_workflows w
    on w.id = i.mission_workflow_id and w.workspace_id = i.workspace_id
),
admitted_creators as (
  select distinct s.creator_id
  from mission_submissions s
  where s.status not in ('applied', 'declined')
),
roster_counts as (
  select
    count(*)::int as token_count,
    count(*) filter (where creator_id is null)::int as invalid_count,
    count(distinct creator_id)::int as valid_count
  from roster_parsed
),
roster_creator_rows as (
  select r.creator_id, c.workspace_id, c.status, c.deleted_at
  from roster r
  left join public.creators c on c.id = r.creator_id
),
mission_reward_ledger as (
  select
    pr.id as pending_reward_id,
    count(pt.id)::int as ledger_rows,
    coalesce(sum(pt.delta), 0)::bigint as ledger_points,
    coalesce(bool_or(pt.creator_id <> pr.creator_id), false) as wrong_creator,
    coalesce(bool_or(pt.workspace_id <> pr.workspace_id), false) as wrong_workspace,
    coalesce(bool_or(pt.type <> 'earn'), false) as wrong_type
  from public.mission_pending_rewards pr
  join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id
  left join public.point_transactions pt
    on pt.source_ref = 'mission_reward:' || pr.id::text
  group by pr.id, pr.creator_id, pr.workspace_id
),
campaign_prizes as (
  select
    c.id as campaign_id,
    c.published_at,
    cp.id as participant_id,
    cp.creator_id,
    cp.prize_rank,
    cp.prize_granted_at,
    cp.bonus_granted_at,
    c.completion_bonus_points,
    tier.value as tier,
    home.workspace_id as home_workspace_id,
    points_ledger.point_rows,
    points_ledger.point_delta,
    points_ledger.point_wrong_creator,
    points_ledger.point_wrong_workspace,
    points_ledger.point_wrong_type,
    cash_ledger.cash_rows,
    cash_ledger.cash_amount,
    cash_ledger.cash_wrong_creator,
    cash_ledger.cash_wrong_workspace
  from public.campaigns c
  join settings s on s.workspace_id = c.workspace_id
  join public.campaign_participants cp
    on cp.campaign_id = c.id and cp.workspace_id = c.workspace_id
  left join public.creators home on home.id = cp.creator_id
  left join lateral (
    select candidate.value
    from jsonb_array_elements(coalesce(c.prize_tiers, '[]'::jsonb)) as candidate(value)
    where cp.prize_rank is not null
      and cp.prize_rank between
        coalesce((candidate.value ->> 'rank_from')::int, 0)
        and coalesce((candidate.value ->> 'rank_to')::int, -1)
    order by coalesce((candidate.value ->> 'rank_from')::int, 0)
    limit 1
  ) tier on true
  left join lateral (
    select
      count(*)::int as point_rows,
      coalesce(sum(pt.delta), 0)::bigint as point_delta,
      coalesce(bool_or(pt.creator_id <> cp.creator_id), false) as point_wrong_creator,
      coalesce(bool_or(pt.workspace_id <> home.workspace_id), false) as point_wrong_workspace,
      coalesce(bool_or(pt.type <> 'bonus'), false) as point_wrong_type
    from public.point_transactions pt
    where pt.source_ref = 'campaign_prize:' || c.id::text || ':' || cp.creator_id::text
  ) points_ledger on true
  left join lateral (
    select
      count(*)::int as cash_rows,
      coalesce(sum(et.amount), 0)::numeric as cash_amount,
      coalesce(bool_or(et.creator_id <> cp.creator_id), false) as cash_wrong_creator,
      coalesce(bool_or(et.workspace_id <> home.workspace_id), false) as cash_wrong_workspace
    from public.earnings_transactions et
    where et.source_ref = 'campaign_prize:' || c.id::text || ':' || cp.creator_id::text
  ) cash_ledger on true
),
campaign_bonus_ledgers as (
  select
    c.id as campaign_id,
    parsed.creator_id,
    count(pt.id)::int as point_rows,
    coalesce(sum(pt.delta), 0)::bigint as point_delta,
    min(pt.created_at) as first_ledger_at,
    coalesce(bool_or(participant.creator_id is null or pt.creator_id <> participant.creator_id), false) as wrong_creator
  from public.campaigns c
  join settings s on s.workspace_id = c.workspace_id
  join public.point_transactions pt
    on pt.source_ref like 'campaign_bonus:' || c.id::text || ':%'
  cross join lateral (
    select case
      when split_part(pt.source_ref, ':', 3) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then split_part(pt.source_ref, ':', 3)::uuid
      else null
    end as creator_id
  ) parsed
  left join public.campaign_participants participant
    on participant.campaign_id = c.id
   and participant.creator_id = parsed.creator_id
  group by c.id, parsed.creator_id
),
legacy_submission_ledgers as (
  select
    s.id as submission_id,
    s.creator_id,
    s.workspace_id,
    s.status,
    s.points_awarded,
    m.points_reward,
    m.creator_workflow_mode,
    count(pt.id)::int as ledger_rows,
    coalesce(sum(pt.delta), 0)::bigint as ledger_points,
    coalesce(bool_or(pt.creator_id <> s.creator_id), false) as wrong_creator,
    coalesce(bool_or(pt.workspace_id <> s.workspace_id), false) as wrong_workspace,
    coalesce(bool_or(pt.type <> 'earn'), false) as wrong_type
  from public.mission_submissions s
  join settings setting on setting.workspace_id = s.workspace_id
  join public.missions m
    on m.id = s.mission_id and m.workspace_id = s.workspace_id
  left join public.point_transactions pt
    on pt.source_ref = 'mission_submission:' || s.id::text
  group by s.id, s.creator_id, s.workspace_id, s.status, s.points_awarded,
           m.points_reward, m.creator_workflow_mode
),
findings as (
  select 'blocker'::text as severity, 'mission_scope_missing'::text as code,
         'mission'::text as scope, 'mission'::text as entity_type,
         null::uuid as entity_id,
         jsonb_build_object('workspaceId', s.workspace_id, 'missionId', s.mission_id) as details
  from settings s
  where not exists (select 1 from mission)

  union all
  select 'blocker', 'mission_not_points_only', 'mission', 'mission', m.id,
         jsonb_build_object('pointsReward', m.points_reward, 'cashReward', m.cash_reward,
                            'cpmRate', m.cpm_rate, 'cpmBudgetPool', m.cpm_budget_pool)
  from mission m
  where coalesce(m.points_reward, 0) <= 0
     or coalesce(m.cash_reward, 0) <> 0
     or coalesce(m.cpm_rate, 0) <> 0
     or coalesce(m.cpm_budget_pool, 0) <> 0

  union all
  select 'blocker', 'mission_linked_to_campaign', 'mission', 'campaign', cm.campaign_id,
         jsonb_build_object('missionId', cm.mission_id,
                            'removed', cm.removed_at is not null)
  from public.campaign_missions cm
  join mission m on m.id = cm.mission_id and m.workspace_id = cm.workspace_id

  union all
  select 'blocker', 'mission_admission_not_application', 'mission', 'mission', m.id,
         jsonb_build_object('accessType', m.access_type)
  from mission m
  where m.access_type <> 'application'

  union all
  select 'blocker', 'mission_state_mode_invalid', 'mission', 'mission', m.id,
         jsonb_build_object('status', m.status, 'creatorWorkflowMode', m.creator_workflow_mode)
  from mission m
  where not (
    (m.status = 'draft' and m.creator_workflow_mode = 'legacy')
    or (m.status in ('draft', 'active', 'closed')
        and m.creator_workflow_mode = 'active_workspace')
  )

  union all
  select 'blocker', 'mission_deadline_missing_or_past', 'mission', 'mission', m.id,
         jsonb_build_object('deadline', m.deadline,
                            'hongKongDate', (clock_timestamp() at time zone 'Asia/Hong_Kong')::date)
  from mission m
  where m.deadline is null
     or m.deadline < (clock_timestamp() at time zone 'Asia/Hong_Kong')::date

  union all
  select 'blocker', 'mission_quota_exceeds_cohort_cap', 'mission', 'mission', m.id,
         jsonb_build_object('quota', m.quota, 'filled', m.filled,
                            'rosterCount', (select valid_count from roster_counts))
  from mission m
  where m.quota > 10
     or ((select valid_count from roster_counts) between 5 and 10
         and m.quota > (select valid_count from roster_counts))

  union all
  select 'blocker', 'mission_legacy_has_engagements', 'mission', 'mission', m.id,
         jsonb_build_object('submissionCount', (select count(*) from mission_submissions),
                            'workflowCount', (select count(*) from mission_workflows))
  from mission m
  where m.creator_workflow_mode = 'legacy'
    and (exists (select 1 from mission_submissions)
         or exists (select 1 from mission_workflows))

  union all
  select 'blocker', 'mission_draft_has_engagements', 'mission', 'mission', m.id,
         jsonb_build_object('submissionCount', (select count(*) from mission_submissions),
                            'workflowCount', (select count(*) from mission_workflows))
  from mission m
  where m.status = 'draft' and m.creator_workflow_mode = 'active_workspace'
    and (exists (select 1 from mission_submissions)
         or exists (select 1 from mission_workflows))

  union all
  select 'blocker', 'mission_other_active_workspace', 'workspace', 'mission', other.id,
         jsonb_build_object('workspaceId', other.workspace_id, 'status', other.status)
  from mission m
  join public.missions other
    on other.workspace_id = m.workspace_id
   and other.id <> m.id
   and other.creator_workflow_mode = 'active_workspace'

  union all
  select 'blocker', 'mission_filled_count_mismatch', 'mission', 'mission', m.id,
         jsonb_build_object(
           'filled', m.filled,
           'admittedRows', (select count(*) from mission_submissions s
                            where s.status not in ('applied', 'declined'))
         )
  from mission m
  where m.filled <> (
    select count(*) from mission_submissions s
    where s.status not in ('applied', 'declined')
  )

  union all
  select 'blocker', 'roster_invalid_or_duplicate_entries', 'workspace', 'roster', null::uuid,
         jsonb_build_object('tokens', rc.token_count, 'invalid', rc.invalid_count,
                            'validDistinct', rc.valid_count)
  from roster_counts rc
  where rc.invalid_count > 0 or rc.token_count <> rc.valid_count

  union all
  select 'blocker', 'roster_size_out_of_bounds', 'workspace', 'roster', null::uuid,
         jsonb_build_object('validDistinct', rc.valid_count, 'min', 5, 'max', 10)
  from roster_counts rc
  where rc.valid_count not between 5 and 10

  union all
  select 'blocker', 'roster_creator_workspace_mismatch', 'workspace', 'creator', r.creator_id,
         jsonb_build_object('workspaceId', s.workspace_id)
  from roster_creator_rows r
  cross join settings s
  where r.workspace_id is null or r.workspace_id <> s.workspace_id

  union all
  select 'blocker', 'roster_creator_unavailable', 'workspace', 'creator', r.creator_id,
         jsonb_build_object('status', r.status,
                            'deleted', r.deleted_at is not null)
  from roster_creator_rows r
  where r.workspace_id is not null
    and (r.status <> 'active' or r.deleted_at is not null)

  union all
  select 'blocker', 'roster_missing_point_balance', 'workspace', 'creator', r.creator_id,
         jsonb_build_object('workspaceId', r.workspace_id)
  from roster_creator_rows r
  where r.workspace_id is not null
    and not exists (
      select 1 from public.point_balances pb
      where pb.creator_id = r.creator_id and pb.workspace_id = r.workspace_id
    )

  union all
  select 'blocker', 'admission_outside_roster', 'mission', 'mission_submission', s.id,
         jsonb_build_object('creatorId', s.creator_id, 'status', s.status)
  from mission_submissions s
  where s.status not in ('applied', 'declined')
    and not exists (select 1 from roster r where r.creator_id = s.creator_id)

  union all
  select 'blocker', 'admission_count_exceeds_roster', 'mission', 'mission', m.id,
         jsonb_build_object(
           'admittedCreators', (select count(*) from admitted_creators),
           'rosterCount', (select valid_count from roster_counts),
           'cohortCap', 10
         )
  from mission m
  where (select count(*) from admitted_creators) > 10
     or (select count(*) from admitted_creators) > (select valid_count from roster_counts)

  union all
  select 'blocker', 'reward_contract_missing', 'mission', 'mission_workflow', w.id,
         jsonb_build_object('creatorId', w.creator_id, 'state', w.state)
  from mission_workflows w
  where not exists (
    select 1 from public.mission_reward_contracts rc
    where rc.workspace_id = w.workspace_id
      and rc.mission_workflow_id = w.id
      and rc.mission_submission_id = w.mission_submission_id
      and rc.mission_id = w.mission_id
  )

  union all
  select 'blocker', 'reward_contract_not_points_only', 'mission', 'mission_reward_contract', rc.id,
         jsonb_build_object('workflowId', rc.mission_workflow_id,
                            'pointsAmount', rc.points_amount,
                            'cashAmount', rc.cash_amount,
                            'currency', rc.currency,
                            'xpAmount', rc.xp_amount,
                            'expectedPoints', m.points_reward)
  from mission_workflows w
  join public.mission_reward_contracts rc
    on rc.workspace_id = w.workspace_id
   and rc.mission_workflow_id = w.id
  join mission m on m.id = w.mission_id and m.workspace_id = w.workspace_id
  where rc.points_amount <> m.points_reward
     or rc.cash_amount <> 0
     or rc.currency <> 'HKD'
     or rc.xp_amount <> 0

  union all
  select 'blocker', 'workflow_reward_pending_without_handoff',
         'mission', 'mission_workflow', w.id,
         jsonb_build_object('creatorId', w.creator_id)
  from mission_workflows w
  where w.state = 'reward_pending'
    and not exists (
      select 1 from public.mission_pending_rewards pr
      where pr.workspace_id = w.workspace_id
        and pr.mission_workflow_id = w.id
        and pr.status in ('pending', 'settled')
    )

  union all
  select 'blocker', 'pending_reward_workflow_state_mismatch',
         'mission', 'mission_pending_reward', pr.id,
         jsonb_build_object('workflowId', pr.mission_workflow_id,
                            'workflowState', w.state, 'rewardStatus', pr.status)
  from public.mission_pending_rewards pr
  join mission_workflows w
    on w.id = pr.mission_workflow_id and w.workspace_id = pr.workspace_id
  where pr.status = 'pending' and w.state <> 'reward_pending'

  union all
  select 'blocker', 'pending_reward_not_points_only',
         'mission', 'mission_pending_reward', pr.id,
         jsonb_build_object('workflowId', pr.mission_workflow_id,
                            'pointsAmount', pr.points_amount,
                            'cashAmount', pr.cash_amount,
                            'currency', pr.currency,
                            'xpAmount', pr.xp_amount,
                            'status', pr.status)
  from public.mission_pending_rewards pr
  join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id
  where pr.cash_amount <> 0 or pr.xp_amount <> 0 or pr.currency <> 'HKD'
     or pr.points_amount <> m.points_reward

  union all
  select 'blocker', 'pending_reward_contract_mismatch',
         'mission', 'mission_pending_reward', pr.id,
         jsonb_build_object('workflowId', pr.mission_workflow_id,
                            'contractId', pr.reward_contract_id)
  from public.mission_pending_rewards pr
  join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id
  join public.mission_reward_contracts rc
    on rc.id = pr.reward_contract_id and rc.workspace_id = pr.workspace_id
  where (pr.points_amount, pr.cash_amount, pr.currency, pr.xp_amount)
        is distinct from
        (rc.points_amount, rc.cash_amount, rc.currency, rc.xp_amount)

  union all
  select 'blocker', 'pending_reward_target_mismatch',
         'mission', 'mission_pending_reward', pr.id,
         jsonb_build_object('workflowId', pr.mission_workflow_id,
                            'processingWindowDays', pr.processing_window_days,
                            'targetAt', pr.target_at, 'createdAt', pr.created_at)
  from public.mission_pending_rewards pr
  join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id
  where pr.target_at is distinct from
    case when pr.processing_window_days is null then null
         else pr.created_at + make_interval(days => pr.processing_window_days)
    end

  union all
  select 'blocker', 'mission_reward_points_missing',
         'mission', 'mission_pending_reward', pr.id,
         jsonb_build_object('workflowId', pr.mission_workflow_id,
                            'status', pr.status, 'expectedPoints', pr.points_amount)
  from public.mission_pending_rewards pr
  join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id
  join mission_reward_ledger l on l.pending_reward_id = pr.id
  where pr.status = 'settled' and pr.points_amount > 0 and l.ledger_rows = 0

  union all
  select 'blocker', 'mission_reward_points_duplicate',
         'mission', 'mission_pending_reward', pr.id,
         jsonb_build_object('workflowId', pr.mission_workflow_id,
                            'ledgerRows', l.ledger_rows, 'ledgerPoints', l.ledger_points)
  from public.mission_pending_rewards pr
  join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id
  join mission_reward_ledger l on l.pending_reward_id = pr.id
  where l.ledger_rows > 1

  union all
  select 'blocker', 'mission_reward_points_wrong',
         'mission', 'mission_pending_reward', pr.id,
         jsonb_build_object('workflowId', pr.mission_workflow_id,
                            'status', pr.status,
                            'expectedPoints', case when pr.status = 'settled' then pr.points_amount else 0 end,
                            'ledgerRows', l.ledger_rows, 'ledgerPoints', l.ledger_points,
                            'wrongCreator', l.wrong_creator,
                            'wrongWorkspace', l.wrong_workspace,
                            'wrongType', l.wrong_type)
  from public.mission_pending_rewards pr
  join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id
  join mission_reward_ledger l on l.pending_reward_id = pr.id
  where l.ledger_rows = 1
    and (
      pr.status <> 'settled'
      or pr.points_amount = 0
      or l.ledger_points <> pr.points_amount
      or l.wrong_creator or l.wrong_workspace or l.wrong_type
    )

  union all
  select 'blocker', 'mission_reward_cash_ledger_unexpected',
         'mission', 'mission_pending_reward', pr.id,
         jsonb_build_object('workflowId', pr.mission_workflow_id, 'ledgerRows', count(et.id))
  from public.mission_pending_rewards pr
  join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id
  join public.earnings_transactions et
    on et.source_ref = 'mission_reward:' || pr.id::text
  group by pr.id, pr.mission_workflow_id

  union all
  select 'blocker', 'mission_reward_budget_ledger_unexpected',
         'mission', 'mission_pending_reward', pr.id,
         jsonb_build_object('workflowId', pr.mission_workflow_id, 'ledgerRows', count(bt.id))
  from public.mission_pending_rewards pr
  join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id
  join public.workspace_budget_transactions bt
    on bt.source_ref = 'mission_reward:' || pr.id::text
  group by pr.id, pr.mission_workflow_id

  union all
  select 'blocker', 'mission_reward_orphan_ledger',
         'workspace', 'ledger_transaction', txn.id,
         jsonb_build_object('kind', txn.kind, 'sourceRef', txn.source_ref,
                            'creatorId', txn.creator_id, 'amount', txn.amount)
  from (
    select pt.id, 'points'::text as kind, pt.source_ref, pt.creator_id,
           pt.delta::numeric as amount, pt.workspace_id
    from public.point_transactions pt
    join settings s on s.workspace_id = pt.workspace_id
    where pt.source_ref like 'mission_reward:%'
    union all
    select et.id, 'cash'::text, et.source_ref, et.creator_id, et.amount, et.workspace_id
    from public.earnings_transactions et
    join settings s on s.workspace_id = et.workspace_id
    where et.source_ref like 'mission_reward:%'
    union all
    select bt.id, 'budget'::text, bt.source_ref, null::uuid, bt.delta, bt.workspace_id
    from public.workspace_budget_transactions bt
    join settings s on s.workspace_id = bt.workspace_id
    where bt.source_ref like 'mission_reward:%'
  ) txn
  where not exists (
    select 1
    from public.mission_pending_rewards pr
    where txn.source_ref = 'mission_reward:' || pr.id::text
      and pr.workspace_id = txn.workspace_id
  )

  union all
  select 'blocker', 'workflow_deadline_mismatch',
         'mission', 'mission_workflow', w.id,
         jsonb_build_object('creatorId', w.creator_id, 'state', w.state,
                            'deadline', w.deadline,
                            'expectedDeadline', m.expected_workflow_deadline,
                            'legacyUtcMidnight',
                              w.deadline = m.legacy_utc_midnight)
  from mission_workflows w
  join mission m on m.id = w.mission_id and m.workspace_id = w.workspace_id
  where w.state not in ('cancelled', 'expired')
    and m.deadline is not null
    and w.deadline is distinct from m.expected_workflow_deadline

  union all
  select 'blocker', 'work_item_deadline_missing',
         'mission', 'mission_work_item', item.id,
         jsonb_build_object('workflowId', item.mission_workflow_id, 'state', item.state)
  from mission_work_items item
  where item.state not in ('cancelled', 'expired')
    and item.deadline is null

  union all
  select 'blocker', 'mission_workflow_without_work_items',
         'mission', 'mission_workflow', w.id,
         jsonb_build_object('creatorId', w.creator_id, 'state', w.state)
  from mission_workflows w
  where not exists (
    select 1 from mission_work_items item
    where item.mission_workflow_id = w.id and item.workspace_id = w.workspace_id
  )

  union all
  select 'blocker', 'work_item_deadline_after_workflow',
         'mission', 'mission_work_item', item.id,
         jsonb_build_object('workflowId', item.mission_workflow_id,
                            'deadline', item.deadline,
                            'workflowDeadline', item.workflow_deadline)
  from mission_work_items item
  where item.state not in ('cancelled', 'expired')
    and item.workflow_deadline is not null
    and item.deadline > item.workflow_deadline

  union all
  select 'blocker', 'work_item_deadline_mismatch',
         'mission', 'mission_work_item', item.id,
         jsonb_build_object('workflowId', item.mission_workflow_id,
                            'state', item.state,
                            'deadline', item.deadline,
                            'expectedDeadline',
                              case
                                when template.id is null then null
                                when template.draft_due_offset_hours is null
                                  then m.expected_workflow_deadline
                                else least(
                                  w.accepted_at + make_interval(hours => template.draft_due_offset_hours),
                                  m.expected_workflow_deadline
                                )
                              end,
                            'sourceTemplatePresent', template.id is not null,
                            'draftDueOffsetHours', template.draft_due_offset_hours,
                            'legacyUtcMidnight', item.deadline = m.legacy_utc_midnight)
  from mission_work_items item
  join mission_workflows w
    on w.id = item.mission_workflow_id and w.workspace_id = item.workspace_id
  join mission m on m.id = item.mission_id and m.workspace_id = item.workspace_id
  left join public.mission_deliverable_templates template
    on template.id = item.source_template_id and template.workspace_id = item.workspace_id
  where item.state not in ('cancelled', 'expired')
    and m.deadline is not null
    and template.id is not null
    and item.deadline is distinct from (
      case
        when template.draft_due_offset_hours is null then m.expected_workflow_deadline
        else least(
          w.accepted_at + make_interval(hours => template.draft_due_offset_hours),
          m.expected_workflow_deadline
        )
      end
    )

  union all
  select 'blocker', 'derived_deadline_exceeds_workflow',
         'mission', 'mission_workflow', source.workflow_id,
         jsonb_build_object('source', source.source, 'recordId', source.record_id,
                            'deadlineKind', source.kind,
                            'deadline', source.actual, 'workflowDeadline', source.limit_at)
  from (
    select w.id as workflow_id, 'mission_work_item'::text as source, i.id as record_id,
           'review_due_at'::text as kind, i.review_due_at as actual, w.deadline as limit_at
    from mission_work_items i
    join mission_workflows w on w.id = i.mission_workflow_id
    where w.deadline is not null and i.review_due_at > w.deadline

    union all
    select w.id, 'mission_review_round', rr.id, 'creator_response_deadline',
           rr.creator_response_deadline, w.deadline
    from public.mission_review_rounds rr
    join mission_work_items i on i.id = rr.mission_work_item_id and i.workspace_id = rr.workspace_id
    join mission_workflows w on w.id = i.mission_workflow_id
    where w.deadline is not null and rr.creator_response_deadline > w.deadline

    union all
    select w.id, 'mission_publication_instruction', pi.id, 'publication_due_at',
           pi.publication_due_at, w.deadline
    from public.mission_publication_instructions pi
    join mission_work_items i on i.id = pi.mission_work_item_id and i.workspace_id = pi.workspace_id
    join mission_workflows w on w.id = i.mission_workflow_id
    where w.deadline is not null and pi.publication_due_at > w.deadline

    union all
    select w.id, 'mission_publication_proof_review', review.id, 'review_due_at',
           review.review_due_at, w.deadline
    from public.mission_publication_proof_reviews review
    join public.mission_publication_proof_attempts attempt
      on attempt.id = review.mission_publication_proof_attempt_id
     and attempt.workspace_id = review.workspace_id
    join mission_work_items i
      on i.id = attempt.mission_work_item_id and i.workspace_id = attempt.workspace_id
    join mission_workflows w on w.id = i.mission_workflow_id
    where w.deadline is not null and review.review_due_at > w.deadline

    union all
    select w.id, 'mission_publication_proof_review', review.id, 'creator_response_deadline',
           review.creator_response_deadline, w.deadline
    from public.mission_publication_proof_reviews review
    join public.mission_publication_proof_attempts attempt
      on attempt.id = review.mission_publication_proof_attempt_id
     and attempt.workspace_id = review.workspace_id
    join mission_work_items i
      on i.id = attempt.mission_work_item_id and i.workspace_id = attempt.workspace_id
    join mission_workflows w on w.id = i.mission_workflow_id
    where w.deadline is not null and review.creator_response_deadline > w.deadline
  ) source

  union all
  select 'blocker', 'unexpected_roster_point_movement_since_baseline',
         'workspace', 'point_transaction', pt.id,
         jsonb_build_object('creatorId', pt.creator_id, 'type', pt.type,
                            'delta', pt.delta, 'sourceRef', pt.source_ref)
  from public.point_transactions pt
  join settings s on s.workspace_id = pt.workspace_id and s.since is not null
  join roster r on r.creator_id = pt.creator_id
  where pt.created_at >= s.since
    and not exists (
      select 1
      from public.mission_pending_rewards pr
      join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id
      where pr.workspace_id = pt.workspace_id
        and pr.status = 'settled'
        and pt.source_ref = 'mission_reward:' || pr.id::text
    )

  union all
  select 'blocker', 'unexpected_roster_cash_movement_since_baseline',
         'workspace', 'earnings_transaction', et.id,
         jsonb_build_object('creatorId', et.creator_id, 'type', et.type,
                            'amount', et.amount, 'sourceRef', et.source_ref)
  from public.earnings_transactions et
  join settings s on s.workspace_id = et.workspace_id and s.since is not null
  join roster r on r.creator_id = et.creator_id
  where et.created_at >= s.since

  union all
  select 'blocker', 'unexpected_budget_movement_since_baseline',
         'workspace', 'workspace_budget_transaction', bt.id,
         jsonb_build_object('type', bt.type, 'delta', bt.delta,
                            'sourceRef', bt.source_ref)
  from public.workspace_budget_transactions bt
  join settings s on s.workspace_id = bt.workspace_id and s.since is not null
  where bt.created_at >= s.since

  union all
  select 'blocker', 'point_balance_ledger_variance',
         'workspace', 'point_balance', pb.id,
         jsonb_build_object('creatorId', pb.creator_id,
                            'balance', pb.balance,
                            'ledgerTotal', coalesce(sum(pt.delta), 0))
  from public.point_balances pb
  join settings s on s.workspace_id = pb.workspace_id
  left join public.point_transactions pt
    on pt.creator_id = pb.creator_id and pt.workspace_id = pb.workspace_id
  group by pb.id, pb.creator_id, pb.balance, pb.workspace_id
  having pb.balance <> coalesce(sum(pt.delta), 0)

  union all
  select 'blocker', 'earnings_balance_ledger_variance',
         'workspace', 'earnings_balance', eb.id,
         jsonb_build_object('creatorId', eb.creator_id,
                            'available', eb.available,
                            'ledgerTotal', coalesce(sum(et.amount), 0))
  from public.earnings_balances eb
  join settings s on s.workspace_id = eb.workspace_id
  left join public.earnings_transactions et
    on et.creator_id = eb.creator_id and et.workspace_id = eb.workspace_id
  group by eb.id, eb.creator_id, eb.available, eb.workspace_id
  having eb.available <> coalesce(sum(et.amount), 0)

  union all
  select 'blocker', 'budget_balance_ledger_variance',
         'workspace', 'workspace_budget', budget.id,
         jsonb_build_object('enforced', budget.enforced,
                            'balance', budget.balance,
                            'ledgerTotal', coalesce(sum(bt.delta), 0))
  from public.workspace_budgets budget
  join settings s on s.workspace_id = budget.workspace_id
  left join public.workspace_budget_transactions bt
    on bt.workspace_id = budget.workspace_id
  group by budget.id, budget.enforced, budget.balance, budget.workspace_id
  having budget.balance <> coalesce(sum(bt.delta), 0)

  union all
  select 'blocker', 'budget_debit_without_enforcement',
         'workspace', 'workspace_budget_transaction', bt.id,
         jsonb_build_object('workspaceId', bt.workspace_id, 'type', bt.type,
                            'delta', bt.delta, 'enforced', coalesce(budget.enforced, false))
  from public.workspace_budget_transactions bt
  join settings s on s.workspace_id = bt.workspace_id
  left join public.workspace_budgets budget on budget.workspace_id = bt.workspace_id
  where bt.type = 'debit' and coalesce(budget.enforced, false) = false

  union all
  select 'blocker', 'campaign_bonus_before_publication',
         'workspace', 'campaign_participant', cp.id,
         jsonb_build_object('campaignId', cp.campaign_id,
                            'creatorId', cp.creator_id,
                            'bonusGrantedAt', cp.bonus_granted_at,
                            'publishedAt', c.published_at,
                            'campaignStatus', c.status)
  from public.campaign_participants cp
  join public.campaigns c on c.id = cp.campaign_id and c.workspace_id = cp.workspace_id
  join settings s on s.workspace_id = cp.workspace_id
  where cp.bonus_granted_at is not null
    and (c.published_at is null or cp.bonus_granted_at < c.published_at)

  union all
  select 'blocker', 'campaign_bonus_ledger_prepublication',
         'workspace', 'campaign_bonus', ledger.campaign_id,
         jsonb_build_object('creatorId', ledger.creator_id,
                            'firstLedgerAt', ledger.first_ledger_at,
                            'publishedAt', c.published_at,
                            'campaignStatus', c.status)
  from campaign_bonus_ledgers ledger
  join public.campaigns c on c.id = ledger.campaign_id
  where c.published_at is null or ledger.first_ledger_at < c.published_at

  union all
  select 'blocker', 'campaign_bonus_ledger_mismatch',
         'workspace', 'campaign_bonus', ledger.campaign_id,
         jsonb_build_object('creatorId', ledger.creator_id,
                            'expectedPoints', c.completion_bonus_points,
                            'ledgerRows', ledger.point_rows,
                            'ledgerPoints', ledger.point_delta,
                            'wrongCreator', coalesce(ledger.wrong_creator, false),
                            'bonusGranted', participant.bonus_granted_at is not null)
  from campaign_bonus_ledgers ledger
  join public.campaigns c on c.id = ledger.campaign_id
  left join public.campaign_participants participant
    on participant.campaign_id = ledger.campaign_id
   and participant.creator_id = ledger.creator_id
  where ledger.point_rows <> 1
     or ledger.point_delta <> coalesce(c.completion_bonus_points, 0)
     or coalesce(ledger.wrong_creator, false)
     or (c.completion_bonus_points > 0 and participant.bonus_granted_at is null)

  union all
  select 'blocker', 'campaign_bonus_missing',
         'workspace', 'campaign_participant', cp.id,
         jsonb_build_object('campaignId', cp.campaign_id,
                            'creatorId', cp.creator_id,
                            'expectedPoints', c.completion_bonus_points)
  from public.campaign_participants cp
  join public.campaigns c on c.id = cp.campaign_id and c.workspace_id = cp.workspace_id
  join settings s on s.workspace_id = cp.workspace_id
  where cp.bonus_granted_at is not null
    and c.completion_bonus_points > 0
    and not exists (
      select 1 from public.point_transactions pt
      where pt.source_ref = 'campaign_bonus:' || c.id::text || ':' || cp.creator_id::text
    )

  union all
  select 'blocker', 'campaign_prize_rank_without_tier',
         'workspace', 'campaign_participant', prize.participant_id,
         jsonb_build_object('campaignId', prize.campaign_id,
                            'creatorId', prize.creator_id,
                            'prizeRank', prize.prize_rank)
  from campaign_prizes prize
  where prize.prize_rank is not null
    and prize.tier is null
    and (prize.prize_granted_at is not null
         or exists (
           select 1 from public.point_transactions pt
           where pt.source_ref = 'campaign_prize:' || prize.campaign_id::text || ':' || prize.creator_id::text
         )
         or exists (
           select 1 from public.earnings_transactions et
           where et.source_ref = 'campaign_prize:' || prize.campaign_id::text || ':' || prize.creator_id::text
         ))

  union all
  select 'blocker', 'campaign_prize_ledger_mismatch',
         'workspace', 'campaign_participant', prize.participant_id,
         jsonb_build_object(
           'campaignId', prize.campaign_id,
           'creatorId', prize.creator_id,
           'prizeRank', prize.prize_rank,
           'expectedPoints', coalesce((prize.tier ->> 'points')::int, 0),
           'expectedCash', coalesce((prize.tier ->> 'cash')::numeric, 0),
           'pointRows', prize.point_rows,
           'pointDelta', prize.point_delta,
           'cashRows', prize.cash_rows,
           'cashAmount', prize.cash_amount,
           'wrongPointCreator', prize.point_wrong_creator,
           'wrongPointWorkspace', prize.point_wrong_workspace,
           'wrongCashCreator', prize.cash_wrong_creator,
           'wrongCashWorkspace', prize.cash_wrong_workspace
         )
  from campaign_prizes prize
  where prize.prize_rank is not null
    and (
      (coalesce((prize.tier ->> 'points')::int, 0) > 0
        and (
          prize.point_rows <> 1
          or prize.point_delta <> coalesce((prize.tier ->> 'points')::int, 0)
          or prize.point_wrong_creator
          or prize.point_wrong_workspace
          or prize.point_wrong_type
        ))
      or (coalesce((prize.tier ->> 'cash')::numeric, 0) > 0
        and (
          prize.cash_rows <> 1
          or prize.cash_amount <> coalesce((prize.tier ->> 'cash')::numeric, 0)
          or prize.cash_wrong_creator
          or prize.cash_wrong_workspace
        ))
      or (coalesce((prize.tier ->> 'points')::int, 0) = 0 and prize.point_rows > 0)
      or (coalesce((prize.tier ->> 'cash')::numeric, 0) = 0 and prize.cash_rows > 0)
      or (prize.prize_granted_at is null
        and (prize.point_rows > 0 or prize.cash_rows > 0))
    )

  union all
  select 'blocker', 'campaign_prize_unexpected_ledger',
         'workspace', 'campaign_prize', null::uuid,
         jsonb_build_object('sourceRef', txn.source_ref, 'kind', txn.kind,
                            'creatorId', txn.creator_id, 'amount', txn.amount)
  from (
    select pt.id, pt.source_ref, 'points'::text as kind, pt.creator_id, pt.delta::numeric as amount
    from public.point_transactions pt
    where pt.source_ref like 'campaign_prize:%'
    union all
    select et.id, et.source_ref, 'cash'::text, et.creator_id, et.amount
    from public.earnings_transactions et
    where et.source_ref like 'campaign_prize:%'
  ) txn
  cross join lateral (
    select case
      when split_part(txn.source_ref, ':', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then split_part(txn.source_ref, ':', 2)::uuid
      else null
    end as campaign_id
  ) parsed
  where not exists (
    select 1
    from public.campaigns c
    join settings s on s.workspace_id = c.workspace_id
    join public.campaign_participants cp on cp.campaign_id = c.id
    where 'campaign_prize:' || c.id::text || ':' || cp.creator_id::text = txn.source_ref
      and cp.prize_granted_at is not null
  )
  and parsed.campaign_id is not null
  and exists (
    select 1
    from public.campaigns c
    join settings s on s.workspace_id = c.workspace_id
    where c.id = parsed.campaign_id
  )

  union all
  select 'blocker', 'legacy_submission_points_ledger_mismatch',
         'workspace', 'mission_submission', ledger.submission_id,
         jsonb_build_object('creatorId', ledger.creator_id,
                            'status', ledger.status,
                            'workflowMode', ledger.creator_workflow_mode,
                            'pointsAwarded', ledger.points_awarded,
                            'missionPoints', ledger.points_reward,
                            'ledgerRows', ledger.ledger_rows,
                            'ledgerPoints', ledger.ledger_points,
                            'wrongCreator', ledger.wrong_creator,
                            'wrongWorkspace', ledger.wrong_workspace,
                            'wrongType', ledger.wrong_type)
  from legacy_submission_ledgers ledger
  where (
    ledger.creator_workflow_mode = 'legacy'
    and ledger.status = 'approved'
    and (
      ledger.points_awarded <> ledger.points_reward
      or (ledger.points_reward > 0 and (
        ledger.ledger_rows <> 1
        or ledger.ledger_points <> ledger.points_reward
        or ledger.wrong_creator or ledger.wrong_workspace or ledger.wrong_type
      ))
      or (ledger.points_reward = 0 and ledger.ledger_rows > 0)
    )
  )
  or (
    (ledger.status <> 'approved' or ledger.creator_workflow_mode <> 'legacy')
    and ledger.ledger_rows > 0
  )
)
select jsonb_build_object(
  'schemaVersion', 1,
  'scope', jsonb_build_object(
    'workspaceId', s.workspace_id,
    'missionId', s.mission_id,
    'asOf', clock_timestamp(),
    'since', s.since,
    'hongKongDate', (clock_timestamp() at time zone 'Asia/Hong_Kong')::date
  ),
  'roster', jsonb_build_object(
    'configuredDistinct', (select valid_count from roster_counts),
    'invalidEntries', (select invalid_count from roster_counts),
    'admittedCreators', (select count(*) from admitted_creators)
  ),
  'mission', (
    select jsonb_build_object(
      'status', m.status,
      'creatorWorkflowMode', m.creator_workflow_mode,
      'accessType', m.access_type,
      'pointsReward', m.points_reward,
      'cashReward', m.cash_reward,
      'quota', m.quota,
      'filled', m.filled,
      'deadline', m.deadline,
      'expectedWorkflowDeadline', m.expected_workflow_deadline
    )
    from mission m
  ),
  'metrics', jsonb_build_object(
    'workflows', (select count(*) from mission_workflows),
    'openWorkflows', (select count(*) from mission_workflows w
                      where w.state not in ('cancelled', 'expired')),
    'openWorkItems', (select count(*) from mission_work_items item
                      where item.state not in ('cancelled', 'expired', 'proof_verified')),
    'overdueOpenWorkItems', (select count(*) from mission_work_items item
                             where item.state not in ('cancelled', 'expired', 'proof_verified')
                               and item.deadline is not null
                               and item.deadline < clock_timestamp()),
    'workflowsWithoutWorkItems', (select count(*) from mission_workflows w
                                  where not exists (
                                    select 1 from mission_work_items item
                                    where item.mission_workflow_id = w.id
                                      and item.workspace_id = w.workspace_id
                                  )),
    'pendingRewards', (select count(*) from public.mission_pending_rewards pr
                       join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id
                       where pr.status = 'pending'),
    'settledRewards', (select count(*) from public.mission_pending_rewards pr
                       join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id
                       where pr.status = 'settled'),
    'settledRewardPoints', (select coalesce(sum(pr.points_amount), 0) from public.mission_pending_rewards pr
                            join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id
                            where pr.status = 'settled'),
    'missionRewardPointRows', (select count(*) from public.point_transactions pt
                               join public.mission_pending_rewards pr
                                 on pt.source_ref = 'mission_reward:' || pr.id::text
                               join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id),
    'missionRewardCashRows', (select count(*) from public.earnings_transactions et
                              join public.mission_pending_rewards pr
                                on et.source_ref = 'mission_reward:' || pr.id::text
                              join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id),
    'missionRewardBudgetRows', (select count(*) from public.workspace_budget_transactions bt
                                join public.mission_pending_rewards pr
                                  on bt.source_ref = 'mission_reward:' || pr.id::text
                                join mission m on m.id = pr.mission_id and m.workspace_id = pr.workspace_id)
  ),
  'findingCounts', coalesce((
    select jsonb_object_agg(grouped.code, grouped.count)
    from (
      select code, count(*)::int as count from findings group by code
    ) grouped
  ), '{}'::jsonb),
  'findings', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'severity', finding.severity,
        'code', finding.code,
        'scope', finding.scope,
        'entityType', finding.entity_type,
        'entityId', finding.entity_id,
        'details', finding.details
      )
      order by finding.code, finding.entity_id
    )
    from findings finding
  ), '[]'::jsonb),
  'status', case
    when exists (select 1 from findings) then 'HOLD'
    else 'READY_FOR_OWNER_REVIEW'
  end
) as reconciliation
from settings s;
