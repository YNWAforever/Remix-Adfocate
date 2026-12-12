begin;

-- The implicit personal brand uses the creator's id. Existing threads keep a
-- null brand_id and remain in that personal space without a backfill.
create table public.studio_brand_profiles (
  id uuid not null,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  creator_id uuid not null references public.creators(id) on delete cascade,
  profile jsonb not null check (jsonb_typeof(profile) = 'object' and octet_length(profile::text) <= 48000),
  revision integer not null default 1 check (revision > 0),
  primary key (id, workspace_id, creator_id)
);
create index studio_brand_owner on public.studio_brand_profiles(creator_id, workspace_id);
alter table public.studio_brand_profiles enable row level security;
revoke all on public.studio_brand_profiles from public, anon, authenticated;
grant all on public.studio_brand_profiles to service_role;
alter table public.studio_threads add column brand_id uuid,
  add constraint studio_thread_brand foreign key (brand_id, workspace_id, creator_id)
    references public.studio_brand_profiles(id, workspace_id, creator_id) on delete cascade;
create index studio_brand_threads on public.studio_threads(creator_id, workspace_id, brand_id, created_at desc);

create function public.save_studio_brand(p_workspace uuid, p_creator uuid, p_brand uuid, p_revision integer, p_profile jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved public.studio_brand_profiles;
begin
  perform 1 from public.creators where id=p_creator and workspace_id=p_workspace and status in ('active','pending_review') for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if p_revision=0 then
    if p_brand<>p_creator and (select count(*) from public.studio_brand_profiles where workspace_id=p_workspace and creator_id=p_creator and id<>p_creator)>=20 then
      raise exception 'BRAND_LIMIT';
    end if;
    insert into public.studio_brand_profiles(id, workspace_id, creator_id, profile)
      values(p_brand, p_workspace, p_creator, p_profile)
      on conflict do nothing returning * into saved;
  else
    update public.studio_brand_profiles set profile=p_profile, revision=revision+1
      where id=p_brand and creator_id=p_creator and workspace_id=p_workspace and revision=p_revision
      returning * into saved;
  end if;
  if saved.id is null then raise exception 'STALE_BRAND'; end if;
  return jsonb_build_object('id',nullif(saved.id,p_creator),'revision',saved.revision,'profile',saved.profile);
end $$;

-- Bind the thread and its idempotency receipt in the same transaction.
create function public.create_studio_brand_thread(p_workspace uuid,p_creator uuid,p_request uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  brand uuid := (p_payload->>'brandId')::uuid;
  thread_result jsonb;
begin
  if brand=p_creator or not exists(select 1 from public.studio_brand_profiles where id=brand and creator_id=p_creator and workspace_id=p_workspace)
    then raise exception 'NOT_FOUND'; end if;
  thread_result := public.studio_command(p_workspace,p_creator,p_request,'create_thread',p_payload);
  if thread_result->>'brand_id' is null then
    update public.studio_threads set brand_id=brand where id=(thread_result->>'id')::uuid and workspace_id=p_workspace and creator_id=p_creator and brand_id is null;
    if not found then raise exception 'NOT_FOUND'; end if;
    thread_result := jsonb_set(thread_result,'{brand_id}',to_jsonb(brand));
    update public.studio_commands set result=thread_result where workspace_id=p_workspace and creator_id=p_creator and request_id=p_request;
  end if;
  return thread_result;
end $$;

revoke all on function public.save_studio_brand(uuid,uuid,uuid,integer,jsonb), public.create_studio_brand_thread(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.save_studio_brand(uuid,uuid,uuid,integer,jsonb), public.create_studio_brand_thread(uuid,uuid,uuid,jsonb) to service_role;

create function private.studio_brand_cleanup() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.studio_brand_profiles where creator_id=new.id;
  return new;
end $$;
create trigger studio_z_brand_cleanup after update of status on public.creators
  for each row when (new.status='deleted') execute function private.studio_brand_cleanup();

commit;
