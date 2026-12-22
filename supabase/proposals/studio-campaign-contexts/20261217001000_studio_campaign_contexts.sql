begin;

create table public.studio_campaign_contexts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  creator_id uuid not null references public.creators(id) on delete cascade,
  brand_id uuid not null,
  title text not null,
  objective text not null,
  audience text not null,
  channels text[] not null default '{}',
  deliverables text[] not null default '{}',
  key_facts text[] not null default '{}',
  deadline date,
  revision integer not null default 1 check (revision > 0 and revision <= 1000000),
  updated_at timestamptz not null default now(),
  constraint studio_campaign_brand foreign key (brand_id, workspace_id, creator_id)
    references public.studio_brand_profiles(id, workspace_id, creator_id) on delete cascade,
  constraint studio_campaign_owner unique (workspace_id, creator_id, brand_id),
  constraint studio_campaign_title check (char_length(title) between 1 and 80 and title = btrim(title)),
  constraint studio_campaign_objective check (char_length(objective) between 1 and 240 and objective = btrim(objective)),
  constraint studio_campaign_audience check (char_length(audience) between 1 and 160 and audience = btrim(audience)),
  constraint studio_campaign_channels check (cardinality(channels) <= 4 and array_position(channels, null) is null),
  constraint studio_campaign_deliverables check (cardinality(deliverables) <= 6 and array_position(deliverables, null) is null),
  constraint studio_campaign_key_facts check (cardinality(key_facts) <= 6 and array_position(key_facts, null) is null)
);

alter table public.studio_campaign_contexts enable row level security;
revoke all on public.studio_campaign_contexts from public, anon, authenticated, service_role;
grant select on public.studio_campaign_contexts to service_role;

-- Keep only request digests and row versions. A replay can read the current
-- result but cannot recover campaign text from an older or removed campaign.
create table public.studio_campaign_requests (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  creator_id uuid not null references public.creators(id) on delete cascade,
  brand_id uuid not null,
  request_id uuid not null,
  action text not null check (action in ('save', 'remove')),
  campaign_id uuid not null,
  campaign_revision integer not null check (campaign_revision > 0),
  payload_hash bytea not null check (octet_length(payload_hash) = 32),
  created_at timestamptz not null default now(),
  constraint studio_campaign_request_brand foreign key (brand_id, workspace_id, creator_id)
    references public.studio_brand_profiles(id, workspace_id, creator_id) on delete cascade,
  primary key (workspace_id, creator_id, request_id)
);

alter table public.studio_campaign_requests enable row level security;
revoke all on public.studio_campaign_requests from public, anon, authenticated, service_role;

create function private.studio_campaign_list(p_value jsonb, p_max integer, p_item_length integer)
returns text[] language plpgsql immutable set search_path = '' as $$
declare
  normalized text[] := '{}';
  entry jsonb;
  text_value text;
  entry_key text;
  seen text[] := '{}';
