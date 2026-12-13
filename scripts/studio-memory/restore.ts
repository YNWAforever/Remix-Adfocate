// This module only receives an executor for the current offline fixture's database
// container. The archive, selected table of contents and restored database stay
// on its temporary filesystem. Only row counts leave the rehearsal.
type Query = (query: string) => Promise<string[]>;
type Exec = (stage: string, args: string[], input?: string) => Promise<string[]>;
const tables = [
  "studio_brand_profiles",
  "studio_threads",
  "studio_briefs",
  "studio_commands",
  "studio_sources",
  "studio_shares",
  "assistant_conversations",
  "assistant_messages",
  "assistant_requests",
];

function check(ok: unknown, code: string): asserts ok {
  if (!ok) throw Object.assign(new Error(code), { code });
}

// Only for bounded test data. Sort full rows to compare contents independently
// of restore order, including foreign keys, revisions, and the private JSON.
export const snapshotQuery =
  tables
    .map(
      (name) => `
  select '${name}' as relation_name, count(*) as row_count,
    encode(sha256(convert_to(coalesce(
      jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text collate "C")::text, '[]'
    ),'UTF8')),'hex') as content_hash
  from public.${name} t
`,
    )
    .join(" union all ") + " order by 1;";

export function compareSnapshots(before: string[], after: string[]) {
  const counts: Record<string, number> = {};
  check(before.length === tables.length && after.length === tables.length, "recovery-inventory");
  for (const row of before) {
    const [name, count, hash, extra] = row.split("|");
    check(
      extra === undefined &&
        tables.includes(name) &&
        !Object.hasOwn(counts, name) &&
        /^\d+$/.test(count) &&
        /^[a-f0-9]{64}$/.test(hash),
      "recovery-format",
    );
    check(after.includes(row), "recovery-mismatch-" + name);
    counts[name] = Number(count);
  }
  return counts;
}

export async function verifyRecovery(run: Exec, sql: Query, catalog: string, capabilities: string[]) {
  const account = ["-U", "supabase_admin", "-w"];
  const copy = "studio_recovery";
  const archive = "/var/lib/postgresql/data/studio-memory.dump";
  const inspect = (query: string) =>
    run("inspect", ["psql", "-XqAt", ...account, "-d", copy, "-v", "ON_ERROR_STOP=on"], query);
  const before = await sql(snapshotQuery);
  await run("dump", [
    "pg_dump",
    ...account,
    "-d",
    "postgres",
    "-Fc",
    "-f",
    archive,
    "--no-publications",
    "--no-subscriptions",
    "-n",
    "auth",
    "-n",
    "public",
    "-n",
    "private",
    "-n",
    "storage",
    "-n",
    "extensions",
  ]);
  // An existing database name is a failure. Never overwrite a database.
  await run("create", ["createdb", ...account, "-T", "template0", copy]);
  const toc = (await run("inventory", ["pg_restore", "-l", archive])).filter((row) => /^\d+;/.test(row));
  const schemas = toc.filter((row) => /^\d+; \d+ \d+ SCHEMA - (public|private|auth|storage|extensions) /.test(row));
  check(schemas.length >= 4 && schemas.length <= 5, "recovery-schemas");

  async function restore(stage: string, items: string[]) {
    const list = archive + "." + stage;
    await run("list", ["tee", list], items.join("\n") + "\n");
    await run(stage, [
      "pg_restore",
      ...account,
      "--exit-on-error",
      "--single-transaction",
      "-L",
      list,
      "-d",
      copy,
      archive,
    ]);
  }
  // template0 includes public. A schema-filtered dump can include that schema
  // while omitting the extensions that own types required by its tables.
  if (schemas.some((row) => row.includes(" SCHEMA - public "))) {
    await inspect("alter schema public rename to template_default;");
  }
  await restore("schemas", schemas);
  const extensions = await sql(
    "select extname, nspname from pg_extension e join pg_namespace n on n.oid=e.extnamespace " +
      "where extname in ('uuid-ossp','pgcrypto','vector','citext');",
  );
  for (const row of extensions) {
    check(/^(uuid-ossp|pgcrypto|vector|citext)\|(public|extensions)$/.test(row), "recovery-extension");
    const [name, schema] = row.split("|");
    await inspect('create extension if not exists "' + name + '" with schema ' + schema + ";");
  }
  await restore(
    "objects",
    toc.filter((row) => !schemas.includes(row)),
  );
  const counts = compareSnapshots(before, await inspect(snapshotQuery));
  check(
    counts.studio_brand_profiles > 2 &&
      counts.studio_threads > 2 &&
      counts.studio_briefs > 0 &&
      counts.studio_sources > 0 &&
      counts.studio_commands > 0 &&
      counts.assistant_conversations > 0 &&
      counts.assistant_messages > 0 &&
      counts.assistant_requests > 0,
    "recovery-empty-fixture",
  );
  const restored = await inspect(catalog);
  check(restored.sort().join("\n") === [...capabilities].sort().join("\n"), "recovery-catalog");
  return { counts, capabilities: restored.length };
}
