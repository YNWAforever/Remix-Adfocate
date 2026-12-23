-- PROPOSAL ONLY: not in supabase/migrations and not applied to any database.
-- missions.deadline and redemption_gifts.valid_from/valid_to are calendar dates. They were compared
-- in UTC, or cast to 00:00 UTC (08:00 HKT) on the deadline day itself, so resubmission and new active
-- workflows expired at the start of that day while joining stayed open until 08:00 HKT the next day.
-- Every gate below treats the whole Asia/Hong_Kong calendar day as open.
--
-- Each function is its live definition with only the date expression changed. CREATE OR REPLACE
-- keeps the existing owner and grants.
--
-- join_mission deliberately excludes the held XP change 20261113090001, which replaces the same
-- function. Once this is applied that release stops at its predecessor check: rebuild it on top of
-- this version. If the XP change goes live first, this file refuses to run instead of undoing it.
--
-- Existing rows are deliberately NOT changed. This read-only query lists open workflows still holding
-- a 00:00 UTC deadline copied from their mission; workflow and work-item deadlines need a decision:
--   select w.id as workflow_id, w.workspace_id, w.state, w.deadline as current_deadline,
--          ((m.deadline + 1)::timestamp at time zone 'Asia/Hong_Kong') - interval '1 microsecond' as hkt_deadline,
--          (select count(*) from public.mission_work_items i
--            where i.mission_workflow_id = w.id and i.deadline = w.deadline) as work_items_at_that_deadline
--     from public.mission_workflows w
--     join public.mission_submissions s on s.id = w.mission_submission_id and s.workspace_id = w.workspace_id
--     join public.missions m on m.id = s.mission_id and m.workspace_id = s.workspace_id
--    where w.state not in ('approved_to_publish', 'cancelled', 'expired')
--      and w.deadline = (m.deadline::timestamp at time zone 'UTC')
--    order by w.deadline, w.id;
begin;

-- Refuse unless join_mission is still the 20260805120000 version this file was written against.
do $guard$
begin
  if (select md5(replace(prosrc, E'\r\n', E'\n')) from pg_catalog.pg_proc
       where oid = pg_catalog.to_regprocedure('private.join_mission(uuid)')) is distinct from '09a01a6f80a974b2a3e2522d4b005a25' then
    raise exception 'unexpected_join_mission_version';
  end if;
end;
$guard$;

-- Live definition: 20260805120000
create or replace function private.join_mission(p_mission uuid)
returns public.mission_submissions
language plpgsql security definer set search_path = public
as $$
declare
  v_creator uuid := auth.uid();
  v_ws uuid;
  v_level text;
  m record;
  v_rows int;
  v_sub public.mission_submissions;
begin
  if v_creator is null then raise exception 'not_authenticated'; end if;

  select workspace_id, level into v_ws, v_level
    from public.creators where id = v_creator;
  if v_ws is null then raise exception 'not_found'; end if;

  select id, workspace_id, status, access_type, deadline, required_level, quota, filled
    into m from public.missions where id = p_mission;
  if m.id is null or m.workspace_id <> v_ws then raise exception 'not_found'; end if;
  if m.status <> 'active' then raise exception 'closed'; end if;
  if m.access_type <> 'open' then raise exception 'not_open'; end if;
  if m.deadline is not null and m.deadline < (now() at time zone 'Asia/Hong_Kong')::date then raise exception 'closed'; end if;

  -- Effective-level gate. L2+ missions need both XP and a verified handle;
  -- the codes are decomposed so the message is honest (earn XP vs verify).
  -- level_ordinal is 1-indexed (L0=1, L1=2, L2=3...) — compare against
  -- level_ordinal('L2'), NOT a bare 2, so the verification gate applies to L2+
  -- only and L0/L1 missions stay XP-only.
  if public.level_ordinal(m.required_level) >= public.level_ordinal('L2') then
    if public.level_ordinal(v_level) < public.level_ordinal(m.required_level) then
      raise exception 'level_locked';
    elsif not exists (
      select 1 from public.creator_social_accounts
      where creator_id = v_creator and owner_verified
    ) then
      raise exception 'verification_required';
    end if;
  elsif public.level_ordinal(v_level) < public.level_ordinal(m.required_level) then
    raise exception 'level_locked';
  end if;

  if exists (select 1 from public.mission_submissions
             where mission_id = p_mission and creator_id = v_creator)
    then raise exception 'already_joined'; end if;

  update public.missions set filled = filled + 1
    where id = p_mission and filled < quota;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then raise exception 'mission_full'; end if;

  begin
    insert into public.mission_submissions
      (mission_id, creator_id, workspace_id, status, xp_awarded)
      values (p_mission, v_creator, v_ws, 'joined', 10)
      returning * into v_sub;
  exception when unique_violation then
    raise exception 'already_joined';
  end;
  update public.creators set xp = xp + 10 where id = v_creator;
  return v_sub;
