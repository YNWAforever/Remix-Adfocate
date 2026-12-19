begin;

-- One active plan per owned Studio thread. The plan stores the campaign
-- reference it was last confirmed against, so removing or updating campaign
-- context never silently rewrites or deletes an existing plan.
create table public.studio_campaign_plans (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  creator_id uuid not null references public.creators(id) on delete cascade,
  thread_id uuid not null,
  brand_id uuid not null,
  campaign_id uuid not null,
  campaign_version text not null,
  campaign_title text not null,
  steps jsonb not null,
  revision integer not null default 1,
  updated_at timestamptz not null default now(),
  constraint studio_campaign_plan_brand foreign key (brand_id, workspace_id, creator_id)
    references public.studio_brand_profiles(id, workspace_id, creator_id) on delete cascade,
  constraint studio_campaign_plan_thread foreign key (thread_id, workspace_id, creator_id)
    references public.studio_threads(id, workspace_id, creator_id) on delete cascade,
  constraint studio_campaign_plan_owner unique (workspace_id, creator_id, thread_id),
  constraint studio_campaign_plan_identity unique (id, workspace_id, creator_id, thread_id),
  constraint studio_campaign_plan_revision check (revision > 0 and revision <= 1000000),
  constraint studio_campaign_plan_title check (char_length(campaign_title) between 1 and 80 and campaign_title = btrim(campaign_title)),
  constraint studio_campaign_plan_version check (campaign_version ~ '^campaign:[a-z][a-z0-9-]{1,31}:[0-9a-f]{16}$'),
  constraint studio_campaign_plan_steps check (jsonb_typeof(steps) = 'array' and case when jsonb_typeof(steps) = 'array' then jsonb_array_length(steps) between 1 and 8 else false end)
);

alter table public.studio_campaign_plans enable row level security;
revoke all on public.studio_campaign_plans from public, anon, authenticated, service_role;
grant select on public.studio_campaign_plans to service_role;

-- A dismissed plan offer belongs to one thread and one campaign version.
create table public.studio_campaign_plan_dismissals (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  creator_id uuid not null references public.creators(id) on delete cascade,
  thread_id uuid not null,
  campaign_version text not null,
  created_at timestamptz not null default now(),
  constraint studio_campaign_plan_dismissal_thread foreign key (thread_id, workspace_id, creator_id)
    references public.studio_threads(id, workspace_id, creator_id) on delete cascade,
  constraint studio_campaign_plan_dismissal_version check (campaign_version ~ '^campaign:[a-z][a-z0-9-]{1,31}:[0-9a-f]{16}$'),
  primary key (workspace_id, creator_id, thread_id, campaign_version)
);

alter table public.studio_campaign_plan_dismissals enable row level security;
revoke all on public.studio_campaign_plan_dismissals from public, anon, authenticated, service_role;
grant select on public.studio_campaign_plan_dismissals to service_role;

-- At most one composer step link per thread. The link is bound to a plan
-- revision and to an unfinished step; any newer plan revision clears it.
create table public.studio_campaign_plan_links (
  workspace_id uuid not null,
  creator_id uuid not null,
  thread_id uuid not null,
  plan_id uuid not null,
  plan_revision integer not null,
  step_id text not null,
  updated_at timestamptz not null default now(),
  constraint studio_campaign_plan_link_thread foreign key (thread_id, workspace_id, creator_id)
    references public.studio_threads(id, workspace_id, creator_id) on delete cascade,
  constraint studio_campaign_plan_link_plan foreign key (plan_id, workspace_id, creator_id, thread_id)
    references public.studio_campaign_plans(id, workspace_id, creator_id, thread_id) on delete cascade,
  constraint studio_campaign_plan_link_revision check (plan_revision > 0),
  constraint studio_campaign_plan_link_step check (char_length(step_id) between 1 and 80 and step_id = btrim(step_id)),
  primary key (workspace_id, creator_id, thread_id)
);

alter table public.studio_campaign_plan_links enable row level security;
revoke all on public.studio_campaign_plan_links from public, anon, authenticated, service_role;
grant select on public.studio_campaign_plan_links to service_role;