begin
  if p_value is null or jsonb_typeof(p_value) <> 'array' then
    raise exception 'INVALID_CAMPAIGN_CONTEXT';
  end if;
  for entry in select value from pg_catalog.jsonb_array_elements(p_value) loop
    if jsonb_typeof(entry) <> 'string' then
      raise exception 'INVALID_CAMPAIGN_CONTEXT';
    end if;
    text_value := btrim(regexp_replace(entry #>> '{}', '[[:cntrl:][:space:]]+', ' ', 'g'));
    if text_value = '' then
      continue;
    end if;
    if char_length(text_value) > p_item_length then
      raise exception 'INVALID_CAMPAIGN_CONTEXT';
    end if;
    entry_key := lower(text_value);
    if not entry_key = any(seen) then
      seen := array_append(seen, entry_key);
      normalized := array_append(normalized, text_value);
    end if;
    if cardinality(normalized) > p_max then
      raise exception 'INVALID_CAMPAIGN_CONTEXT';
    end if;
  end loop;
  return normalized;
end $$;

create function public.save_studio_campaign_context(
  p_workspace uuid,
  p_creator uuid,
  p_brand uuid,
  p_campaign uuid,
  p_revision integer,
  p_request uuid,
  p_payload jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  title_value text;
  objective_value text;
  audience_value text;
  channels_value text[];
  deliverables_value text[];
  key_facts_value text[];
  deadline_text text;
  deadline_value date;
  request_hash bytea;
  existing_request public.studio_campaign_requests;
  saved_row public.studio_campaign_contexts;
  result jsonb;
begin
  if p_workspace is null or p_creator is null or p_brand is null or p_request is null
    or p_revision is null or p_revision < 0 or p_revision >= 1000000
    or ((p_revision = 0) <> (p_campaign is null)) then
    raise exception 'INVALID_CAMPAIGN_CONTEXT';
  end if;
  perform 1 from public.creators
    where id = p_creator and workspace_id = p_workspace and status in ('active', 'pending_review')
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 12000
    or not (p_payload ?& array['title', 'objective', 'audience', 'channels', 'deliverables', 'keyFacts', 'deadline'])
    or (p_payload - array['title', 'objective', 'audience', 'channels', 'deliverables', 'keyFacts', 'deadline']) <> '{}'::jsonb
    or jsonb_typeof(p_payload->'title') <> 'string'
    or jsonb_typeof(p_payload->'objective') <> 'string'
    or jsonb_typeof(p_payload->'audience') <> 'string'
    or jsonb_typeof(p_payload->'channels') <> 'array'
    or jsonb_typeof(p_payload->'deliverables') <> 'array'
    or jsonb_typeof(p_payload->'keyFacts') <> 'array'
    or jsonb_typeof(p_payload->'deadline') not in ('string', 'null') then
    raise exception 'INVALID_CAMPAIGN_CONTEXT';
  end if;

  title_value := btrim(regexp_replace(p_payload->>'title', '[[:cntrl:][:space:]]+', ' ', 'g'));
  objective_value := btrim(regexp_replace(p_payload->>'objective', '[[:cntrl:][:space:]]+', ' ', 'g'));
  audience_value := btrim(regexp_replace(p_payload->>'audience', '[[:cntrl:][:space:]]+', ' ', 'g'));
  if char_length(title_value) not between 1 and 80
    or char_length(objective_value) not between 1 and 240
    or char_length(audience_value) not between 1 and 160 then
    raise exception 'INVALID_CAMPAIGN_CONTEXT';
  end if;
  channels_value := private.studio_campaign_list(p_payload->'channels', 4, 32);
  deliverables_value := private.studio_campaign_list(p_payload->'deliverables', 6, 60);
  key_facts_value := private.studio_campaign_list(p_payload->'keyFacts', 6, 180);

  if jsonb_typeof(p_payload->'deadline') = 'null' then
    deadline_text := null;
  else
    deadline_text := btrim(p_payload->>'deadline');
    if deadline_text = '' then
      deadline_text := null;
    elsif deadline_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'INVALID_CAMPAIGN_CONTEXT';
    else
      begin
        deadline_value := deadline_text::date;
      exception when others then
        raise exception 'INVALID_CAMPAIGN_CONTEXT';
      end;
      if to_char(deadline_value, 'YYYY-MM-DD') <> deadline_text then
        raise exception 'INVALID_CAMPAIGN_CONTEXT';
      end if;
    end if;
  end if;

  request_hash := pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_object(
    'brandId', p_brand,
    'campaignId', p_campaign,
    'revision', p_revision,
    'draft', jsonb_build_object(
      'title', title_value,
      'objective', objective_value,
      'audience', audience_value,
      'channels', to_jsonb(channels_value),
      'deliverables', to_jsonb(deliverables_value),
      'keyFacts', to_jsonb(key_facts_value),
      'deadline', coalesce(to_jsonb(deadline_text), 'null'::jsonb)
    )
  )::text, 'UTF8'));

  select * into existing_request from public.studio_campaign_requests
    where workspace_id = p_workspace and creator_id = p_creator and request_id = p_request
    for update;
  if existing_request.request_id is not null then
    if existing_request.action <> 'save' or existing_request.payload_hash <> request_hash then
      raise exception 'CAMPAIGN_REQUEST_MISMATCH';
    end if;
    select * into saved_row from public.studio_campaign_contexts
      where workspace_id = p_workspace and creator_id = p_creator and brand_id = p_brand
        and id = existing_request.campaign_id and revision = existing_request.campaign_revision
      for update;
    if not found then raise exception 'STALE_CAMPAIGN_CONTEXT'; end if;
  end if;

  perform 1 from public.studio_brand_profiles
    where id = p_brand and workspace_id = p_workspace and creator_id = p_creator
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;

  if existing_request.request_id is null and p_revision = 0 then
    insert into public.studio_campaign_contexts(
      id, workspace_id, creator_id, brand_id, title, objective, audience,
      channels, deliverables, key_facts, deadline
    ) values (
      pg_catalog.gen_random_uuid(), p_workspace, p_creator, p_brand, title_value, objective_value, audience_value,
      channels_value, deliverables_value, key_facts_value, deadline_value
    )
    on conflict (workspace_id, creator_id, brand_id) do nothing
    returning * into saved_row;
  elsif existing_request.request_id is null then
    update public.studio_campaign_contexts
      set title = title_value, objective = objective_value, audience = audience_value,
          channels = channels_value, deliverables = deliverables_value, key_facts = key_facts_value,
          deadline = deadline_value, revision = revision + 1, updated_at = now()
      where workspace_id = p_workspace and creator_id = p_creator and brand_id = p_brand
        and id = p_campaign and revision = p_revision
      returning * into saved_row;
  end if;
  if saved_row.id is null then
    raise exception 'STALE_CAMPAIGN_CONTEXT';
  end if;

  result := jsonb_build_object(
    'id', saved_row.id,
    'brandId', saved_row.brand_id,
    'revision', saved_row.revision,
    'title', saved_row.title,
    'objective', saved_row.objective,
    'audience', saved_row.audience,
    'channels', to_jsonb(saved_row.channels),
    'deliverables', to_jsonb(saved_row.deliverables),
    'keyFacts', to_jsonb(saved_row.key_facts),
    'deadline', coalesce(to_jsonb(to_char(saved_row.deadline, 'YYYY-MM-DD')), 'null'::jsonb),
    'updatedAt', to_jsonb(saved_row.updated_at)
  );
  if existing_request.request_id is null then
    insert into public.studio_campaign_requests(
      workspace_id, creator_id, brand_id, request_id, action, campaign_id, campaign_revision, payload_hash
    ) values (p_workspace, p_creator, p_brand, p_request, 'save', saved_row.id, saved_row.revision, request_hash);
  end if;
  return result;
end $$;

create function public.remove_studio_campaign_context(
  p_workspace uuid,
  p_creator uuid,
  p_brand uuid,
  p_campaign uuid,
  p_revision integer,
  p_request uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  request_hash bytea;
  existing_request public.studio_campaign_requests;
  removed_id uuid;
  result jsonb;
begin
  if p_workspace is null or p_creator is null or p_brand is null or p_request is null
    or p_campaign is null or p_revision is null or p_revision < 1 then
    raise exception 'INVALID_CAMPAIGN_CONTEXT';
  end if;
  perform 1 from public.creators
    where id = p_creator and workspace_id = p_workspace and status in ('active', 'pending_review')
    for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  request_hash := pg_catalog.sha256(pg_catalog.convert_to(
    jsonb_build_array(p_brand, p_campaign, p_revision)::text, 'UTF8'));
  select * into existing_request from public.studio_campaign_requests
    where workspace_id = p_workspace and creator_id = p_creator and request_id = p_request
    for update;
  if existing_request.request_id is not null then
    if existing_request.action <> 'remove' or existing_request.payload_hash <> request_hash then
      raise exception 'CAMPAIGN_REQUEST_MISMATCH';
    end if;
    if exists (select 1 from public.studio_campaign_contexts
      where workspace_id = p_workspace and creator_id = p_creator and brand_id = p_brand) then
      raise exception 'STALE_CAMPAIGN_CONTEXT';
    end if;
    return jsonb_build_object('removed', true);
  end if;
  delete from public.studio_campaign_contexts
    where workspace_id = p_workspace and creator_id = p_creator and brand_id = p_brand
      and id = p_campaign and revision = p_revision
    returning id into removed_id;
  if removed_id is null then
    raise exception 'STALE_CAMPAIGN_CONTEXT';
  end if;
  result := jsonb_build_object('removed', true);
  insert into public.studio_campaign_requests(
    workspace_id, creator_id, brand_id, request_id, action, campaign_id, campaign_revision, payload_hash
  ) values (p_workspace, p_creator, p_brand, p_request, 'remove', removed_id, p_revision, request_hash);
  return result;
end $$;

revoke all on function private.studio_campaign_list(jsonb, integer, integer) from public, anon, authenticated, service_role;
revoke all on function public.save_studio_campaign_context(uuid, uuid, uuid, uuid, integer, uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.remove_studio_campaign_context(uuid, uuid, uuid, uuid, integer, uuid) from public, anon, authenticated, service_role;
grant execute on function public.save_studio_campaign_context(uuid, uuid, uuid, uuid, integer, uuid, jsonb) to service_role;
grant execute on function public.remove_studio_campaign_context(uuid, uuid, uuid, uuid, integer, uuid) to service_role;

commit;