end;
$$;

-- Latest definition: 0017
create or replace function public.apply_mission(p_mission uuid)
returns public.mission_submissions
language plpgsql security definer set search_path = public
as $$
declare
  v_creator uuid := auth.uid();
  v_ws uuid;
  v_level text;
  m record;
  v_sub public.mission_submissions;
begin
  if v_creator is null then raise exception 'not_authenticated'; end if;

  select workspace_id, level into v_ws, v_level
    from public.creators where id = v_creator;
  if v_ws is null then raise exception 'not_found'; end if;

  select id, workspace_id, status, access_type, deadline, required_level
    into m from public.missions where id = p_mission;
  if m.id is null or m.workspace_id <> v_ws then raise exception 'not_found'; end if;
  if m.status <> 'active' then raise exception 'closed'; end if;
  if m.access_type <> 'application' then raise exception 'not_application'; end if;
  if m.deadline is not null and m.deadline < (now() at time zone 'Asia/Hong_Kong')::date then raise exception 'closed'; end if;

  -- level_ordinal is 1-indexed (L0=1, L1=2, L2=3...) — compare against
  -- level_ordinal('L2'), NOT a bare 2, so the verification gate applies to L2+
  -- only and L0/L1 missions stay XP-only.
  if public.level_ordinal(m.required_level) >= public.level_ordinal('L2') then
    if public.level_ordinal(v_level) < public.level_ordinal(m.required_level) then
      raise exception 'level_locked';
    elsif not exists (
      select 1 from public.creator_social_accounts
      where creator_id = v_creator and owner_verified
    ) then
      raise exception 'verification_required';
    end if;
  elsif public.level_ordinal(v_level) < public.level_ordinal(m.required_level) then
    raise exception 'level_locked';
  end if;

  begin
    insert into public.mission_submissions
      (mission_id, creator_id, workspace_id, status, xp_awarded)
      values (p_mission, v_creator, v_ws, 'applied', 0)
      returning * into v_sub;
  exception when unique_violation then
    raise exception 'already_applied';
  end;
  return v_sub;
end;
$$;

-- Latest definition: 20261113090000
create or replace function public.resubmit_mission(
  p_mission uuid,
  p_urls text[],
  p_data jsonb,
  p_request uuid
)
returns public.mission_submissions
language plpgsql security definer set search_path = ''
as $$
declare
  v_creator uuid := auth.uid();
  v_mode text;
  v_mission_status text;
  v_limit smallint;
  v_sla integer;
  v_deadline date;
  v_sub public.mission_submissions;
  v_existing public.mission_submission_events;
  v_hash text;
begin
  if v_creator is null then raise exception 'not_authenticated'; end if;
  if p_request is null then raise exception 'invalid_request'; end if;
  if p_urls is null or array_length(p_urls, 1) is null then raise exception 'empty_urls'; end if;
  if not private.valid_legacy_evidence(p_urls) then raise exception 'invalid_evidence'; end if;

  select creator_workflow_mode, status, revision_limit, review_sla_hours, deadline
    into v_mode, v_mission_status, v_limit, v_sla, v_deadline
    from public.missions where id = p_mission;
  if v_mode is null then raise exception 'wrong_state'; end if;
  if v_mode = 'active_workspace' then raise exception 'workflow_mode_mismatch'; end if;
  if v_mission_status <> 'active' then raise exception 'not_open'; end if;

  select * into v_sub from public.mission_submissions
    where mission_id = p_mission and creator_id = v_creator
    for update;
  if v_sub.id is null then raise exception 'wrong_state'; end if;

  v_hash := encode(sha256(convert_to(jsonb_build_object(
    'mission', p_mission,
    'urls', to_jsonb(p_urls),
    'data', coalesce(p_data, '{}'::jsonb)
  )::text, 'UTF8')), 'hex');

  select * into v_existing from public.mission_submission_events
    where mission_submission_id = v_sub.id and request_id = p_request;
  if v_existing.id is not null then
    if v_existing.payload_hash <> v_hash then
      raise exception using errcode = 'P0001', message = 'IDEMPOTENCY_CONFLICT';
    end if;
    return v_sub;
  end if;

  if v_sub.status <> 'rejected' then raise exception 'wrong_state'; end if;
  if v_sub.resubmit_count >= coalesce(v_limit, 0) then raise exception 'revision_limit_reached'; end if;
  if v_deadline is not null and v_deadline < (now() at time zone 'Asia/Hong_Kong')::date then raise exception 'deadline_passed'; end if;

  insert into public.mission_submission_events(
    workspace_id, mission_submission_id, creator_id, event, previous_status,
    reviewer_notes_snapshot, points_snapshot, xp_snapshot,
    evidence_revision_snapshot, payload_hash, request_id
  ) values (
    v_sub.workspace_id, v_sub.id, v_sub.creator_id, 'resubmitted', v_sub.status,
    v_sub.reviewer_notes, v_sub.points_awarded, v_sub.xp_awarded,
    v_sub.evidence_revision, v_hash, p_request
  );

  update public.mission_submissions set
    status = 'submitted',
    content_urls = p_urls,
    submission_data = coalesce(p_data, '{}'::jsonb),
    submitted_at = now(),
    review_deadline = now() + make_interval(hours => coalesce(v_sla, 48)),
    reviewed_at = null,
    reviewer_notes = null,
    resubmit_count = resubmit_count + 1
    where id = v_sub.id
    returning * into v_sub;

  return v_sub;
