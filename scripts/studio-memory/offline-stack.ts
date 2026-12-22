import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { boundedDeltaCommand, deltaChildEnvironment, deltaLocalDockerEndpoint } from "../release/delta-child-process";
import { parseReleaseManifest, validateManifest } from "../release/manifest";
import { openTransport } from "./transport";
import { verifyRecovery } from "./restore";

const images = {
  db: "postgres:17.12.0.006",
  auth: "gotrue:v2.199.0",
  rest: "postgrest:v16.7",
  storage: "storage-api:v1.106.5",
};
type Component = keyof typeof images;
const apiOrigin = "http://127.0.0.1:8000"; // virtual origin only, never bound
const daemon = ["--host", deltaLocalDockerEndpoint()];
const env = deltaChildEnvironment();
const idPattern = /^[a-f0-9]{64}$/;
function check(condition: unknown, code: string): asserts condition {
  if (!condition) throw Object.assign(new Error(code), { code });
}
function localKey(role: string, secret: string) {
  const part = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const data =
    part({ alg: "HS256", typ: "JWT" }) +
    "." +
    part({ role, iss: "supabase", exp: Math.floor(Date.now() / 1000) + 3600 });
  return data + "." + createHmac("sha256", secret).update(data).digest("base64url");
}

async function localSchema(root: string) {
  const manifest = parseReleaseManifest(
    JSON.parse(await readFile(join(root, "supabase/release-manifest.json"), "utf8")),
  );
  check(!(await validateManifest(manifest, root)).length, "source-manifest");
  const dir = join(root, "supabase/migrations");
  const names = (await readdir(dir))
    .filter((name) => /^(?:\d{4}|\d{14})_[a-z0-9_]+\.sql$/.test(name) && name < "20261113090001")
    .sort();
  check(names.at(-1) === "20261113090000_creator_resubmission.sql", "unexpected-baseline");
  const files = await Promise.all(
    names.map(async (name) => "-- fixture " + name + "\n" + (await readFile(join(dir, name), "utf8"))),
  );
  return files.join("\n").replace(/\r\n?/g, "\n");
}

