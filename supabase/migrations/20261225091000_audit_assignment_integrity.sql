begin;

create or replace function private.join_mission(p_mission uuid)
returns public.mission_submissions
language plpgsql security definer set search_path = ''
as $$
declare
  v_creator uuid := auth.uid();
  v_ws uuid;
  v_level text;
  v_mission public.missions;
  v_join_xp integer;
  v_sub public.mission_submissions;
begin
  if v_creator is null then raise exception 'not_authenticated'; end if;
  select workspace_id, level into v_ws, v_level from public.creators where id = v_creator;
  if v_ws is null then raise exception 'not_found'; end if;

  select * into v_mission from public.missions where id = p_mission and workspace_id = v_ws for update;
  if not found then raise exception 'not_found'; end if;
  if v_mission.status <> 'active' then raise exception 'closed'; end if;
  if v_mission.access_type <> 'open' then raise exception 'not_open'; end if;
  if v_mission.deadline < (clock_timestamp() at time zone 'Asia/Hong_Kong')::date then raise exception 'closed'; end if;

  if public.level_ordinal(v_level) < public.level_ordinal(v_mission.required_level) then
    raise exception 'level_locked';
  elsif public.level_ordinal(v_mission.required_level) >= public.level_ordinal('L2') and not exists (
    select 1 from public.creator_social_accounts where creator_id = v_creator and owner_verified
  ) then
    raise exception 'verification_required';
  end if;

  if exists (select 1 from public.mission_submissions where mission_id = p_mission and creator_id = v_creator) then
    raise exception 'already_joined';
  end if;

  update public.missions set filled = filled + 1
    where id = p_mission and filled < quota;
  if not found then raise exception 'mission_full'; end if;
  v_join_xp := case when v_mission.creator_workflow_mode = 'active_workspace' then 0 else 10 end;

  begin
    insert into public.mission_submissions (mission_id, creator_id, workspace_id, status, xp_awarded)
      values (p_mission, v_creator, v_ws, 'joined', v_join_xp) returning * into v_sub;
  exception when unique_violation then
    raise exception 'already_joined';
  end;
  if v_join_xp > 0 then
    update public.creators set xp = xp + v_join_xp where id = v_creator;
  end if;
  return v_sub;
end;
$$;

create or replace function public.join_mission(p_mission uuid)
returns public.mission_submissions
language plpgsql security definer set search_path = ''
as $$
declare
  v_mode text;
begin
  select m.creator_workflow_mode into v_mode
    from public.missions m
    join public.creators c on c.workspace_id = m.workspace_id and c.id = auth.uid()
    where m.id = p_mission for update of m;
  if v_mode = 'active_workspace' then raise exception 'workflow_mode_mismatch'; end if;
  return private.join_mission(p_mission);
end;
$$;

create or replace function public.apply_mission(p_mission uuid)
returns public.mission_submissions
language plpgsql security definer set search_path = ''
as $$
declare
  v_creator uuid := auth.uid();
  v_ws uuid;
  v_level text;
  v_mission public.missions;
  v_sub public.mission_submissions;
begin
  if v_creator is null then raise exception 'not_authenticated'; end if;
  select workspace_id, level into v_ws, v_level from public.creators where id = v_creator;
  if v_ws is null then raise exception 'not_found'; end if;

  select * into v_mission from public.missions where id = p_mission and workspace_id = v_ws for share;
  if not found then raise exception 'not_found'; end if;
  if v_mission.status <> 'active' then raise exception 'closed'; end if;
  if v_mission.access_type <> 'application' then raise exception 'not_application'; end if;
  if v_mission.deadline < (clock_timestamp() at time zone 'Asia/Hong_Kong')::date then raise exception 'closed'; end if;

  if public.level_ordinal(v_level) < public.level_ordinal(v_mission.required_level) then
    raise exception 'level_locked';
  elsif public.level_ordinal(v_mission.required_level) >= public.level_ordinal('L2') and not exists (
    select 1 from public.creator_social_accounts where creator_id = v_creator and owner_verified
  ) then
    raise exception 'verification_required';
  end if;

  begin
    insert into public.mission_submissions (mission_id, creator_id, workspace_id, status, xp_awarded)
      values (p_mission, v_creator, v_ws, 'applied', 0) returning * into v_sub;
  exception when unique_violation then
    raise exception 'already_applied';
  end;
  return v_sub;