end;
$$;

-- Latest definition: 20260715163350 (final definition)
create or replace function private.create_mission_workflow(p_submission uuid)
returns public.mission_workflows
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_creator uuid := (select auth.uid());
  v_service boolean := coalesce((select auth.jwt() ->> 'role') = 'service_role', false);
  v_submission public.mission_submissions;
  v_mission public.missions;
  v_workflow public.mission_workflows;
  v_item public.mission_work_items;
  v_template record;
  v_required_count integer;
  v_initial_item_state text;
  v_accepted_at timestamptz := now();
begin
  if v_creator is null and not v_service then raise exception 'not_authenticated'; end if;

  select s.* into v_submission
  from public.mission_submissions s
  where s.id = p_submission
    and (v_service or exists (
      select 1 from public.creators c
      where c.id = v_creator and c.id = s.creator_id and c.workspace_id = s.workspace_id
    ))
  for update;
  if v_submission.id is null then raise exception 'not_found'; end if;

  select * into v_workflow
  from public.mission_workflows
  where mission_submission_id = v_submission.id
    and workspace_id = v_submission.workspace_id;
  if v_workflow.id is not null then
    return private.refresh_mission_workflow_state(v_workflow.id);
  end if;

  if v_submission.status <> 'joined' then raise exception 'wrong_state'; end if;
  select * into v_mission from public.missions
  where id = v_submission.mission_id and workspace_id = v_submission.workspace_id;
  if v_mission.id is null then raise exception 'workspace_mismatch'; end if;
  if v_mission.creator_workflow_mode <> 'active_workspace' then raise exception 'legacy_mission'; end if;

  select count(*) into v_required_count
  from public.mission_deliverable_templates
  where mission_id = v_mission.id and workspace_id = v_mission.workspace_id and required;
  if v_required_count = 0 then raise exception 'required_deliverable_missing'; end if;

  insert into public.mission_workflows (
    workspace_id, mission_submission_id, state, accepted_at, deadline,
    fulfillment_required, revision_limit, review_sla_hours, revision_response_hours
  ) values (
    v_submission.workspace_id, v_submission.id, 'accepted', v_accepted_at,
    -- Last instant of the Hong Kong deadline day, so it is usable and still displays as that date.
    ((v_mission.deadline + 1)::timestamp at time zone 'Asia/Hong_Kong') - interval '1 microsecond', v_mission.fulfillment_required,
    v_mission.revision_limit, v_mission.review_sla_hours, v_mission.revision_response_hours
  )
  on conflict (mission_submission_id) do nothing
  returning * into v_workflow;

  if v_workflow.id is null then
    select * into v_workflow from public.mission_workflows
    where mission_submission_id = v_submission.id and workspace_id = v_submission.workspace_id;
    return private.refresh_mission_workflow_state(v_workflow.id);
  end if;

  v_initial_item_state := case when v_workflow.fulfillment_required
    then 'blocked_by_fulfillment' else 'drafting' end;

  for v_template in
    select t.*, coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'category', r.category, 'text', r.requirement_text,
        'required', r.required, 'position', r.position
      ) order by r.position, r.id)
      from public.mission_deliverable_requirements r
      where r.mission_deliverable_template_id = t.id and r.workspace_id = t.workspace_id
    ), '[]'::jsonb) as requirement_snapshot
    from public.mission_deliverable_templates t
    where t.mission_id = v_mission.id and t.workspace_id = v_mission.workspace_id
    order by t.position, t.id
  loop
    insert into public.mission_work_items (
      workspace_id, mission_workflow_id, source_template_id, title, platform,
      requirements_snapshot, required, position, deadline, state
    ) values (
      v_submission.workspace_id, v_workflow.id, v_template.id, v_template.title,
      v_template.platform, v_template.requirement_snapshot, v_template.required,
      v_template.position,
      case when v_template.draft_due_offset_hours is null then v_workflow.deadline
           else least(
             v_accepted_at + make_interval(hours => v_template.draft_due_offset_hours),
             coalesce(v_workflow.deadline, 'infinity'::timestamptz)
           ) end,
      v_initial_item_state
    ) returning * into v_item;
    insert into public.mission_working_drafts (workspace_id, mission_work_item_id)
    values (v_submission.workspace_id, v_item.id);
  end loop;

  if v_workflow.fulfillment_required then
    insert into public.mission_fulfillments (workspace_id, mission_workflow_id, status)
    values (v_submission.workspace_id, v_workflow.id, 'preparing');
  end if;
  insert into public.mission_workflow_events (
    workspace_id, mission_workflow_id, actor_type, actor_id, event_type,
    entity_type, entity_id, metadata
  ) values (
    v_submission.workspace_id, v_workflow.id,
    case when v_creator is null then 'system' else 'creator' end,
    v_creator, 'workflow_created', 'mission_workflow', v_workflow.id,
    jsonb_build_object('fulfillment_required', v_workflow.fulfillment_required)
  );
  return private.refresh_mission_workflow_state(v_workflow.id);