-- Replay receipts hold only row versions and a SHA-256 digest of normalized
-- arguments. No step text, campaign title or result text is stored here.
create table public.studio_campaign_plan_requests (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  creator_id uuid not null references public.creators(id) on delete cascade,
  brand_id uuid not null,
  thread_id uuid not null,
  request_id uuid not null,
  action text not null,
  plan_id uuid not null,
  plan_revision integer not null,
  payload_hash bytea not null,
  created_at timestamptz not null default now(),
  constraint studio_campaign_plan_request_brand foreign key (brand_id, workspace_id, creator_id)
    references public.studio_brand_profiles(id, workspace_id, creator_id) on delete cascade,
  constraint studio_campaign_plan_request_thread foreign key (thread_id, workspace_id, creator_id)
    references public.studio_threads(id, workspace_id, creator_id) on delete cascade,
  constraint studio_campaign_plan_request_action check (action in ('save', 'step', 'remove')),
  constraint studio_campaign_plan_request_revision check (plan_revision > 0),
  constraint studio_campaign_plan_request_hash check (octet_length(payload_hash) = 32),
  primary key (workspace_id, creator_id, request_id)
);

alter table public.studio_campaign_plan_requests enable row level security;
revoke all on public.studio_campaign_plan_requests from public, anon, authenticated, service_role;

