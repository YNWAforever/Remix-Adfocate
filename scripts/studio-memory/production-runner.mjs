// Manual GitHub environment job only. Read the protected bindings once, then
// keep them out of the environment inherited by any child processes.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

let receipt = { stage: "startup", status: "HOLD", success: false };
try {
  const env = { ...process.env };
  for (const name of ["BRAND_POLICY", "RELEASE_DATABASE_URL", "RELEASE_APPROVAL", "VERCEL_TOKEN", "GITHUB_TOKEN"]) {
    delete process.env[name];
  }
  if (
    process.argv.length !== 2 ||
    process.platform !== "linux" ||
    process.version !== "v24.22.3" ||
    env.GITHUB_ACTIONS !== "true" ||
    env.RUNNER_ENVIRONMENT !== "github-hosted" ||
    !env.GITHUB_TOKEN ||
    !env.VERCEL_TOKEN ||
    !env.RELEASE_DATABASE_URL
  )
    throw new Error("protected-runtime");
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const git = (args) =>
    execFileSync("/usr/bin/git", args, {
      cwd: root,
      env: { PATH: "/usr/bin:/bin" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  if (git(["rev-parse", "HEAD"]) !== env.GITHUB_SHA || git(["status", "--porcelain", "--untracked-files=normal"]))
    throw new Error("source-identity");
  const { checkProviders, runProtectedRelease } = await import("./protected-release.mjs");
  const { openProduction } = await import("./production-client.mjs");
  receipt = await runProtectedRelease(env, {
    now: Date.now,
    verify: (action, policy) => checkProviders(action, policy, fetch),
    open: openProduction,
  });
} catch {
  // Refuse without emitting native stderr, environment values or provider payloads.
}
process.stdout.write(JSON.stringify(receipt) + "\n");
if (!receipt.success) process.exitCode = 1;