// New offline namespace for every invocation. No docker context supplied by
// the caller, credentials from disk, external ports, bind mounts or network.
export async function createOfflineStack(root: string) {
  const schema = await localSchema(root);
  const runId = randomUUID(),
    label = "adfocate.studio-memory=" + runId;
  const dbSecret = randomBytes(32).toString("hex"),
    jwt = randomBytes(48).toString("hex");
  const anonKey = localKey("anon", jwt),
    serviceKey = localKey("service_role", jwt);
  const members: string[] = [];
  let transport: ReturnType<typeof openTransport> | undefined;
  const docker = (args: string[], settings: NodeJS.ProcessEnv = {}, sql?: string) =>
    boundedDeltaCommand("docker", [...daemon, ...args], {
      env: { ...env, ...settings },
      input: sql ? Buffer.from(sql) : undefined,
      timeoutMs: 60_000,
    });
  async function create(component: Component, settings: Record<string, string>) {
    const network = component === "db" ? "none" : "container:" + members[0];
    const create = await docker(
      [
        "create",
        "--pull=never",
        "--name",
        "studio-" + runId + "-" + component,
        "--label",
        label,
        "--network",
        network,
        ...(component === "db" ? ["--tmpfs", "/var/lib/postgresql/data"] : []),
        ...Object.keys(settings).flatMap((k) => ["-e", k]),
        "public.ecr.aws/supabase/" + images[component],
        ...(component === "db" ? ["postgres", "-c", "config_file=/etc/postgresql/postgresql.conf"] : []),
      ],
      settings,
    );
    const id = create.stdout.trim();
    check(!create.code && idPattern.test(id), "create-" + component);
    members.push(id);
    const inspect = await docker([
      "inspect",
      "--format",
      '{{.HostConfig.NetworkMode}} {{len .HostConfig.PortBindings}} {{len .HostConfig.Binds}} {{index .Config.Labels "adfocate.studio-memory"}}',
      id,
    ]);
    check(!inspect.code && inspect.stdout.trim() === network + " 0 0 " + runId, "offline-" + component);
    check(!(await docker(["start", id])).code, "start-" + component);
    return id;
  }
  async function ready(component: Component, probe: string[]) {
    for (let i = 0; i < 35; i++) {
      if (!(await docker(["exec", members[0], ...probe])).code) return;
      const state = await docker(["inspect", "--format", "{{.State.Running}}", members.at(-1)!]);
      check(state.stdout.trim() === "true", "exited-" + component);
      await wait(400);
    }
    check(false, "timeout-" + component);
  }
  async function sql(query: string) {
    const result = await docker(
      [
        "exec",
        "-i",
        members[0],
        "psql",
        "-XqAt",
        "-w",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=on",
        "-v",
        "VERBOSITY=verbose",
        "-f",
        "-",
      ],
      {},
      "set client_min_messages=warning;\n" + query,
    );
    const state = /ERROR:\s+([0-9A-Z]{5}):/.exec(result.stderr)?.[1] ?? "unknown";
    if (result.code && query.startsWith("-- fixture ")) {
      const line = Number(/(?:stdin>|-):(\d+):/.exec(result.stderr)?.[1]);
      const lines = query.split("\n").slice(0, line - 1);
      let start = lines.length - 1;
      while (start >= 0 && !lines[start].startsWith("-- fixture ")) start--;
      const source = lines[start]?.slice(11) ?? "unknown";
      process.stdout.write(
        JSON.stringify({ stage: "fixture-error", source, line: lines.length - start - 1, state }) + "\n",
      );
    }
    check(!result.code, "sql-" + state);
    return result.stdout.trim().split(/\r?\n/).filter(Boolean);
  }
  async function recover(catalog: string, capabilities: string[]) {
    const db = members[0];
    const identity = await docker([
      "inspect",
      "--format",
      '{{.HostConfig.NetworkMode}} {{index .Config.Labels "adfocate.studio-memory"}}',
      db,
    ]);
    check(!identity.code && identity.stdout.trim() === "none " + runId, "recovery-owner");
    return verifyRecovery(
      async (stage, args, input) => {
        const result = await docker(["exec", "-i", db, ...args], {}, input);
        check(result.code === 0, "recovery-" + stage);
        return result.stdout.trim().split(/\r?\n/).filter(Boolean);
      },
      sql,
      catalog,
      capabilities,
    );
  }

  async function close() {
    transport?.close();
    const inventory = async () => {
      const ids = await docker(["ps", "--all", "--no-trunc", "--filter", "label=" + label, "--quiet"]);
      check(!ids.code, "inventory");
      return ids.stdout.trim().split(/\r?\n/).filter(Boolean);
    };
    const current = await inventory();
    check(
      current.every((id) => members.includes(id)),
      "ownership",
    );
    for (const id of members.slice().reverse()) {
      if (current.includes(id))
        check(!(await docker(["container", "rm", "--force", "--volumes", id])).code, "remove");
    }
    check(!(await inventory()).length, "cleanup");
  }
  process.stdout.write(JSON.stringify({ stage: "offline", runId, publishedPorts: 0 }) + "\n");
  try {
    await create("db", { POSTGRES_PASSWORD: dbSecret });
    await ready("db", ["pg_isready", "-q", "-h", "127.0.0.1", "-U", "postgres"]);
    const connection = (role: string) =>
      "postgres://" + role + ":" + dbSecret + "@127.0.0.1:5432/postgres?sslmode=disable";
    await create("auth", {
      GOTRUE_API_HOST: "127.0.0.1",
      GOTRUE_API_PORT: "9999",
      API_EXTERNAL_URL: apiOrigin,
      GOTRUE_DB_DRIVER: "postgres",
      GOTRUE_DB_DATABASE_URL: connection("supabase_auth_admin"),
      GOTRUE_SITE_URL: apiOrigin,
      GOTRUE_JWT_SECRET: jwt,
      GOTRUE_JWT_AUD: "authenticated",
      GOTRUE_JWT_ADMIN_ROLES: "service_role",
      GOTRUE_JWT_DEFAULT_GROUP_NAME: "authenticated",
      GOTRUE_EXTERNAL_EMAIL_ENABLED: "true",
      GOTRUE_MAILER_AUTOCONFIRM: "true",
    });
    const probe = (path: string) => ["curl", "-sf", "--max-time", "2", "http://127.0.0.1:" + path];
    await ready("auth", probe("9999/health"));
    await create("rest", {
      PGRST_DB_URI: connection("authenticator"),
      PGRST_DB_SCHEMAS: "public",
      PGRST_DB_ANON_ROLE: "anon",
      PGRST_JWT_SECRET: jwt,
      PGRST_SERVER_HOST: "127.0.0.1",
      PGRST_SERVER_PORT: "3000",
    });
    await ready("rest", probe("3000/"));
    const storage = await create("storage", {
      DATABASE_URL: connection("supabase_storage_admin"),
      POSTGREST_URL: "http://127.0.0.1:3000",
      ANON_KEY: anonKey,
      SERVICE_KEY: serviceKey,
      PGRST_JWT_SECRET: jwt,
      AUTH_JWT_SECRET: jwt,
      STORAGE_BACKEND: "file",
      FILE_STORAGE_BACKEND_PATH: "/tmp/studio",
      FILE_SIZE_LIMIT: "5242880",
      TENANT_ID: "studio",
      REGION: "local",
      GLOBAL_S3_BUCKET: "studio",
      ENABLE_IMAGE_TRANSFORMATION: "false",
    });
    await ready("storage", probe("5000/status"));
    // Mirror supabase/config.toml api.auto_expose_new_tables = false.
    await sql(`
      alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
      alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
      alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;
    `);
    await sql(schema + "\nnotify pgrst,'reload schema';");
    transport = openTransport(daemon, env, storage, apiOrigin);
    return { runId, apiOrigin, anonKey, serviceKey, sql, recover, close };
  } catch (error) {
    await close();
    throw error;
  }
}
export type OfflineStack = Awaited<ReturnType<typeof createOfflineStack>>;
