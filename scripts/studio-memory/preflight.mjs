// Offline only. Print a single metadata inspection for a separately verified connection.
// This command has no database client, target argument, apply mode or approval output.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

if (process.argv.length !== 2) throw new Error("The Studio preflight accepts no arguments");
const read = async (file) => (await readFile(new URL(file, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
const version = "20261213001000";
const filename = "supabase/proposals/studio-brand-profiles/" + version + "_studio_brand_profiles.sql";
const proposal = JSON.parse(await read("../../supabase/proposals/studio-brand-profiles/manifest.json"));
const active = JSON.parse(await read("../../supabase/release-manifest.json"));
const hash = createHash("sha256")
  .update(await read("../../" + filename))
  .digest("hex");
if (
  proposal.status !== "proposed" ||
  proposal.path !== filename ||
  proposal.version !== version ||
  hash !== proposal.sha256 ||
  hash !== "4f09df12d14935446d273f1b54d71fc21c3da715dfd1085864ebf5c795512483" ||
  active.migrations.some((m) => m.version === version)
) {
  throw new Error("The reviewed standalone Studio proposal changed. Stop for review.");
}
const prerequisites = (await read("./prerequisites.sql")).trim();
if (prerequisites.includes(";")) throw new Error("Expected a single prerequisite query");

// The history pin includes the 17 previously reviewed entries plus four Instagram changes.
// Only aggregate metadata leaves the database. A new entry requires a new comparison.
const historyHash = "42fdefca7a467c5dcf54a263f959610a60a8c814e09171c08685e5eacb1acaae";
process.stdout.write(`begin isolation level repeatable read read only;
set local statement_timeout='15s';
set local lock_timeout='2s';
set local search_path=pg_catalog;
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
