// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { beforeAll, describe, expect, it, vi } from "vitest";
// @ts-expect-error Node ESM scripts run without a package install on the protected runner.
import * as release from "../../scripts/studio-memory/protected-release.mjs";
// @ts-expect-error The isolated client runs directly under Node 24.
import { connection, clientArgs } from "../../scripts/studio-memory/production-client.mjs";

const { prepareEvidence, runProtectedRelease, checkIdentity, checkProviders } = release;
const workflow = ".github/workflows/studio-brand-release.yml";
const repo = "YNWAforever/Remix-Adfocate";
const policy = {
  schemaVersion: 1,
  project: "mhkoayftiuojxlrkollf",
  commit: "1111111111111111111111111111111111111111",
  ciRunId: "42",
  ticket: "BRAND-TEST",
  operatorId: "101",
  reviewerId: "202",
  recoveryOwnerId: "303",
  windowStart: "2026-12-13T08:00:00Z",
  windowEnd: "2026-12-13T08:30:00Z",
  backupAt: "2026-12-13T07:00:00Z",
  restoreVerifiedAt: "2026-12-13T07:10:00Z",
  maxDataLossSeconds: 7200,
  maxRecoverySeconds: 900,
  measuredRestoreSeconds: 11,
  backupSha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  recoveryReceiptSha256: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  rehearsalSha256: "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  vercelProjectId: "prj_test",
  vercelTeamId: "team_test",
  deploymentId: "dpl_test",
};
const now = Date.parse(policy.windowStart) + 2000;
const workflowText = readFileSync(workflow, "utf8").replace(/\r\n/g, "\n");
const { load } = createRequire(import.meta.url)("js-yaml");
const context = {
  GITHUB_ACTIONS: "true",
  GITHUB_EVENT_NAME: "workflow_dispatch",
  GITHUB_REF: "refs/heads/main",
  GITHUB_REF_PROTECTED: "true",
  GITHUB_REPOSITORY: repo,
  GITHUB_REPOSITORY_ID: "1268271173",
  GITHUB_WORKFLOW_REF: repo + "/" + workflow + "@refs/heads/main",
  GITHUB_WORKFLOW_SHA: policy.commit,
  GITHUB_RUN_ID: "43",
  GITHUB_RUN_ATTEMPT: "1",
  GITHUB_ACTOR_ID: policy.operatorId,
  GITHUB_SHA: policy.commit,
  REQUESTED_PROJECT: policy.project,
  RELEASE_PROJECT_REF: policy.project,
  GITHUB_TOKEN: "fixture-github",
  VERCEL_TOKEN: "fixture-vercel",
  RELEASE_DATABASE_URL: "fixture-private",
};
let digest: string;
let packet: Awaited<ReturnType<typeof prepareEvidence>>;
beforeAll(async () => {
  packet = await prepareEvidence(JSON.stringify(policy));
  digest = packet.digest;
});
const env = () => ({
  ...context,
  BRAND_POLICY: JSON.stringify(policy),
  EVIDENCE_DIGEST: digest,
  RELEASE_APPROVAL: "APPROVE " + policy.project + " " + digest,
});