create function private.studio_campaign_plan_steps(p_steps jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  normalized jsonb := '[]'::jsonb;
  entry jsonb;
  step_id text;
  step_text text;
  done_value boolean;
  seen text[] := '{}';
begin
  if p_steps is null or jsonb_typeof(p_steps) <> 'array'
    or jsonb_array_length(p_steps) < 1 or jsonb_array_length(p_steps) > 8 then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  for entry in select value from pg_catalog.jsonb_array_elements(p_steps) loop
    if jsonb_typeof(entry) <> 'object'
      or not (entry ?& array['id', 'text', 'done'])
      or (entry - array['id', 'text', 'done']) <> '{}'::jsonb
      or jsonb_typeof(entry->'id') <> 'string'
      or jsonb_typeof(entry->'text') <> 'string'
      or jsonb_typeof(entry->'done') <> 'boolean' then
      raise exception 'INVALID_CAMPAIGN_PLAN';
    end if;
    step_id := btrim(entry->>'id');
    if char_length(step_id) not between 1 and 80 or step_id = any(seen) then
      raise exception 'INVALID_CAMPAIGN_PLAN';
    end if;
    seen := array_append(seen, step_id);
    step_text := btrim(regexp_replace(entry->>'text', '[[:cntrl:][:space:]]+', ' ', 'g'));
    if char_length(step_text) not between 1 and 140 then
      raise exception 'INVALID_CAMPAIGN_PLAN';
    end if;
    done_value := (entry->>'done')::boolean;
    normalized := normalized || jsonb_build_array(jsonb_build_object('id', step_id, 'text', step_text, 'done', done_value));
  end loop;
  return normalized;
end $$;

create function public.save_studio_campaign_plan(
  p_workspace uuid,
  p_creator uuid,
  p_brand uuid,
  p_thread uuid,
  p_plan uuid,
  p_revision integer,
  p_request uuid,
  p_campaign uuid,
  p_campaign_version text,
  p_campaign_title text,
  p_payload jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  version_value text;
  title_value text;
  steps_value jsonb;
  request_hash bytea;
  existing_request public.studio_campaign_plan_requests;
  existing_plan public.studio_campaign_plans;
  saved_row public.studio_campaign_plans;
  thread_row public.studio_threads;
  result jsonb;
begin
  if p_workspace is null or p_creator is null or p_brand is null or p_thread is null or p_request is null
    or p_campaign is null or p_campaign_version is null or p_campaign_title is null
    or p_revision is null or p_revision < 0 or p_revision >= 1000000
    or ((p_revision = 0) <> (p_plan is null)) then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  version_value := btrim(p_campaign_version);
  if version_value !~ '^campaign:[a-z][a-z0-9-]{1,31}:[0-9a-f]{16}$' then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  title_value := btrim(regexp_replace(p_campaign_title, '[[:cntrl:][:space:]]+', ' ', 'g'));
  if char_length(title_value) not between 1 and 80 then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 12000
    or not (p_payload ? 'steps') or (p_payload - 'steps') <> '{}'::jsonb then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  steps_value := private.studio_campaign_plan_steps(p_payload->'steps');
  request_hash := pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_object(
    'brandId', p_brand,
    'threadId', p_thread,
    'planId', p_plan,
    'revision', p_revision,
    'campaignId', p_campaign,
    'campaignVersion', version_value,
    'campaignTitle', title_value,
    'steps', steps_value
  )::text, 'UTF8'));

  perform 1 from public.creators
    where id = p_creator and workspace_id = p_workspace and status in ('active', 'pending_review')
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;

  select * into existing_request from public.studio_campaign_plan_requests
    where workspace_id = p_workspace and creator_id = p_creator and request_id = p_request
    for update;
  if existing_request.request_id is not null then
    if existing_request.action <> 'save' or existing_request.payload_hash <> request_hash then
      raise exception 'CAMPAIGN_REQUEST_MISMATCH';
    end if;
    select * into saved_row from public.studio_campaign_plans
      where workspace_id = p_workspace and creator_id = p_creator and id = existing_request.plan_id
        and revision = existing_request.plan_revision and thread_id = p_thread and brand_id = p_brand;
    if not found then
      raise exception 'STALE_CAMPAIGN_PLAN';
    end if;
    return jsonb_build_object(
      'id', saved_row.id,
      'threadId', saved_row.thread_id,
      'brandId', saved_row.brand_id,
      'campaignId', saved_row.campaign_id,
      'campaignVersion', saved_row.campaign_version,
      'campaignTitle', saved_row.campaign_title,
      'revision', saved_row.revision,
      'steps', saved_row.steps,
      'updatedAt', to_jsonb(saved_row.updated_at)
    );
  end if;

  perform 1 from public.studio_brand_profiles
    where id = p_brand and workspace_id = p_workspace and creator_id = p_creator
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  select * into thread_row from public.studio_threads
    where id = p_thread and workspace_id = p_workspace and creator_id = p_creator
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  if thread_row.brand_id is null then
    if p_brand <> p_creator then
      raise exception 'INVALID_CAMPAIGN_PLAN';
    end if;
  elsif thread_row.brand_id <> p_brand then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;

  if p_revision = 0 then
    perform 1 from public.studio_campaign_contexts
      where workspace_id = p_workspace and creator_id = p_creator and brand_id = p_brand
        and id = p_campaign and title = title_value;
    if not found then
      raise exception 'STALE_CAMPAIGN_CONTEXT';
    end if;
    insert into public.studio_campaign_plans(
      id, workspace_id, creator_id, thread_id, brand_id, campaign_id, campaign_version, campaign_title, steps
    ) values (
      pg_catalog.gen_random_uuid(), p_workspace, p_creator, p_thread, p_brand, p_campaign, version_value, title_value, steps_value
    )
    on conflict (workspace_id, creator_id, thread_id) do nothing
    returning * into saved_row;
  else
    select * into existing_plan from public.studio_campaign_plans
      where workspace_id = p_workspace and creator_id = p_creator and thread_id = p_thread
        and brand_id = p_brand and id = p_plan and revision = p_revision
      for update;
    if not found then
      raise exception 'STALE_CAMPAIGN_PLAN';
    end if;
    if existing_plan.campaign_id <> p_campaign
      or existing_plan.campaign_version <> version_value
      or existing_plan.campaign_title <> title_value then
      perform 1 from public.studio_campaign_contexts
        where workspace_id = p_workspace and creator_id = p_creator and brand_id = p_brand
          and id = p_campaign and title = title_value;
      if not found then
        raise exception 'STALE_CAMPAIGN_CONTEXT';
      end if;
    end if;
    update public.studio_campaign_plans
      set campaign_id = p_campaign, campaign_version = version_value, campaign_title = title_value,
          steps = steps_value, revision = revision + 1, updated_at = now()
      where workspace_id = p_workspace and creator_id = p_creator and thread_id = p_thread
        and brand_id = p_brand and id = p_plan and revision = p_revision
      returning * into saved_row;
  end if;
  if saved_row.id is null then
    raise exception 'STALE_CAMPAIGN_PLAN';
  end if;

  -- A link and an offer dismissal belong to the plan revision/campaign version just confirmed.
  delete from public.studio_campaign_plan_links
    where workspace_id = p_workspace and creator_id = p_creator and thread_id = p_thread;
  delete from public.studio_campaign_plan_dismissals
    where workspace_id = p_workspace and creator_id = p_creator and thread_id = p_thread
      and campaign_version = version_value;

  insert into public.studio_campaign_plan_requests(
    workspace_id, creator_id, brand_id, thread_id, request_id, action, plan_id, plan_revision, payload_hash
  ) values (
    p_workspace, p_creator, p_brand, p_thread, p_request, 'save', saved_row.id, saved_row.revision, request_hash
  );

  result := jsonb_build_object(
    'id', saved_row.id,
    'threadId', saved_row.thread_id,
    'brandId', saved_row.brand_id,
    'campaignId', saved_row.campaign_id,
    'campaignVersion', saved_row.campaign_version,
    'campaignTitle', saved_row.campaign_title,
    'revision', saved_row.revision,
    'steps', saved_row.steps,
    'updatedAt', to_jsonb(saved_row.updated_at)
  );
  return result;
