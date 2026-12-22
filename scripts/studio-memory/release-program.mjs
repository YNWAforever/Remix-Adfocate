import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { beginReview, historyHash, reviewedProposal, version } from "./reviewed-proposal.mjs";

const pins = {
  preflight: "07da447e37e10271a97da5d18d03cc920bb987919aba26be4a82c05d40d17f8c",
  postflight: "257cf550e25c36437fcc33a4cf9927ceb2e917c86034157406afb427ff689e67",
};
const digest = (value) => createHash("sha256").update(value).digest("hex");

function inspection(name) {
  const script = fileURLToPath(new URL("./" + name + ".mjs", import.meta.url));
  const text = execFileSync(process.execPath, [script], {
    env: process.platform === "win32" ? { SystemRoot: process.env.SystemRoot } : {},
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).replace(/\r\n/g, "\n");
  const start = beginReview + "\n",
    end = ";\nrollback;\n";
  if (digest(text) !== pins[name] || !text.startsWith(start) || !text.endsWith(end)) {
    throw new Error("Studio inspection changed. Stop for review.");
  }
  const query = text.slice(start.length, -end.length);
  if (query.includes(";")) throw new Error("Expected a single read-only inspection");
  return query;
}

// Review the pinned schema and history again under the write locks. These
// internal assertions never replace the standalone read-only checks. Within a
// write transaction the read-only assertion must be the only failing assertion.
function invariant(query, phase, hash, entries) {
  return `
  execute $studio_check$${query}$studio_check$ into strict result;
  if result->>'proposalSha256' is distinct from '${hash}'
     or result->>'decision' is distinct from 'HOLD'
     or result->'readOnly' is distinct from 'false'::jsonb
     or result->'blockers' is distinct from '["read-only"]'::jsonb
     or result->>'historyRows' is distinct from '${entries}'
     or (result->>'threadLocks')::int > 0
  then raise exception 'BRAND_${phase}_MISMATCH'; end if;`;
}

// A reviewable transaction body, with neither a live adapter nor a commit.
// The protected runner binds the target, evidence and approval before it can commit.
export async function brandReleaseReview() {
  if (arguments.length) throw new Error("Brand release review accepts no arguments");
  const { hash } = await reviewedProposal();
  const name = "studio_brand_profiles";
  const path = "supabase/proposals/studio-brand-profiles/" + version + "_" + name + ".sql";
  const source = (await readFile(new URL("../../" + path, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  const before = inspection("preflight"),
    after = inspection("postflight");
  if (
    digest(source) !== hash ||
    !source.startsWith("begin;\n") ||
    !source.endsWith("\ncommit;\n") ||
    [source, before, after].some((text) => text.includes("$studio_"))
  )
    throw new Error("Unexpected transaction boundary");
  const ddl = source.slice("begin;\n".length, -"commit;\n".length);
  const archive = "$studio_source$" + source + "$studio_source$";
  const program = `begin isolation level read committed read write;
set local lock_timeout='2s';
set local statement_timeout='15s';
set local idle_in_transaction_session_timeout='30s';
set local search_path=pg_catalog;
set local timezone='UTC';
select pg_advisory_xact_lock(hashtextextended('adfocate:guarded-forward-migration',0));
lock table supabase_migrations.schema_migrations in share row exclusive mode;
lock table public.creators, public.workspaces in share row exclusive mode;
lock table public.studio_threads in access exclusive mode;
do $studio_program$
declare
  result jsonb;
  original_threads bigint;
begin
  if current_database()<>'postgres' or current_user<>'postgres' or session_user<>'postgres'
     or current_setting('transaction_isolation')<>'read committed' then
    raise exception 'BRAND_DATABASE_OR_ROLE_MISMATCH';
  end if;
  if exists(select 1 from supabase_migrations.schema_migrations where version='${version}') then
    if not exists(select 1 from supabase_migrations.schema_migrations
      where version='${version}' and name='${name}' and statements is not distinct from array[${archive}]::text[])
      then raise exception 'BRAND_REPLAY_ARCHIVE_MISMATCH'; end if;
    ${invariant(after, "REPLAY", hash, 22)}
    return;
  end if;
  ${invariant(before, "BASELINE", hash, 21)}
  select count(*) into original_threads from public.studio_threads;
  execute $studio_ddl$${ddl}$studio_ddl$;
  insert into supabase_migrations.schema_migrations(version,name,statements)
    values ('${version}','${name}',array[${archive}]::text[]);
  set constraints all immediate;
  if not exists(select 1 from supabase_migrations.schema_migrations
       where version='${version}' and name='${name}' and statements is not distinct from array[${archive}]::text[])
     or exists(select 1 from public.studio_threads where brand_id is not null)
     or exists(select 1 from public.studio_brand_profiles)
     or (select count(*) from public.studio_threads) <> original_threads
    then raise exception 'BRAND_POST_DATA_MISMATCH'; end if;
  ${invariant(after, "POST", hash, 22)}
  perform pg_notify('pgrst','reload schema');
end
$studio_program$;
`;
  const review = {
    decision: "HOLD",
    releaseApproved: false,
    version,
    name,
    path,
    proposalSha256: hash,
    previousEntries: 21,
    expectedEntries: 22,
    previousHistorySha256: historyHash,
    preflightSha256: pins.preflight,
    postflightSha256: pins.postflight,
    programSha256: digest(program),
    commitIncluded: false,
  };
  const wrap = (query) => beginReview + "\n" + query + ";\nrollback;\n";
  return Object.freeze({ review: Object.freeze(review), program, preflight: wrap(before), postflight: wrap(after) });
}