it("allows only a manual protected job and passes credentials only to its fixed entry point", () => {
  const w = load(workflowText),
    job = w.jobs.release;
  expect(Object.keys(w.on)).toEqual(["workflow_dispatch"]);
  expect(Object.keys(w.on.workflow_dispatch.inputs).sort()).toEqual(["approval", "evidence_digest", "project_ref"]);
  expect(w.concurrency).toEqual({ group: "supabase-production-release", "cancel-in-progress": false });
  expect(w.permissions).toEqual({});
  expect(Object.keys(w.jobs).sort()).toEqual(["check-ref", "release"]);
  expect(job.environment.toLowerCase()).toBe("production");
  expect(job.needs).toBe("check-ref");
  expect(job.permissions).toEqual({ contents: "read", actions: "read", deployments: "read" });
  expect(job.steps).toHaveLength(4);
  expect(job.steps[0].with["persist-credentials"]).toBe(false);
  for (const step of job.steps.slice(0, 2))
    expect(step.uses).toMatch(/^actions\/(checkout|setup-node)@[0-9a-f]{40}$/);
  expect(job.steps[2].run).toContain("postgres@sha256:");
  for (const step of job.steps.slice(0, -1)) expect(step.env).toBeUndefined();
  expect(job.steps[3].run).toBe("node --experimental-transform-types scripts/studio-memory/production-runner.mjs");
  expect(job.steps[3].env.RELEASE_DATABASE_URL).toContain("secrets.SUPABASE_DB_URL");
  expect(workflowText).not.toMatch(/run:.*\$\{\{/);
});

it("binds the workflow, actual transaction, operator and recovery evidence to the digest", async () => {
  expect(digest).toMatch(/^[a-f0-9]{64}$/);
  expect((await prepareEvidence(JSON.stringify({ ...policy, ticket: "ANOTHER" }))).digest).not.toBe(digest);
  expect((await prepareEvidence(JSON.stringify({ ...policy, backupSha256: "6".repeat(64) }))).digest).not.toBe(
    digest,
  );
  expect(() => checkIdentity(env(), packet, now)).not.toThrow();
});
it.each([
  { extra: true },
  { commit: "main" },
  { project: "another" },
  { operatorId: policy.reviewerId },
  { windowEnd: policy.windowStart },
  { maxDataLossSeconds: 1 },
  { maxRecoverySeconds: 1 },
  { recoveryReceiptSha256: "" },
  { restoreVerifiedAt: "2026-12-12T19:00:00Z" },
])("rejects invalid policy %j", async (bad) => {
  await expect(prepareEvidence(JSON.stringify({ ...policy, ...bad }))).rejects.toThrow();
});
it.each([
  { GITHUB_ACTIONS: "false" },
  { GITHUB_REPOSITORY: "fork/repo" },
  { GITHUB_REF_PROTECTED: "false" },
  { GITHUB_RUN_ATTEMPT: "2" },
  { GITHUB_EVENT_NAME: "push" },
  { GITHUB_REF: "refs/heads/pr" },
  { GITHUB_SHA: "f".repeat(40) },
  { GITHUB_WORKFLOW_SHA: "f".repeat(40) },
  { GITHUB_ACTOR_ID: "999" },
  { GITHUB_WORKFLOW_REF: "other" },
  { RELEASE_APPROVAL: "approve" },
  { REQUESTED_PROJECT: "other" },
  { RELEASE_PROJECT_REF: "other" },
  { EVIDENCE_DIGEST: "9".repeat(64) },
])("refuses unapproved context %j", (bad) => {
  expect(() => checkIdentity({ ...env(), ...bad }, packet, now)).toThrow();
});
it("rejects before and after the approved interval, including its end", () => {
  for (const time of [Date.parse(policy.windowStart) - 1, Date.parse(policy.windowEnd)])
    expect(() => checkIdentity(env(), packet, time)).toThrow();
});
it("rejects unsafe connections without putting a credential into Docker arguments or reporting the URL", () => {
  const host = "aws-1-ap-northeast-1.pooler.supabase.com";
  const url = "postgresql://postgres." + policy.project + ":fake%24private@" + host + ":5432/postgres";
  const route = connection(url);
  const args = clientArgs(route, "/tmp/test-ca", "test-client");
  expect(args).toContain("PGSSLMODE=verify-full");
  expect(args).toContain("PGHOST=" + host);
  expect(args.join(" ")).not.toContain("fake");
  for (const invalid of [
    url + "?sslmode=disable",
    url + "#other",
    url.replace("5432", "6543"),
    url.replace(policy.project, "other"),
    url.replace(host, "remote.invalid"),
    url.replace("%24", "%0A"),
  ]) {
    expect(() => connection(invalid)).toThrow(/database-route/);
  }
});
it("refuses local execution even when given an apply switch, without opening a database", () => {
  const fail = () =>
    execFileSync(process.execPath, ["scripts/studio-memory/production-runner.mjs", "--apply"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, RELEASE_DATABASE_URL: "do-not-print-this" },
    });
  expect(fail).toThrow();
  try {
    fail();
  } catch (e) {
    expect(String(e)).not.toContain("do-not-print-this");
  }
});

// Only the provider responses are simulated. The workflow, policy, digests,
// checks and the candidate transaction are the real checked-out files.
function providers() {
  const base = { repository: { full_name: repo, id: 1268271173 }, head_branch: "main", head_sha: policy.commit };
  const api = "https://api.github.com/repos/" + repo;
  const jobs = ["build-test", "integration", "provider-acceptance"].map((name) => ({
    name,
    status: "completed",
    conclusion: "success",
    head_sha: policy.commit,
  }));
  const host = "adfocate-2-test123-ynwaforevers-projects.vercel.app";
  const branch = { protected: true, commit: { sha: policy.commit } };
  const run = {
    ...base,
    id: 43,
    path: workflow,
    event: "workflow_dispatch",
    run_attempt: 1,
    status: "in_progress",
    actor: { id: 101 },
    triggering_actor: { id: 101 },
  };
  const rules = {
    type: "required_reviewers",
    prevent_self_review: true,
    reviewers: [{ type: "User", reviewer: { id: 202 } }],
  };
  const environment = {
    id: 77,
    name: "Production",
    deployment_branch_policy: { custom_branch_policies: true, protected_branches: false },
    protection_rules: [rules],
  };
  const policies = { total_count: 1, branch_policies: [{ name: "main", type: "branch" }] };
  const approvals = [{ state: "approved", user: { id: 202 }, environments: [{ id: 77 }] }];
  const ci = {
    ...base,
    id: 42,
    path: ".github/workflows/ci.yml",
    event: "push",
    status: "completed",
    conclusion: "success",
  };
  const list = { total_count: 3, jobs };
  const alias = {
    alias: "adfocate-2.vercel.app",
    projectId: policy.vercelProjectId,
    deploymentId: policy.deploymentId,
    deployment: { id: policy.deploymentId, url: host },
    teamId: policy.vercelTeamId,
  };
  const deployed = {
    id: policy.deploymentId,
    projectId: policy.vercelProjectId,
    readyState: "READY",
    target: "production",
    ownerId: policy.vercelTeamId,
    gitSource: { type: "github", sha: policy.commit },
    url: host,
  };
  const health = { ok: true, applicationCommit: policy.commit, apiProjectRef: policy.project };
  const responses: Record<string, unknown> = {
    [api + "/branches/main"]: branch,
    [api + "/actions/runs/43/attempts/1"]: run,
    [api + "/environments/Production"]: environment,
    [api + "/environments/Production/deployment-branch-policies?per_page=100"]: policies,
    [api + "/actions/runs/43/approvals"]: approvals,
    [api + "/actions/runs/42"]: ci,
    [api + "/actions/runs/42/jobs?per_page=100"]: list,
    ["https://api.vercel.com/v4/aliases/adfocate-2.vercel.app?projectId=prj_test&teamId=team_test"]: alias,
    ["https://api.vercel.com/v13/deployments/dpl_test?withGitRepoInfo=true&teamId=team_test"]: deployed,
    ["https://adfocate-2.vercel.app/api/health"]: health,
  };
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    expect(init.method).toBe("GET");
    expect(init.redirect).toBe("error");
    const auth = new Headers(init.headers).get("authorization");
    if (url.startsWith(api + "/")) expect(auth).toBe("Bearer fixture-github");
    else if (url.startsWith("https://api.vercel.com/")) expect(auth).toBe("Bearer fixture-vercel");
    else expect(auth).toBeNull();
    return Response.json(responses[url]);
  });
  return { branch, run, rules, policies, approvals, ci, list, deployed, health, fetcher };
}
it("binds a distinct reviewer to the actual deployment environment, clean CI and serving commit", async () => {
  const f = providers();
  await checkProviders(env(), policy, f.fetcher);
  expect(f.fetcher.mock.calls.map(([url]) => url)).toEqual(
    expect.arrayContaining([
      "https://adfocate-2.vercel.app/api/health",
      "https://api.vercel.com/v4/aliases/adfocate-2.vercel.app?projectId=prj_test&teamId=team_test",
      "https://api.vercel.com/v13/deployments/dpl_test?withGitRepoInfo=true&teamId=team_test",
    ]),
  );
});
const mutations: Record<string, (f: ReturnType<typeof providers>) => void> = {
  "main advanced": (f) => {
    f.branch.commit.sha = "c".repeat(40);
  },
  "no branch protection": (f) => {
    f.branch.protected = false;
  },
  "other workflow": (f) => {
    f.run.path = ".github/workflows/ci.yml";
  },
  "re-run": (f) => {
    f.run.run_attempt = 2;
  },
  "incorrect operator": (f) => {
    f.run.triggering_actor.id = 505;
  },
  "self-review enabled": (f) => {
    f.rules.prevent_self_review = false;
  },
  "reviewer removed": (f) => {
    f.rules.reviewers = [];
  },
  "additional allowed branch": (f) => {
    f.policies.total_count = 2;
  },
  "wrong environment approval": (f) => {
    f.approvals[0].environments[0].id = 9;
  },
  "other approver": (f) => {
    f.approvals[0].user.id = 101;
  },
  "missing approval": (f) => {
    f.approvals.pop();
  },
  "approval rejected": (f) => {
    f.approvals[0].state = "rejected";
  },
  "PR CI rather than push": (f) => {
    f.ci.event = "pull_request";
  },
  "missing job": (f) => {
    f.list.jobs.pop();
    f.list.total_count--;
  },
  "skipped test": (f) => {
    f.list.jobs[0].conclusion = "skipped";
  },
  "wrong deployment": (f) => {
    f.deployed.gitSource.sha = "b".repeat(40);
  },
  "wrong API target": (f) => {
    f.health.apiProjectRef = "wrong";
  },
};
it.each(Object.keys(mutations))("blocks deployment for %s", async (reason) => {
  const f = providers();
  mutations[reason](f);
  await expect(checkProviders(env(), policy, f.fetcher)).rejects.toThrow();
});