end;
$$;

create or replace function public.accept_application(p_submission uuid)
returns public.mission_submissions
language plpgsql security definer set search_path = ''
as $$
declare
  v_sub public.mission_submissions;
  v_mission public.missions;
begin
  select * into v_sub from public.mission_submissions where id = p_submission for update;
  if not found then raise exception 'not_found'; end if;
  if v_sub.status = 'joined' then return v_sub; end if;
  if v_sub.status <> 'applied' then raise exception 'wrong_state'; end if;

  select * into v_mission from public.missions
    where id = v_sub.mission_id and workspace_id = v_sub.workspace_id for update;
  if not found then raise exception 'not_found'; end if;
  if v_mission.status <> 'active' or v_mission.deadline < (clock_timestamp() at time zone 'Asia/Hong_Kong')::date then
    raise exception 'closed';
  end if;

  update public.missions set filled = filled + 1 where id = v_mission.id and filled < quota;
  if not found then raise exception 'mission_full'; end if;

  if v_mission.creator_workflow_mode = 'active_workspace' then
    update public.mission_submissions set status = 'joined' where id = p_submission returning * into v_sub;
  else
    update public.mission_submissions set status = 'joined', xp_awarded = xp_awarded + 10
      where id = p_submission returning * into v_sub;
    update public.creators set xp = xp + 10 where id = v_sub.creator_id;
  end if;
  return v_sub;
end;
$$;

create or replace function public.submit_mission(p_mission uuid, p_urls text[], p_data jsonb)
returns public.mission_submissions
language plpgsql security definer set search_path = ''
as $$
declare
  v_creator uuid := auth.uid();
  v_mission public.missions;
  v_sub public.mission_submissions;
  v_submission_xp integer;
begin
  if v_creator is null then raise exception 'not_authenticated'; end if;
  if p_urls is null or array_length(p_urls, 1) is null then raise exception 'empty_urls'; end if;

  select * into v_sub from public.mission_submissions
    where mission_id = p_mission and creator_id = v_creator for update;
  select * into v_mission from public.missions where id = p_mission for share;
  if v_mission.creator_workflow_mode = 'active_workspace' then raise exception 'workflow_mode_mismatch'; end if;
  if v_sub.id is null or v_sub.status <> 'joined' then raise exception 'wrong_state'; end if;
  if v_mission.status not in ('active', 'closed') then raise exception 'not_open'; end if;
  if v_mission.deadline < (clock_timestamp() at time zone 'Asia/Hong_Kong')::date then raise exception 'deadline_passed'; end if;

  v_submission_xp := case when exists (
    select 1 from public.legacy_evidence_corrections
      where submission_id = v_sub.id and workspace_id = v_sub.workspace_id
  ) then 0 else 25 end;

  update public.mission_submissions set
    status = 'submitted',
    content_urls = p_urls,
    submission_data = coalesce(p_data, '{}'::jsonb),
    submitted_at = now(),
    review_deadline = now() + make_interval(hours => coalesce(v_mission.review_sla_hours, 48)),
    xp_awarded = xp_awarded + v_submission_xp
    where id = v_sub.id returning * into v_sub;
  if v_submission_xp > 0 then
    update public.creators set xp = xp + v_submission_xp where id = v_creator;
  end if;
  return v_sub;
end;
$$;

