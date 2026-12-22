import { verifyDeltaVercelAlias } from "../release/delta-providers.vercel.ts";
import {
  prepareEvidence,
  checkIdentity,
  checkWindow,
  requireFact as check,
  repo,
  repoId,
  project,
  workflow,
} from "./release-policy.mjs";
export { prepareEvidence, checkIdentity };

async function readJson(fetcher, url, headers = {}) {
  const response = await fetcher(url, {
    method: "GET",
    headers,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  check(response.status === 200, "provider-status");
  const text = await response.text();
  check(Buffer.byteLength(text) <= 2 * 1024 * 1024, "provider-size");
  return JSON.parse(text);
}

// Validate GitHub's actual deployment review, not just the actor or a dispatch input.
export async function checkProviders(env, policy, fetcher) {
  const get = (path) =>
    readJson(fetcher, "https://api.github.com/repos/" + repo + path, {
      authorization: "Bearer " + env.GITHUB_TOKEN,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
    });
  const [branch, run, config, branches, approvals, ci, result, alias, health] = await Promise.all([
    get("/branches/main"),
    get("/actions/runs/" + env.GITHUB_RUN_ID + "/attempts/1"),
    get("/environments/Production"),
    get("/environments/Production/deployment-branch-policies?per_page=100"),
    get("/actions/runs/" + env.GITHUB_RUN_ID + "/approvals"),
    get("/actions/runs/" + policy.ciRunId),
    get("/actions/runs/" + policy.ciRunId + "/jobs?per_page=100"),
    verifyDeltaVercelAlias(
      { token: env.VERCEL_TOKEN, projectId: policy.vercelProjectId, teamId: policy.vercelTeamId },
      [policy.commit],
      policy.commit,
      { fetch: fetcher },
    ),
    readJson(fetcher, "https://adfocate-2.vercel.app/api/health"),
  ]);
  const bound = (record) =>
    record.repository.full_name === repo &&
    String(record.repository.id) === repoId &&
    record.head_branch === "main" &&
    record.head_sha === policy.commit;
  check(branch.protected === true && branch.commit.sha === policy.commit, "main-changed");
  check(
    bound(run) &&
      run.event === "workflow_dispatch" &&
      run.path === workflow &&
      run.status === "in_progress" &&
      String(run.id) === env.GITHUB_RUN_ID &&
      run.run_attempt === 1 &&
      String(run.actor.id) === policy.operatorId &&
      String(run.triggering_actor.id) === policy.operatorId,
    "workflow-run",
  );
  check(
    config.name.toLowerCase() === "production" &&
      Number.isSafeInteger(config.id) &&
      config.id > 0 &&
      config.deployment_branch_policy.custom_branch_policies === true &&
      config.deployment_branch_policy.protected_branches === false &&
      branches.total_count === 1 &&
      branches.branch_policies.length === 1 &&
      branches.branch_policies[0].type === "branch" &&
      branches.branch_policies[0].name === "main",
    "environment-branches",
  );
  const rules = config.protection_rules.filter((rule) => rule.type === "required_reviewers");
  check(
    rules.length === 1 &&
      rules[0].prevent_self_review === true &&
      rules[0].reviewers.some((r) => r.type === "User" && String(r.reviewer.id) === policy.reviewerId),
    "reviewer-config",
  );
  check(
    approvals.some(
      (approval) =>
        approval.state === "approved" &&
        String(approval.user.id) === policy.reviewerId &&
        approval.environments.some((target) => target.id === config.id),
    ),
    "independent-approval",
  );
  check(
    bound(ci) &&
      String(ci.id) === policy.ciRunId &&
      ci.event === "push" &&
      ci.path === ".github/workflows/ci.yml" &&
      ci.status === "completed" &&
      ci.conclusion === "success" &&
      result.total_count === result.jobs.length &&
      result.jobs.every(
        (j) => j.status === "completed" && j.conclusion === "success" && j.head_sha === policy.commit,
      ) &&
      ["build-test", "integration", "provider-acceptance"].every((name) => result.jobs.some((j) => j.name === name)),
    "source-ci",
  );
  check(
    alias.deploymentId === policy.deploymentId &&
      health.ok === true &&
      health.applicationCommit === policy.commit &&
      health.apiProjectRef === project,
    "production-identity",
  );
}

function inspect(rows, review, after) {
  check(rows.length === 1, "inspection-row-count");
  const report = JSON.parse(rows[0]);
  check(
    report.readOnly === true &&
      report.decision === "HOLD" &&
      report.proposalSha256 === review.proposalSha256 &&
      Array.isArray(report.blockers),
    "inspection-format",
  );
  if (after) {
    check(
      report.historyRows === review.expectedEntries && report.capabilities === 30 && !report.blockers.length,
      "postflight",
    );
    return;
  }
  if (report.historyRows === review.expectedEntries && report.blockers.includes("already-recorded"))
    return "inspect-existing";
  check(
    report.historyRows === review.previousEntries && report.threadLocks === 0 && !report.blockers.length,
    "preflight",
  );
  return "new";
}

// Only the manual entry point supplies real dependencies. No automatic retry,
// including when the commit acknowledgement is lost or a later inspection fails.
export async function runProtectedRelease(env, { now, verify, open }) {
  let session,
    status = "HOLD",
    stage = "approval",
    pending = false;
  try {
    const evidence = await prepareEvidence(env.BRAND_POLICY);
    const { policy, candidate } = evidence;
    checkIdentity(env, evidence, now());
    stage = "providers";
    await verify(env, policy);
    checkWindow(policy, now());
    stage = "connect";
    session = await open(env.RELEASE_DATABASE_URL);
    stage = "preflight";
    const state = inspect(await session.query(candidate.preflight), candidate.review, false);
    if (state === "new") {
      // Recheck the live branch, review and deployed target right before taking locks.
      stage = "revalidate";
      await verify(env, policy);
      checkWindow(policy, now());
      stage = "transaction";
      pending = true;
      await session.query(candidate.program);
      stage = "deadline";
      checkWindow(policy, now());
      // Both timestamps were validated as canonical UTC seconds in the reviewed policy.
      const guard =
        "do $window$ begin if clock_timestamp() < timestamptz '" +
        policy.windowStart +
        "' or clock_timestamp() >= timestamptz '" +
        policy.windowEnd +
        "' then raise exception 'BRAND_RELEASE_WINDOW_CLOSED'; end if; end $window$;";
      await session.query(guard);
      checkWindow(policy, now());
      stage = "commit";
      pending = false;
      status = "COMMIT_UNCERTAIN";
      await session.query("commit;");
      status = "COMMITTED_REVIEW_REQUIRED";
    }
    stage = "postflight";
    inspect(await session.query(candidate.postflight), candidate.review, true);
    status = state === "new" ? "COMMITTED_VERIFIED" : "ALREADY_INSTALLED_VERIFIED";
    stage = "complete";
  } catch {
    if (session && pending && !session.closed) {
      try {
        await session.query("rollback;");
      } catch {
        status = "ROLLBACK_UNCONFIRMED";
      }
    }
  } finally {
    if (session) {
      try {
        await session.close();
      } catch {
        stage = "cleanup-unconfirmed";
      }
    }
  }
  return { stage, status, success: stage === "complete" };
}
