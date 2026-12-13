// Offline only. Print a single metadata inspection for a separately verified connection.
// This command has no database client, target argument, apply mode or approval output.
import { beginReview, historyHash, reviewedProposal, version } from "./reviewed-proposal.mjs";

if (process.argv.length !== 2) throw new Error("The Studio preflight accepts no arguments");
const { hash, prerequisites } = await reviewedProposal();

process.stdout.write(`${beginReview}
with schema_review as (
${prerequisites}
), ledger as (
  select version, name, cardinality(statements) as statement_count,
    encode(sha256(convert_to(array_to_string(statements, E'\\n'), 'UTF8')), 'hex') as statement_hash
  from supabase_migrations.schema_migrations
), history as (
  select count(*) as entries,
    encode(sha256(convert_to(jsonb_agg(jsonb_build_array(version, name, statement_count, statement_hash)
      order by version)::text, 'UTF8')), 'hex') as digest,
    count(*) filter (where version='${version}' or name='studio_brand_profiles') as existing
  from ledger
)
select jsonb_build_object(
  'decision', 'HOLD',
  'observedAt', transaction_timestamp(),
  'readOnly', current_setting('transaction_read_only')='on',
  'proposalSha256', '${hash}',
  'historyRows', entries,
  'blockers', blockers
    || case when entries=21 and digest='${historyHash}' then '[]'::jsonb else '["history-changed"]'::jsonb end
    || case when existing=0 then '[]'::jsonb else '["already-recorded"]'::jsonb end,
  'threadLocks', (select count(*) from pg_locks
    where database=(select oid from pg_database where datname=current_database())
      and relation='public.studio_threads'::regclass and pid is distinct from pg_backend_pid())
) as report
from schema_review cross join history;
rollback;
`);