end $$;

create function public.set_studio_campaign_plan_step(
  p_workspace uuid,
  p_creator uuid,
  p_brand uuid,
  p_thread uuid,
  p_plan uuid,
  p_revision integer,
  p_step text,
  p_done boolean,
  p_request uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  step_value text;
  request_hash bytea;
  existing_request public.studio_campaign_plan_requests;
  plan_row public.studio_campaign_plans;
  saved_row public.studio_campaign_plans;
  step_item jsonb;
  new_steps jsonb := '[]'::jsonb;
  matched boolean := false;
begin
  if p_workspace is null or p_creator is null or p_brand is null or p_thread is null or p_plan is null
    or p_request is null or p_step is null or p_done is null
    or p_revision is null or p_revision < 1 then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  step_value := btrim(p_step);
  if char_length(step_value) not between 1 and 80 then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  request_hash := pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_object(
    'brandId', p_brand,
    'threadId', p_thread,
    'planId', p_plan,
    'revision', p_revision,
    'stepId', step_value,
    'done', p_done
  )::text, 'UTF8'));

  perform 1 from public.creators
    where id = p_creator and workspace_id = p_workspace and status in ('active', 'pending_review')
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;

  select * into existing_request from public.studio_campaign_plan_requests
    where workspace_id = p_workspace and creator_id = p_creator and request_id = p_request
    for update;
  if existing_request.request_id is not null then
    if existing_request.action <> 'step' or existing_request.payload_hash <> request_hash then
      raise exception 'CAMPAIGN_REQUEST_MISMATCH';
    end if;
    select * into saved_row from public.studio_campaign_plans
      where workspace_id = p_workspace and creator_id = p_creator and id = existing_request.plan_id
        and revision = existing_request.plan_revision and thread_id = p_thread and brand_id = p_brand;
    if not found then
      raise exception 'STALE_CAMPAIGN_PLAN';
    end if;
    return jsonb_build_object(
      'id', saved_row.id,
      'threadId', saved_row.thread_id,
      'brandId', saved_row.brand_id,
      'campaignId', saved_row.campaign_id,
      'campaignVersion', saved_row.campaign_version,
      'campaignTitle', saved_row.campaign_title,
      'revision', saved_row.revision,
      'steps', saved_row.steps,
      'updatedAt', to_jsonb(saved_row.updated_at)
    );
  end if;

  perform 1 from public.studio_brand_profiles
    where id = p_brand and workspace_id = p_workspace and creator_id = p_creator
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  perform 1 from public.studio_threads
    where id = p_thread and workspace_id = p_workspace and creator_id = p_creator
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;

  select * into plan_row from public.studio_campaign_plans
    where workspace_id = p_workspace and creator_id = p_creator and id = p_plan
      and thread_id = p_thread and brand_id = p_brand and revision = p_revision
    for update;
  if not found then
    raise exception 'STALE_CAMPAIGN_PLAN';
  end if;

  for step_item in select value from pg_catalog.jsonb_array_elements(plan_row.steps) loop
    if step_item->>'id' = step_value then
      matched := true;
      new_steps := new_steps || jsonb_build_array(jsonb_set(step_item, '{done}', to_jsonb(p_done), false));
    else
      new_steps := new_steps || jsonb_build_array(step_item);
    end if;
  end loop;
  if not matched then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;

  update public.studio_campaign_plans
    set steps = new_steps, revision = revision + 1, updated_at = now()
    where workspace_id = p_workspace and creator_id = p_creator and id = plan_row.id and revision = p_revision
    returning * into saved_row;
  if saved_row.id is null then
    raise exception 'STALE_CAMPAIGN_PLAN';
  end if;

  delete from public.studio_campaign_plan_links
    where workspace_id = p_workspace and creator_id = p_creator and thread_id = p_thread;

  insert into public.studio_campaign_plan_requests(
    workspace_id, creator_id, brand_id, thread_id, request_id, action, plan_id, plan_revision, payload_hash
  ) values (
    p_workspace, p_creator, p_brand, p_thread, p_request, 'step', saved_row.id, saved_row.revision, request_hash
  );

  return jsonb_build_object(
    'id', saved_row.id,
    'threadId', saved_row.thread_id,
    'brandId', saved_row.brand_id,
    'campaignId', saved_row.campaign_id,
    'campaignVersion', saved_row.campaign_version,
    'campaignTitle', saved_row.campaign_title,
    'revision', saved_row.revision,
    'steps', saved_row.steps,
    'updatedAt', to_jsonb(saved_row.updated_at)
  );
