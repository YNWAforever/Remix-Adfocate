// Print a metadata-only inspection. Missing objects or any SQL error require review.
import { beginReview, historyHash, reviewedProposal, version } from "./reviewed-proposal.mjs";

if (process.argv.length !== 2) throw new Error("The Studio postflight accepts no arguments");
const { hash, prerequisites, catalog, capabilities } = await reviewedProposal();
if (capabilities.length !== 30 || !capabilities.every((c) => /^[a-z0-9_:(),.-]+$/.test(c))) {
  throw new Error("Unexpected Studio catalog contract");
}
const expected = capabilities.map((c) => "('" + c + "')").join(",\n  ");

process.stdout.write(`${beginReview}
with schema_review as (
${prerequisites}
), ledger as (
  select version, name, cardinality(statements) as statement_count,
    encode(sha256(convert_to(array_to_string(statements, E'\\n'), 'UTF8')), 'hex') as statement_hash,
    encode(sha256(convert_to(replace(array_to_string(statements, E'\\n'), E'\\r\\n', E'\\n'), 'UTF8')), 'hex') as normalized_hash
  from supabase_migrations.schema_migrations
), previous as (
  select count(*) as entries,
    encode(sha256(convert_to(jsonb_agg(jsonb_build_array(version, name, statement_count, statement_hash)
      order by version)::text, 'UTF8')), 'hex') as digest
  from ledger where version < '${version}'
), expected(capability) as (
  values
  ${expected}
), observed as (
${catalog}
), differences as (
  (select capability from expected except all select capability from observed)
  union all
  (select capability from observed except all select capability from expected)
), routines(signature, expected_hash) as (
  values
  ('public.save_studio_brand(uuid,uuid,uuid,integer,jsonb)','02a6640a5ec2aee1331fa5e0198d1e1ffd3e0231f5a0feb8e9172d5cc486687b'),
  ('public.create_studio_brand_thread(uuid,uuid,uuid,jsonb)','9273c3fc601439d8f7d98a831cf5c88629307f99038e5a17a4ca84a58d7c318d'),
  ('private.studio_brand_cleanup()','3bb2b9c8a51e6c48648c6b2ae5e3fbfc2b1e965e8baea8b19ef6ec8a83640804')
), checks(label, ok) as (
  values
    ('history-changed', (select entries=21 and digest='${historyHash}' from previous)),
    ('migration-entry', (select count(*)=22 and count(*) filter (
      where version='${version}' and name='studio_brand_profiles')=1 from ledger)),
    ('migration-sql', exists (select 1 from ledger where version='${version}' and normalized_hash='${hash}')),
    ('catalog-mismatch', not exists (select 1 from differences)),
    ('profile-columns', (
      select count(*)=5 from pg_attribute a
      where a.attrelid='public.studio_brand_profiles'::regclass and a.attnum>0
        and not a.attisdropped and a.attnotnull and (a.attname,a.atttypid) in (
          ('id','uuid'::regtype),('creator_id','uuid'::regtype),('workspace_id','uuid'::regtype),
          ('profile','jsonb'::regtype),('revision','integer'::regtype))
    )),
    ('personal-default', exists (
      select 1 from pg_attribute where attrelid='public.studio_threads'::regclass
        and attname='brand_id' and not attisdropped and not atthasdef and attgenerated=''
    )),
    ('cleanup-condition', exists (
      select 1 from pg_trigger where tgrelid='public.creators'::regclass and tgname='studio_z_brand_cleanup'
        and pg_get_triggerdef(oid) = 'CREATE TRIGGER studio_z_brand_cleanup AFTER UPDATE OF status ON public.creators FOR EACH ROW WHEN ((new.status = ''deleted''::text)) EXECUTE FUNCTION private.studio_brand_cleanup()'
    )),
    -- Table-level permissions alone cannot rule out separate grants on profile columns.
    ('profile-access', not exists (
      select 1 from (values ('anon'), ('authenticated')) r(principal)
      where has_any_column_privilege(principal,'public.studio_brand_profiles','SELECT,INSERT,UPDATE,REFERENCES')
         or has_table_privilege(principal,'public.studio_brand_profiles','DELETE,TRUNCATE,TRIGGER')
    )),
    ('brand-routines', (
      select count(*)=3 from routines r join pg_proc p on p.oid=to_regprocedure(r.signature)
      where p.prokind='f' and p.prosecdef and p.proconfig=array['search_path=""']
        and p.prolang=(select oid from pg_language where lanname='plpgsql')
        and encode(sha256(convert_to(replace(p.prosrc, E'\\r\\n', E'\\n'), 'UTF8')), 'hex')=r.expected_hash
    ) and (
      select count(*)=3 from pg_proc p join pg_namespace n on p.pronamespace=n.oid
      where (n.nspname='public' and p.proname in ('save_studio_brand','create_studio_brand_thread'))
         or (n.nspname='private' and p.proname='studio_brand_cleanup')
    ))
), blockers as (
  -- These five names are only collisions before installation. The catalog above
  -- checks their installed forms. All predecessor checks remain in force.
  select label from schema_review s cross join lateral jsonb_array_elements_text(s.blockers) b(label)
  where label not in ('brand-relations-present','brand-column-present','brand-constraint-present',
                      'brand-trigger-present','brand-routines-present')
  union all select label from checks where ok is not true
)
select jsonb_build_object(
  'decision', 'HOLD',
  'observedAt', transaction_timestamp(),
  'readOnly', current_setting('transaction_read_only')='on',
  'proposalSha256', '${hash}',
  'historyRows', (select count(*) from ledger),
  'capabilities', (select count(*) from observed),
  'blockers', coalesce((select jsonb_agg(label order by label) from blockers), '[]'::jsonb)
) as report;
rollback;
`);
