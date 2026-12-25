begin;

create or replace function private.guard_finalized_mission_asset()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.upload_state = 'ready' and old.mission_draft_version_id is null
    and old.deleted_at is null and new.mission_draft_version_id is not null
    and (to_jsonb(new) - array['mission_draft_version_id', 'retained_at'])
      = (to_jsonb(old) - array['mission_draft_version_id', 'retained_at'])
    and exists (
      select 1 from public.mission_draft_versions v
      join public.mission_work_items i on i.id = v.mission_work_item_id and i.workspace_id = v.workspace_id
      join public.mission_workflows w on w.id = i.mission_workflow_id and w.workspace_id = i.workspace_id
      join public.mission_submissions s on s.id = w.mission_submission_id and s.workspace_id = w.workspace_id
      where v.id = new.mission_draft_version_id and v.workspace_id = old.workspace_id
        and v.mission_work_item_id = old.mission_work_item_id and v.submitted_by = old.creator_id
        and s.creator_id = old.creator_id and w.id = old.mission_workflow_id
        and i.state in ('drafting', 'revision_requested') and v.submission_idempotency_key is not null
    ) then
    return new;
  end if;

  if old.mission_draft_version_id is not null or old.upload_state = 'ready' then
    if tg_op = 'DELETE' then raise exception 'immutable_record'; end if;
    if (to_jsonb(new) - array['retained_at', 'deleted_at']) is distinct from
       (to_jsonb(old) - array['retained_at', 'deleted_at']) then
      raise exception 'immutable_record';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function private.expire_active_mission_asset_grants(
  p_submission uuid, p_creator uuid, p_workspace uuid, p_work_item uuid
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_workflow uuid;
begin
  select w.id into v_workflow from public.mission_workflows w
    join public.mission_submissions s on s.id = w.mission_submission_id and s.workspace_id = w.workspace_id
    where s.id = p_submission and s.creator_id = p_creator and s.workspace_id = p_workspace
    for update of w;
  if not found then return; end if;

  perform 1 from public.mission_work_items i
    where i.id = p_work_item and i.mission_workflow_id = v_workflow and i.workspace_id = p_workspace
    for update;
  if not found then return; end if;

  update public.mission_draft_assets
    set upload_state = 'deleted', deleted_at = clock_timestamp()
    where mission_work_item_id = p_work_item and mission_workflow_id = v_workflow
      and workspace_id = p_workspace and creator_id = p_creator
      and mission_draft_version_id is null and deleted_at is null and upload_state = 'pending'
      and (upload_grant_expires_at is null or upload_grant_expires_at <= clock_timestamp());
end;
$$;

create or replace function public.create_active_mission_asset(
  p_submission uuid, p_creator uuid, p_workspace uuid, p_work_item uuid,
  p_filename text, p_mime_type text, p_byte_size bigint, p_extension text, p_grant_seconds integer
)
returns public.mission_draft_assets
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.expire_active_mission_asset_grants(p_submission, p_creator, p_workspace, p_work_item);
  return private.create_active_mission_asset(
    p_submission, p_creator, p_workspace, p_work_item, p_filename, p_mime_type,
    p_byte_size, p_extension, p_grant_seconds
  );
end;
$$;

create or replace function private.finalize_active_mission_asset(
  p_submission uuid, p_creator uuid, p_workspace uuid, p_work_item uuid,
  p_asset uuid, p_checksum text
)
returns public.mission_draft_assets
language plpgsql security definer set search_path = ''
as $$
declare
  v_asset public.mission_draft_assets;
begin
  select a.* into v_asset from public.mission_draft_assets a
    join public.mission_work_items i on i.id = a.mission_work_item_id
      and i.mission_workflow_id = a.mission_workflow_id and i.workspace_id = a.workspace_id
    join public.mission_workflows w on w.id = i.mission_workflow_id and w.workspace_id = i.workspace_id
    join public.mission_submissions s on s.id = w.mission_submission_id and s.workspace_id = w.workspace_id
    where a.id = p_asset and a.mission_work_item_id = p_work_item
      and a.creator_id = p_creator and a.workspace_id = p_workspace
      and s.id = p_submission and s.creator_id = p_creator
      and a.storage_object_path = p_creator::text || '/' || a.mission_workflow_id::text
        || '/' || p_work_item::text || '/' || a.id::text || '.' || a.file_extension
    for update of a;
  if v_asset.id is null then raise exception 'not_found'; end if;
  if v_asset.deleted_at is not null then raise exception 'wrong_state'; end if;
  if v_asset.upload_state = 'ready' and v_asset.checksum = btrim(p_checksum) then return v_asset; end if;
  if v_asset.upload_state <> 'pending' then raise exception 'wrong_state'; end if;
  if v_asset.upload_grant_expires_at is null or v_asset.upload_grant_expires_at <= clock_timestamp() then
    raise exception 'upload_grant_expired';
  end if;
  if not exists (
    select 1 from storage.objects o where o.bucket_id = 'mission-draft-assets'
      and o.name = v_asset.storage_object_path and o.metadata ->> 'mimetype' = v_asset.mime_type
      and (o.metadata ->> 'size')::bigint = v_asset.byte_size
  ) then raise exception 'upload_metadata_mismatch'; end if;

  update public.mission_draft_assets set upload_state = 'ready', checksum = btrim(p_checksum)
    where id = v_asset.id and workspace_id = v_asset.workspace_id returning * into v_asset;
  return v_asset;
end;
$$;

create or replace function public.submit_active_mission_draft(
  p_submission uuid, p_creator uuid, p_workspace uuid, p_work_item uuid,
  p_expected_revision integer, p_idempotency_key text
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce((select auth.jwt() ->> 'role') = 'service_role', false) is not true then
    raise exception 'not_authorized';
  end if;
  perform private.expire_active_mission_asset_grants(p_submission, p_creator, p_workspace, p_work_item);
  return private.submit_active_mission_draft(
    p_submission, p_creator, p_workspace, p_work_item, p_expected_revision, p_idempotency_key
  );
end;
$$;

revoke all on function private.expire_active_mission_asset_grants(uuid, uuid, uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function private.guard_finalized_mission_asset() from public, anon, authenticated, service_role;
revoke all on function private.finalize_active_mission_asset(uuid, uuid, uuid, uuid, uuid, text)
  from public, anon, authenticated, service_role;
revoke all on function public.create_active_mission_asset(uuid, uuid, uuid, uuid, text, text, bigint, text, integer),
  public.submit_active_mission_draft(uuid, uuid, uuid, uuid, integer, text) from public, anon, authenticated;
grant execute on function public.create_active_mission_asset(uuid, uuid, uuid, uuid, text, text, bigint, text, integer),
  public.submit_active_mission_draft(uuid, uuid, uuid, uuid, integer, text) to service_role;

commit;