end $$;

create function public.remove_studio_campaign_plan(
  p_workspace uuid,
  p_creator uuid,
  p_brand uuid,
  p_thread uuid,
  p_plan uuid,
  p_revision integer,
  p_request uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  request_hash bytea;
  existing_request public.studio_campaign_plan_requests;
  removed_id uuid;
begin
  if p_workspace is null or p_creator is null or p_brand is null or p_thread is null or p_plan is null
    or p_request is null or p_revision is null or p_revision < 1 then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  request_hash := pg_catalog.sha256(pg_catalog.convert_to(
    jsonb_build_array(p_brand, p_thread, p_plan, p_revision)::text, 'UTF8'));

  perform 1 from public.creators
    where id = p_creator and workspace_id = p_workspace and status in ('active', 'pending_review')
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;

  select * into existing_request from public.studio_campaign_plan_requests
    where workspace_id = p_workspace and creator_id = p_creator and request_id = p_request
    for update;
  if existing_request.request_id is not null then
    if existing_request.action <> 'remove' or existing_request.payload_hash <> request_hash then
      raise exception 'CAMPAIGN_REQUEST_MISMATCH';
    end if;
    if exists (select 1 from public.studio_campaign_plans
      where workspace_id = p_workspace and creator_id = p_creator and thread_id = p_thread) then
      raise exception 'STALE_CAMPAIGN_PLAN';
    end if;
    return jsonb_build_object('removed', true);
  end if;

  perform 1 from public.studio_brand_profiles
    where id = p_brand and workspace_id = p_workspace and creator_id = p_creator
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  perform 1 from public.studio_threads
    where id = p_thread and workspace_id = p_workspace and creator_id = p_creator
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;

  delete from public.studio_campaign_plans
    where workspace_id = p_workspace and creator_id = p_creator and thread_id = p_thread
      and brand_id = p_brand and id = p_plan and revision = p_revision
    returning id into removed_id;
  if removed_id is null then
    raise exception 'STALE_CAMPAIGN_PLAN';
  end if;

  insert into public.studio_campaign_plan_requests(
    workspace_id, creator_id, brand_id, thread_id, request_id, action, plan_id, plan_revision, payload_hash
  ) values (
    p_workspace, p_creator, p_brand, p_thread, p_request, 'remove', p_plan, p_revision, request_hash
  );
  return jsonb_build_object('removed', true);
end $$;

create function public.dismiss_studio_campaign_plan(
  p_workspace uuid,
  p_creator uuid,
  p_thread uuid,
  p_campaign_version text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  version_value text;
begin
  if p_workspace is null or p_creator is null or p_thread is null or p_campaign_version is null then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  version_value := btrim(p_campaign_version);
  if version_value !~ '^campaign:[a-z][a-z0-9-]{1,31}:[0-9a-f]{16}$' then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  perform 1 from public.creators
    where id = p_creator and workspace_id = p_workspace and status in ('active', 'pending_review')
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  perform 1 from public.studio_threads
    where id = p_thread and workspace_id = p_workspace and creator_id = p_creator
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  insert into public.studio_campaign_plan_dismissals(workspace_id, creator_id, thread_id, campaign_version)
    values (p_workspace, p_creator, p_thread, version_value)
    on conflict do nothing;
  return jsonb_build_object('dismissed', true, 'campaignVersion', version_value);
end $$;

create function public.restore_studio_campaign_plan_dismissal(
  p_workspace uuid,
  p_creator uuid,
  p_thread uuid,
  p_campaign_version text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  version_value text;
begin
  if p_workspace is null or p_creator is null or p_thread is null or p_campaign_version is null then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  version_value := btrim(p_campaign_version);
  if version_value !~ '^campaign:[a-z][a-z0-9-]{1,31}:[0-9a-f]{16}$' then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  perform 1 from public.creators
    where id = p_creator and workspace_id = p_workspace and status in ('active', 'pending_review')
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  perform 1 from public.studio_threads
    where id = p_thread and workspace_id = p_workspace and creator_id = p_creator
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  delete from public.studio_campaign_plan_dismissals
    where workspace_id = p_workspace and creator_id = p_creator and thread_id = p_thread
      and campaign_version = version_value;
  return jsonb_build_object('dismissed', false, 'campaignVersion', version_value);
end $$;

create function public.link_studio_campaign_plan_step(
  p_workspace uuid,
  p_creator uuid,
  p_thread uuid,
  p_plan uuid,
  p_revision integer,
  p_step text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  step_value text;
  plan_row public.studio_campaign_plans;
  step_item jsonb;
  step_found boolean := false;
  step_done boolean := false;
begin
  if p_workspace is null or p_creator is null or p_thread is null or p_plan is null
    or p_revision is null or p_revision < 1 or p_step is null then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  step_value := btrim(p_step);
  if char_length(step_value) not between 1 and 80 then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  perform 1 from public.creators
    where id = p_creator and workspace_id = p_workspace and status in ('active', 'pending_review')
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  perform 1 from public.studio_threads
    where id = p_thread and workspace_id = p_workspace and creator_id = p_creator
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  select * into plan_row from public.studio_campaign_plans
    where workspace_id = p_workspace and creator_id = p_creator and id = p_plan and thread_id = p_thread
    for update;
  if not found or plan_row.revision <> p_revision then
    raise exception 'STALE_CAMPAIGN_PLAN';
  end if;
  for step_item in select value from pg_catalog.jsonb_array_elements(plan_row.steps) loop
    if step_item->>'id' = step_value then
      step_found := true;
      step_done := (step_item->>'done')::boolean;
    end if;
  end loop;
  if not step_found or step_done then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  insert into public.studio_campaign_plan_links(
    workspace_id, creator_id, thread_id, plan_id, plan_revision, step_id, updated_at
  ) values (
    p_workspace, p_creator, p_thread, plan_row.id, plan_row.revision, step_value, now()
  )
  on conflict (workspace_id, creator_id, thread_id) do update
    set plan_id = excluded.plan_id, plan_revision = excluded.plan_revision,
        step_id = excluded.step_id, updated_at = now();
  return jsonb_build_object('planId', plan_row.id, 'planRevision', plan_row.revision, 'stepId', step_value);
end $$;

create function public.clear_studio_campaign_plan_step_link(
  p_workspace uuid,
  p_creator uuid,
  p_thread uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_workspace is null or p_creator is null or p_thread is null then
    raise exception 'INVALID_CAMPAIGN_PLAN';
  end if;
  perform 1 from public.creators
    where id = p_creator and workspace_id = p_workspace and status in ('active', 'pending_review')
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  perform 1 from public.studio_threads
    where id = p_thread and workspace_id = p_workspace and creator_id = p_creator
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  delete from public.studio_campaign_plan_links
    where workspace_id = p_workspace and creator_id = p_creator and thread_id = p_thread;
  return jsonb_build_object('cleared', true);
end $$;

revoke all on function private.studio_campaign_plan_steps(jsonb) from public, anon, authenticated, service_role;
revoke all on function public.save_studio_campaign_plan(uuid, uuid, uuid, uuid, uuid, integer, uuid, uuid, text, text, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.set_studio_campaign_plan_step(uuid, uuid, uuid, uuid, uuid, integer, text, boolean, uuid) from public, anon, authenticated, service_role;
revoke all on function public.remove_studio_campaign_plan(uuid, uuid, uuid, uuid, uuid, integer, uuid) from public, anon, authenticated, service_role;
revoke all on function public.dismiss_studio_campaign_plan(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.restore_studio_campaign_plan_dismissal(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.link_studio_campaign_plan_step(uuid, uuid, uuid, uuid, integer, text) from public, anon, authenticated, service_role;
revoke all on function public.clear_studio_campaign_plan_step_link(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.save_studio_campaign_plan(uuid, uuid, uuid, uuid, uuid, integer, uuid, uuid, text, text, jsonb) to service_role;
grant execute on function public.set_studio_campaign_plan_step(uuid, uuid, uuid, uuid, uuid, integer, text, boolean, uuid) to service_role;
grant execute on function public.remove_studio_campaign_plan(uuid, uuid, uuid, uuid, uuid, integer, uuid) to service_role;
grant execute on function public.dismiss_studio_campaign_plan(uuid, uuid, uuid, text) to service_role;
grant execute on function public.restore_studio_campaign_plan_dismissal(uuid, uuid, uuid, text) to service_role;
grant execute on function public.link_studio_campaign_plan_step(uuid, uuid, uuid, uuid, integer, text) to service_role;
grant execute on function public.clear_studio_campaign_plan_step_link(uuid, uuid, uuid) to service_role;

commit;
