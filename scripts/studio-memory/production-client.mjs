import { execFile, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { openFramedPsqlSession } from "../release/delta-psql-session.ts";
import { project, requireFact as check } from "./release-policy.mjs";

const clientImage =
  "public.ecr.aws/supabase/postgres@sha256:06ddc7962e11ab0f4f0334fd05671e97c30ea202f6e6a7113800bd3d6e416108";
const caHash = "700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7";
const daemon = ["--host", "unix:///var/run/docker.sock"];
const childEnv = { PATH: "/usr/bin:/bin" };
const docker = async (args) =>
  (
    await promisify(execFile)("/usr/bin/docker", [...daemon, ...args], {
      env: childEnv,
      timeout: 30000,
      maxBuffer: 1024 * 1024,
    })
  ).stdout.trim();

export function connection(value) {
  try {
    check(
      typeof value === "string" &&
        !/[\s\\]/.test(value) &&
        [...value].every((c) => c.charCodeAt(0) > 32 && c.charCodeAt(0) !== 127),
      "route",
    );
    const url = new URL(value);
    const user = decodeURIComponent(url.username);
    const secret = decodeURIComponent(url.password);
    const pool = url.hostname === "aws-1-ap-northeast-1.pooler.supabase.com" && user === "postgres." + project;
    const direct = url.hostname === "db." + project + ".supabase.co" && user === "postgres";
    check(
      (pool || direct) &&
        ["postgresql:", "postgres:"].includes(url.protocol) &&
        (!url.port || url.port === "5432") &&
        url.pathname === "/postgres" &&
        !url.hash &&
        ["", "?sslmode=require", "?sslmode=verify-full"].includes(url.search) &&
        secret.length > 0 &&
        secret.length <= 4096 &&
        !/[\0\r\n]/.test(secret),
      "route",
    );
    return { host: url.hostname, user, credential: Buffer.from(secret + "\n", "utf8") };
  } catch {
    throw new Error("database-route");
  }
}

// The fixed client receives only a single private line on stdin. Its arguments
// and Docker configuration contain no URL, credential or caller-provided SQL.
export function clientArgs({ host, user }, certificate, nonce) {
  return [
    "create",
    "--pull=never",
    "--name",
    "studio-release-" + nonce,
    "--label",
    "adfocate.studio-release=" + nonce,
    "--network=bridge",
    "--log-driver=none",
    "--read-only",
    "--user=postgres",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    "--pids-limit=64",
    "--memory=1g",
    "--cpus=1",
    "--interactive",
    "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=16m,mode=1777",
    "--tmpfs=/var/lib/postgresql:rw,noexec,nosuid,nodev,size=16m,mode=1777",
    "--tmpfs=/var/lib/postgresql/data:rw,noexec,nosuid,nodev,size=16m,mode=1777",
    "--mount",
    "type=bind,source=" + certificate + ",target=/tls/supabase-root.crt,readonly",
    "--env",
    "PGHOST=" + host,
    "--env",
    "PGPORT=5432",
    "--env",
    "PGUSER=" + user,
    "--env",
    "PGDATABASE=postgres",
    "--env",
    "PGSSLMODE=verify-full",
    "--env",
    "PGSSLROOTCERT=/tls/supabase-root.crt",
    "--env",
    "PGGSSENCMODE=disable",
    "--env",
    "PGCONNECT_TIMEOUT=15",
    "--env",
    "PGCLIENTENCODING=UTF8",
    "--env",
    "PGPASSFILE=/dev/null",
    "--env",
    "PGSERVICEFILE=/dev/null",
    "--env",
    "HOME=/tmp",
    "--env",
    "PGOPTIONS=-c default_transaction_read_only=on -c client_min_messages=warning -c lock_timeout=2000",
    "--entrypoint",
    "/bin/sh",
    clientImage,
    "-c",
    'set -eu\nIFS= read -r PGPASSWORD\ntest -n "$PGPASSWORD"\nexport PGPASSWORD\nexec psql -X -w -q -t -A -v ON_ERROR_STOP=1',
  ];
}

export async function openProduction(value) {
  const ca = fileURLToPath(new URL("../integrations/certs/supabase-prod-ca-2021.crt", import.meta.url));
  check(
    (await realpath(ca)) === ca &&
      !ca.includes(",") &&
      createHash("sha256")
        .update(await readFile(ca))
        .digest("hex") === caHash,
    "database-ca",
  );
  const route = connection(value);
  const nonce = randomUUID();
  const owned = () =>
    docker(["ps", "--all", "--quiet", "--no-trunc", "--filter", "label=adfocate.studio-release=" + nonce]);
  const remove = async () => {
    const id = await owned();
    if (!id) return;
    check(
      /^[a-f0-9]{64}$/.test(id) && (await docker(["rm", "--force", "--volumes", id])) === id && !(await owned()),
      "client-cleanup",
    );
  };
  try {
    const id = await docker(clientArgs(route, ca, nonce));
    check(/^[a-f0-9]{64}$/.test(id) && (await owned()) === id, "client-identity");
    const args = [...daemon, "start", "--attach", "--interactive", id];
    const session = await openFramedPsqlSession(
      "/usr/bin/docker",
      args,
      { initialInputBuffer: route.credential, timeoutMs: 60000 },
      {
        spawn: (file, args, options) => spawn(file, args, { ...options, env: childEnv }),
      },
    );
    return {
      query: (sql) => session.query(sql),
      get closed() {
        return session.closed;
      },
      async close() {
        try {
          await session.close();
        } finally {
          await remove();
        }
      },
    };
  } catch {
    await remove();
    throw new Error("database-connect");
  } finally {
    route.credential.fill(0);
  }
}
