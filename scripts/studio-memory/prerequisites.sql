-- Structural checks shared by the read-only target inspection and the offline rehearsal.
-- Return only failed check names. An error resolving a dependency also blocks the plan.
with expected_columns(relation, column_name, column_type) as (
  values ('workspaces', 'id', 'uuid'),
    ('creators', 'id', 'uuid'), ('creators', 'workspace_id', 'uuid'), ('creators', 'status', 'text'),
    ('studio_threads', 'id', 'uuid'), ('studio_threads', 'workspace_id', 'uuid'),
    ('studio_threads', 'creator_id', 'uuid'), ('studio_threads', 'created_at', 'timestamp with time zone'),
    ('studio_commands', 'workspace_id', 'uuid'), ('studio_commands', 'creator_id', 'uuid'),
    ('studio_commands', 'request_id', 'uuid'), ('studio_commands', 'result', 'jsonb')
), expected_keys(relation, definition) as (
  values ('workspaces', 'PRIMARY KEY (id)'), ('creators', 'PRIMARY KEY (id)'),
    ('studio_threads', 'UNIQUE (id, workspace_id, creator_id)'),
    ('studio_commands', 'PRIMARY KEY (workspace_id, creator_id, request_id)')
), expected_routines(signature, result_type, service_access, body_hash) as (
  values
    ('public.studio_command(uuid,uuid,uuid,text,jsonb)', 'jsonb', true,
      '63deba8bcfe6c32a9aac34b8e912908d3e6b064be85b8ebb16e20bf4869b51d6'),
    ('private.studio_command_stage3(uuid,uuid,uuid,text,jsonb)', 'jsonb', false,
      '963c5c5187b3001dcbea2618b687776cab7fbf429070f7a54d12f5dd3e98ad23'),
    ('private.studio_account_cleanup()', 'trigger', false,
      '3f356121597e8835dbe32fe26c54352aa6a477c13fca05cbe983cea798d996ec')
), checks(label, ok) as (
  values
    ('read-only', current_setting('transaction_read_only') = 'on'),
    ('postgres-major', current_setting('server_version_num')::integer / 10000 = 17),
    ('columns', not exists (
      select 1 from expected_columns e where not exists (
        select 1 from pg_attribute a where a.attrelid = to_regclass('public.' || e.relation)
          and a.attname = e.column_name and a.attnum > 0 and not a.attisdropped
          and format_type(a.atttypid, a.atttypmod) = e.column_type
      )
    )),
    ('keys', not exists (
      select 1 from expected_keys e where not exists (
        select 1 from pg_constraint c join pg_index i on i.indexrelid = c.conindid
        where c.conrelid = to_regclass('public.' || e.relation) and c.convalidated and not c.condeferrable
          and i.indisvalid and i.indisready and pg_get_constraintdef(c.oid) = e.definition
      )
    )),
    ('role-boundaries', (select count(*)=3 from pg_roles where
      (rolname in ('anon', 'authenticated') and not rolbypassrls and not rolsuper)
      or (rolname='service_role' and rolbypassrls))),
    ('studio-access', (
      select count(*) = 3 from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relrowsecurity
        and c.relname in ('studio_threads', 'studio_commands', 'studio_briefs')
        and has_table_privilege('service_role', c.oid, 'SELECT')
    ) and has_schema_privilege('service_role', 'public', 'USAGE')
      and not has_schema_privilege('authenticated', 'private', 'USAGE')
      and not has_schema_privilege('anon', 'private', 'USAGE')),
    ('studio-routines', not exists (
      select 1 from expected_routines e where not exists (
        select 1 from pg_proc p where p.oid = to_regprocedure(e.signature)
          and p.prokind = 'f' and p.prosecdef and p.prorettype = to_regtype(e.result_type)
          and p.proconfig = array['search_path=""']
          and encode(sha256(convert_to(replace(p.prosrc, chr(13), ''), 'UTF8')), 'hex') = e.body_hash
          and not has_function_privilege('anon', p.oid, 'EXECUTE')
          and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
          and has_function_privilege('service_role', p.oid, 'EXECUTE') = e.service_access
      )
    )),
    ('account-cleanup', exists (
      select 1 from pg_trigger t join pg_attribute a on a.attrelid=t.tgrelid and a.attname='status'
      where t.tgrelid='public.creators'::regclass and t.tgname='studio_account_cleanup'
        and t.tgfoid=to_regprocedure('private.studio_account_cleanup()') and t.tgenabled in ('O','A')
        and t.tgtype=17 and t.tgattr::text=a.attnum::text and t.tgqual is null
    )),
    ('brand-relations-present', not exists (
      select 1 from pg_class where relnamespace='public'::regnamespace
        and relname in ('studio_brand_profiles','studio_brand_profiles_pkey','studio_brand_owner','studio_brand_threads')
    ) and to_regtype('public.studio_brand_profiles') is null),
    ('brand-column-present', not exists (
      select 1 from pg_attribute where attrelid='public.studio_threads'::regclass
        and attname='brand_id' and not attisdropped
    )),
    ('brand-constraint-present', not exists (
      select 1 from pg_constraint where conrelid='public.studio_threads'::regclass and conname='studio_thread_brand'
    )),
    ('brand-trigger-present', not exists (
      select 1 from pg_trigger where tgrelid='public.creators'::regclass and tgname='studio_z_brand_cleanup'
    )),
    ('brand-routines-present', not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where (n.nspname='public' and p.proname in ('save_studio_brand','create_studio_brand_thread'))
        or (n.nspname='private' and p.proname='studio_brand_cleanup')
    ))
)
select coalesce(jsonb_agg(label order by label) filter (where ok is not true), '[]'::jsonb) as blockers
from checks
