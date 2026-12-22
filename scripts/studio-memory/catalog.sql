-- Return only observed proposal capabilities. The runner compares the complete
-- set with manifest.json and rejects omissions or unexpected permissions.
with
  profiles as (
    select * from pg_class where oid='public.studio_brand_profiles'::regclass
  ),
  functions(signature) as (
    values ('public.save_studio_brand(uuid,uuid,uuid,integer,jsonb)'),
           ('public.create_studio_brand_thread(uuid,uuid,uuid,jsonb)')
  ),
  roles(principal) as (values ('anon'),('authenticated'),('service_role')),
  privileges(verb) as (values ('select'),('insert'),('update'),('delete'))
select 'table:public.studio_brand_profiles' as capability from profiles where relkind='r'
union all
select 'rls:public.studio_brand_profiles' from profiles where relrowsecurity
union all
select 'index:public.' || t.relname || '.' || i.relname
from pg_index x join pg_class i on i.oid=x.indexrelid join pg_class t on t.oid=x.indrelid
where x.indisready and x.indisvalid and x.indrelid in
  ('public.studio_threads'::regclass, 'public.studio_brand_profiles'::regclass)
  and x.indexrelid in ('public.studio_brand_owner'::regclass, 'public.studio_brand_threads'::regclass)
union all
select 'column:public.studio_threads.brand_id' from pg_attribute
where attrelid='public.studio_threads'::regclass and attname='brand_id' and atttypid='uuid'::regtype
  and not attnotnull and not attisdropped
union all
select 'constraint:public.studio_threads.studio_thread_brand' from pg_constraint
where conrelid='public.studio_threads'::regclass and conname='studio_thread_brand' and convalidated
  and confrelid='public.studio_brand_profiles'::regclass and confdeltype='c'
  and conkey=(select array_agg(attnum order by pos) from pg_attribute
    join unnest(array['brand_id','workspace_id','creator_id']) with ordinality cols(col,pos) on attname=col
    where attrelid='public.studio_threads'::regclass)
  and confkey=(select array_agg(attnum order by pos) from pg_attribute
    join unnest(array['id','workspace_id','creator_id']) with ordinality cols(col,pos) on attname=col
    where attrelid='public.studio_brand_profiles'::regclass)
union all
select 'function:private.studio_brand_cleanup' from pg_proc
where oid='private.studio_brand_cleanup()'::regprocedure and prosecdef and prorettype='trigger'::regtype
union all
select 'trigger:public.creators.studio_z_brand_cleanup' from pg_trigger
where tgrelid='public.creators'::regclass and tgname='studio_z_brand_cleanup' and tgenabled in ('O','A')
  and tgfoid='private.studio_brand_cleanup()'::regprocedure
union all
select 'function:' || split_part(signature,'(',1) from functions
join pg_proc on oid=signature::regprocedure where prosecdef and prorettype='jsonb'::regtype
union all
select (case when has_table_privilege(principal,'public.studio_brand_profiles',verb)
        then 'grant:' else 'grant-removed:' end) || principal || '.public.studio_brand_profiles(' || verb || ')'
from roles cross join privileges
union all
select (case when has_function_privilege(principal,signature,'execute')
        then 'grant:' else 'grant-removed:' end) || principal || '.' || signature
from roles cross join functions
union all
select 'grant-removed:public.' || signature from functions join pg_proc on oid=signature::regprocedure
where not exists (select 1 from aclexplode(coalesce(proacl,acldefault('f',proowner)))
                  where grantee=0 and privilege_type='EXECUTE');