describe("protected Studio release", () => {
  function fixture() {
    const { candidate } = packet;
    const before = {
      decision: "HOLD",
      historyRows: 21,
      readOnly: true,
      blockers: [] as string[],
      threadLocks: 0,
      proposalSha256: candidate.review.proposalSha256,
    };
    const after = { ...before, historyRows: 22, capabilities: 30 };
    const calls: string[] = [];
    const state = { time: now, fail: "", changed: false };
    const verify = vi.fn(async () => {
      if (state.fail === "provider" || state.changed) throw Error("sensitive");
    });
    const session = {
      closed: false,
      close: vi.fn(async () => {}),
      query: vi.fn(async (sql: string) => {
        const command =
          sql === candidate.preflight
            ? "preflight"
            : sql === candidate.postflight
              ? "postflight"
              : sql === candidate.program
                ? "program"
                : sql.startsWith("do $window$")
                  ? "deadline"
                  : sql;
        calls.push(command);
        if (command === state.fail) throw Error("fixture-private");
        if (command === "program" && state.fail === "expire") state.time = Date.parse(policy.windowEnd);
        if (command === "preflight" && state.fail === "drift") state.changed = true;
        if (command === "preflight" || command === "postflight")
          return [JSON.stringify(command === "preflight" ? before : after)];
        return [];
      }),
    };
    const open = vi.fn(async () => session);
    const execute = (changes = {}) =>
      runProtectedRelease({ ...env(), ...changes }, { verify, open, now: () => state.time });
    return { calls, state, open, session, execute, before, after };
  }
  it("only sends the reviewed transaction once and independently verifies the result", async () => {
    const f = fixture();
    expect(await f.execute()).toEqual({ success: true, status: "COMMITTED_VERIFIED", stage: "complete" });
    expect(f.calls).toEqual(["preflight", "program", "deadline", "commit;", "postflight"]);
    expect(f.session.close).toHaveBeenCalledOnce();
  });
  it("rejects an environment change to an already-approved policy before opening the client", async () => {
    const f = fixture();
    expect((await f.execute({ BRAND_POLICY: JSON.stringify({ ...policy, ticket: "different" }) })).success).toBe(
      false,
    );
    expect(f.open).not.toHaveBeenCalled();
  });
  it("does not open a database for a rejected provider check", async () => {
    const f = fixture();
    f.state.fail = "provider";
    expect((await f.execute()).success).toBe(false);
    expect(f.open).not.toHaveBeenCalled();
  });
  it.each(["history", "lock", "writable", "drift"])("refuses to write on preflight %s", async (reason) => {
    const f = fixture();
    if (reason === "history") f.before.blockers = ["history-changed"];
    if (reason === "lock") f.before.threadLocks = 1;
    if (reason === "writable") f.before.readOnly = false;
    if (reason === "drift") f.state.fail = "drift";
    expect((await f.execute()).success).toBe(false);
    expect(f.calls).toEqual(["preflight"]);
  });
  it.each(["program", "deadline", "expire"])("aborts before commit on %s failure", async (reason) => {
    const f = fixture();
    f.state.fail = reason;
    expect((await f.execute()).success).toBe(false);
    expect(f.calls).not.toContain("commit;");
    expect(f.calls.at(-1)).toBe("rollback;");
  });
  it("never retries an unacknowledged commit and never prints native errors", async () => {
    const f = fixture();
    f.state.fail = "commit;";
    expect(await f.execute()).toEqual({ success: false, stage: "commit", status: "COMMIT_UNCERTAIN" });
    expect(f.calls).toEqual(["preflight", "program", "deadline", "commit;"]);
  });
  it("reports a post-commit drift without attempting a destructive reversal", async () => {
    const f = fixture();
    f.after.capabilities = 29;
    expect(await f.execute()).toEqual({ success: false, stage: "postflight", status: "COMMITTED_REVIEW_REQUIRED" });
    expect(f.calls.at(-1)).toBe("postflight");
  });
  it("only verifies an existing record, even on a postflight mismatch", async () => {
    const f = fixture();
    f.before.historyRows = 22;
    f.before.blockers = ["already-recorded", "history-changed"];
    expect((await f.execute()).status).toBe("ALREADY_INSTALLED_VERIFIED");
    f.after.blockers = ["migration-sql"];
    expect((await f.execute()).success).toBe(false);
    expect(f.calls).toEqual(["preflight", "postflight", "preflight", "postflight"]);
  });
});
it("computes the independently reviewed digest offline without printing the policy or approval", () => {
  const receipt = JSON.parse(
    execFileSync(process.execPath, ["scripts/studio-memory/release-evidence.mjs"], {
      input: JSON.stringify(policy),
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    }),
  );
  expect(receipt).toEqual({
    decision: "HOLD",
    releaseApproved: false,
    commit: policy.commit,
    evidenceDigest: digest,
    workflowSha256: packet.workflowSha256,
    programSha256: packet.candidate.review.programSha256,
  });
  expect(receipt.programSha256).toBe("be2c46330031b75c5b04ef7a20df7d8a0231708231bae357a67262e0cbb98559");
  for (const key of ["preflight", "postflight"]) {
    const expected = execFileSync(process.execPath, ["scripts/studio-memory/" + key + ".mjs"], { encoding: "utf8" });
    expect(packet.candidate[key]).toBe(expected.replace(/\r\n/g, "\n"));
  }
});
it("keeps every deployment secret out of the unprivileged reference check", () => {
  const w = load(workflowText);
  expect(w.jobs["check-ref"].permissions).toBeUndefined();
  expect(w.jobs["check-ref"].steps).toHaveLength(1);
  expect(JSON.stringify(w.jobs["check-ref"])).not.toMatch(/secrets\.|github.token/);
  expect(w.jobs["check-ref"].steps[0].run).toContain("GITHUB_REF_PROTECTED");
  expect(w.jobs.release.if).toContain("github.ref == 'refs/heads/main'");
  expect(w.jobs.release.steps[3].env).toMatchObject({
    REQUESTED_PROJECT: "${{ inputs.project_ref }}",
    RELEASE_PROJECT_REF: "${{ vars.SUPABASE_PROJECT_REF }}",
    BRAND_POLICY: "${{ vars.STUDIO_BRAND_RELEASE_POLICY_JSON }}",
    EVIDENCE_DIGEST: "${{ inputs.evidence_digest }}",
    RELEASE_APPROVAL: "${{ inputs.approval }}",
  });
});