end;
$$;

-- Latest definition: 0006
create or replace function public.redeem_gift(p_gift uuid)
returns public.redemptions
language plpgsql security definer set search_path = public
as $$
declare
  v_creator uuid := auth.uid();
  v_ws uuid;
  g record;
  v_code_id uuid;
  v_code text;
  v_bal int;
  v_red public.redemptions;
begin
  if v_creator is null then raise exception 'not_authenticated'; end if;

  select workspace_id into v_ws from public.creators where id = v_creator;
  if v_ws is null then raise exception 'not_found'; end if;

  -- Lock the gift row to serialise concurrent redeems of the same gift.
  select id, workspace_id, status, points_cost, stock_remaining, valid_from, valid_to, name
    into g from public.redemption_gifts where id = p_gift for update;
  if g.id is null or g.workspace_id <> v_ws then raise exception 'not_found'; end if;
  if g.status <> 'available' then raise exception 'closed'; end if;
  if g.valid_from is not null and g.valid_from > (now() at time zone 'Asia/Hong_Kong')::date then raise exception 'closed'; end if;
  if g.valid_to   is not null and g.valid_to   < (now() at time zone 'Asia/Hong_Kong')::date then raise exception 'closed'; end if;
  if g.stock_remaining <= 0 then raise exception 'out_of_stock'; end if;

  select balance into v_bal from public.point_balances
    where creator_id = v_creator and workspace_id = v_ws;
  if v_bal is null or v_bal < g.points_cost then raise exception 'insufficient_points'; end if;

  -- Atomic claim of one available code from the pool.
  update public.redemption_codes set status = 'issued', issued_to = v_creator, issued_at = now()
    where id = (
      select id from public.redemption_codes
      where gift_id = p_gift and status = 'available'
      limit 1 for update skip locked
    )
    returning id, code into v_code_id, v_code;
  if v_code_id is null then raise exception 'out_of_stock'; end if;

  -- Deduct points atomically. The `balance >= points_cost` guard makes this race-safe:
  -- two concurrent redeems of DIFFERENT gifts by the same creator can both pass the
  -- read-check above, but only one can satisfy this predicate at UPDATE time. A null
  -- return means the balance was drained in between → insufficient_points (the whole
  -- tx, including the code claim above, rolls back).
  update public.point_balances set balance = balance - g.points_cost, updated_at = now()
    where creator_id = v_creator and workspace_id = v_ws and balance >= g.points_cost
    returning balance into v_bal;
  if v_bal is null then raise exception 'insufficient_points'; end if;
  insert into public.point_transactions
    (creator_id, workspace_id, type, delta, balance_after, source_ref, description)
    values (v_creator, v_ws, 'redeem', -g.points_cost, v_bal,
            'redemption:' || p_gift, g.name);

  -- Decrement stock + record the redemption.
  update public.redemption_gifts set stock_remaining = stock_remaining - 1 where id = p_gift;
  insert into public.redemptions
    (creator_id, workspace_id, gift_id, code_id, code, points_spent, status)
    values (v_creator, v_ws, p_gift, v_code_id, v_code, g.points_cost, 'fulfilled')
    returning * into v_red;
  return v_red;
end;
$$;

commit;