create or replace function public.resubmit_mission(p_mission uuid, p_urls text[], p_data jsonb, p_request uuid)
returns public.mission_submissions
language plpgsql security definer set search_path = ''
as $$
declare
  v_creator uuid := auth.uid();
  v_mission public.missions;
  v_sub public.mission_submissions;
  v_existing public.mission_submission_events;
  v_hash text;
begin
  if v_creator is null then raise exception 'not_authenticated'; end if;
  if p_request is null then raise exception 'invalid_request'; end if;
  if p_urls is null or array_length(p_urls, 1) is null then raise exception 'empty_urls'; end if;
  if not private.valid_legacy_evidence(p_urls) then raise exception 'invalid_evidence'; end if;

  select * into v_sub from public.mission_submissions
    where mission_id = p_mission and creator_id = v_creator for update;
  select * into v_mission from public.missions where id = p_mission for share;
  if v_mission.id is null or v_mission.creator_workflow_mode is null then raise exception 'wrong_state'; end if;
  if v_mission.creator_workflow_mode = 'active_workspace' then raise exception 'workflow_mode_mismatch'; end if;
  if v_mission.status not in ('active', 'closed') then raise exception 'not_open'; end if;
  if v_sub.id is null then raise exception 'wrong_state'; end if;

  v_hash := encode(sha256(convert_to(jsonb_build_object(
    'mission', p_mission, 'urls', to_jsonb(p_urls), 'data', coalesce(p_data, '{}'::jsonb)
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
  if v_sub.resubmit_count >= coalesce(v_mission.revision_limit, 0) then raise exception 'revision_limit_reached'; end if;
  if v_mission.deadline < (clock_timestamp() at time zone 'Asia/Hong_Kong')::date then raise exception 'deadline_passed'; end if;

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
    review_deadline = now() + make_interval(hours => coalesce(v_mission.review_sla_hours, 48)),
    reviewed_at = null,
    reviewer_notes = null,
    resubmit_count = resubmit_count + 1
    where id = v_sub.id returning * into v_sub;
  return v_sub;
end;
$$;

create or replace function private.create_mission_workflow(p_submission uuid)
returns public.mission_workflows
language plpgsql security definer set search_path = ''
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

  select s.* into v_submission from public.mission_submissions s
    where s.id = p_submission and (v_service or exists (
      select 1 from public.creators c where c.id = v_creator and c.id = s.creator_id and c.workspace_id = s.workspace_id
    )) for update;
  if v_submission.id is null then raise exception 'not_found'; end if;

  select * into v_workflow from public.mission_workflows
    where mission_submission_id = v_submission.id and workspace_id = v_submission.workspace_id;
  if v_workflow.id is not null then return private.refresh_mission_workflow_state(v_workflow.id); end if;

  if v_submission.status <> 'joined' then raise exception 'wrong_state'; end if;
  select * into v_mission from public.missions
    where id = v_submission.mission_id and workspace_id = v_submission.workspace_id;
  if v_mission.id is null then raise exception 'workspace_mismatch'; end if;
  if v_mission.creator_workflow_mode <> 'active_workspace' then raise exception 'legacy_mission'; end if;

  select count(*) into v_required_count from public.mission_deliverable_templates
    where mission_id = v_mission.id and workspace_id = v_mission.workspace_id and required;
  if v_required_count = 0 then raise exception 'required_deliverable_missing'; end if;

  insert into public.mission_workflows (
    workspace_id, mission_submission_id, state, accepted_at, deadline,
    fulfillment_required, revision_limit, review_sla_hours, revision_response_hours
  ) values (
    v_submission.workspace_id, v_submission.id, 'accepted', v_accepted_at,
    ((v_mission.deadline + 1)::timestamp at time zone 'Asia/Hong_Kong') - interval '1 microsecond',
    v_mission.fulfillment_required, v_mission.revision_limit, v_mission.review_sla_hours, v_mission.revision_response_hours
  ) on conflict (mission_submission_id) do nothing returning * into v_workflow;

  if v_workflow.id is null then
    select * into v_workflow from public.mission_workflows
      where mission_submission_id = v_submission.id and workspace_id = v_submission.workspace_id;
    return private.refresh_mission_workflow_state(v_workflow.id);
  end if;

  v_initial_item_state := case when v_workflow.fulfillment_required then 'blocked_by_fulfillment' else 'drafting' end;
  for v_template in
    select t.*, coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'category', r.category, 'text', r.requirement_text, 'required', r.required, 'position', r.position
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
      v_template.platform, v_template.requirement_snapshot, v_template.required, v_template.position,
      case when v_template.draft_due_offset_hours is null then v_workflow.deadline
           else least(v_accepted_at + make_interval(hours => v_template.draft_due_offset_hours),
                      coalesce(v_workflow.deadline, 'infinity'::timestamptz)) end,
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
    workspace_id, mission_workflow_id, actor_type, actor_id, event_type, entity_type, entity_id, metadata
  ) values (
    v_submission.workspace_id, v_workflow.id,
    case when v_creator is null then 'system' else 'creator' end, v_creator,
    'workflow_created', 'mission_workflow', v_workflow.id,
    jsonb_build_object('fulfillment_required', v_workflow.fulfillment_required)
  );
  return private.refresh_mission_workflow_state(v_workflow.id);
end;
$$;

create or replace function public.author_mission_workflow(
  p_mission_id uuid, p_mission jsonb, p_policy jsonb, p_templates jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_mission public.missions;
  v_write public.missions;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  if p_mission_id is not null then
    select * into v_mission from public.missions where id = p_mission_id for update;
    if not found then raise exception 'mission_not_found'; end if;
    if p_mission ? 'expected_updated_at'
      and (p_mission->>'expected_updated_at')::timestamptz is distinct from v_mission.updated_at then
      raise exception 'stale_edit';
    end if;
    if v_mission.status = 'closed' then raise exception 'stale_edit'; end if;

    v_write := jsonb_populate_record(v_mission, p_mission || p_policy);
    if v_mission.status <> 'draft' and
      (v_write.slug, v_write.mission_type) is distinct from (v_mission.slug, v_mission.mission_type) then
      raise exception 'stale_edit';
    end if;
    if (v_mission.filled > 0 or exists (
      select 1 from public.mission_submissions s where s.mission_id = v_mission.id
        and s.status in ('applied', 'joined', 'submitted', 'under_review', 'approved')
    )) and (
      (v_write.points_reward, v_write.cash_reward, v_write.cpm_rate, v_write.cpm_budget_pool,
       v_write.access_type, v_write.required_level) is distinct from
      (v_mission.points_reward, v_mission.cash_reward, v_mission.cpm_rate, v_mission.cpm_budget_pool,
       v_mission.access_type, v_mission.required_level)
      or v_write.quota < greatest(v_mission.quota, v_mission.filled)
      or v_write.deadline < v_mission.deadline
    ) then
      raise exception 'engagement_locked';
    end if;
  end if;

  return private.author_mission_workflow(p_mission_id, p_mission - 'expected_updated_at', p_policy, p_templates);
end;
$$;

revoke all on function private.join_mission(uuid), private.create_mission_workflow(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.join_mission(uuid), public.apply_mission(uuid),
  public.submit_mission(uuid, text[], jsonb), public.resubmit_mission(uuid, text[], jsonb, uuid) from public, anon;
grant execute on function public.join_mission(uuid), public.apply_mission(uuid),
  public.submit_mission(uuid, text[], jsonb), public.resubmit_mission(uuid, text[], jsonb, uuid) to authenticated, service_role;
revoke all on function public.accept_application(uuid), public.author_mission_workflow(uuid, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.accept_application(uuid), public.author_mission_workflow(uuid, jsonb, jsonb, jsonb)
  to service_role;

commit;
