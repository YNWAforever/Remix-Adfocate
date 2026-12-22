import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { brandReleaseReview } from "./release-program.mjs";

export const repo = "YNWAforever/Remix-Adfocate";
export const repoId = "1268271173";
export const project = "mhkoayftiuojxlrkollf";
export const workflow = ".github/workflows/studio-brand-release.yml";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const isId = (value) => typeof value === "string" && /^[1-9]\d{0,19}$/.test(value);
const hash = (value) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const time = (value) =>
  typeof value === "string" &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().replace(".000Z", "Z") === value;
const seconds = (value) => Number.isSafeInteger(value) && value > 0;
const fields = {
  schemaVersion: (v) => v === 1,
  project: (v) => v === project,
  commit: (v) => typeof v === "string" && /^[a-f0-9]{40}$/.test(v),
  ciRunId: isId,
  operatorId: isId,
  reviewerId: isId,
  recoveryOwnerId: isId,
  ticket: (v) => typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(v),
  backupAt: time,
  restoreVerifiedAt: time,
  windowStart: time,
  windowEnd: time,
  maxDataLossSeconds: seconds,
  maxRecoverySeconds: seconds,
  measuredRestoreSeconds: seconds,
  backupSha256: hash,
  recoveryReceiptSha256: hash,
  rehearsalSha256: hash,
  deploymentId: (v) => typeof v === "string" && /^dpl_[A-Za-z0-9]{1,64}$/.test(v),
  vercelProjectId: (v) => typeof v === "string" && /^prj_[A-Za-z0-9]{1,64}$/.test(v),
  vercelTeamId: (v) => typeof v === "string" && /^team_[A-Za-z0-9]{1,64}$/.test(v),
};

export function requireFact(ok, reason) {
  if (!ok) throw new Error(reason);
}

// Only fixed-format metadata goes into the digest. No operator-supplied SQL,
// connection strings, backup files or application data are accepted.
function parsePolicy(raw) {
  requireFact(typeof raw === "string" && raw.length > 0 && raw.length <= 8192, "policy-size");
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("policy-format");
  }
  const names = Object.keys(fields).sort();
  requireFact(
    value &&
      typeof value === "object" &&
      Object.keys(value).length === names.length &&
      names.every((k) => Object.hasOwn(value, k) && fields[k](value[k])),
    "policy-shape",
  );
  requireFact(value.operatorId !== value.reviewerId, "self-review");
  const start = Date.parse(value.windowStart),
    end = Date.parse(value.windowEnd);
  requireFact(
    start < end &&
      end - start <= 3600000 &&
      Date.parse(value.backupAt) <= Date.parse(value.restoreVerifiedAt) &&
      Date.parse(value.restoreVerifiedAt) <= start,
    "policy-time",
  );
  requireFact(
    (end - Date.parse(value.backupAt)) / 1000 <= value.maxDataLossSeconds &&
      value.measuredRestoreSeconds <= value.maxRecoverySeconds,
    "recovery-objectives",
  );
  return Object.freeze(Object.fromEntries(names.map((name) => [name, value[name]])));
}

export async function prepareEvidence(raw) {
  const policy = parsePolicy(raw);
  const candidate = await brandReleaseReview();
  const workflowSha256 = sha256(
    (await readFile(new URL("../../" + workflow, import.meta.url), "utf8")).replace(/\r\n/g, "\n"),
  );
  const digest = sha256(
    JSON.stringify({
      kind: "adfocate-studio-brand-release-v1",
      repo,
      repoId,
      workflowSha256,
      policy,
      review: candidate.review,
    }),
  );
  return Object.freeze({ digest, workflowSha256, policy, candidate });
}

export function checkWindow(policy, now) {
  requireFact(
    Number.isSafeInteger(now) && now >= Date.parse(policy.windowStart) && now < Date.parse(policy.windowEnd),
    "approval-window",
  );
}

export function checkIdentity(env, { digest, policy }, now) {
  requireFact(
    env.GITHUB_ACTIONS === "true" &&
      env.GITHUB_EVENT_NAME === "workflow_dispatch" &&
      env.GITHUB_REPOSITORY === repo &&
      env.GITHUB_REPOSITORY_ID === repoId &&
      env.GITHUB_REF === "refs/heads/main" &&
      env.GITHUB_REF_PROTECTED === "true" &&
      env.GITHUB_SHA === policy.commit &&
      env.GITHUB_WORKFLOW_SHA === policy.commit &&
      env.GITHUB_WORKFLOW_REF === repo + "/" + workflow + "@refs/heads/main" &&
      isId(env.GITHUB_RUN_ID) &&
      env.GITHUB_RUN_ATTEMPT === "1" &&
      env.GITHUB_ACTOR_ID === policy.operatorId,
    "dispatch-identity",
  );
  requireFact(
    env.RELEASE_PROJECT_REF === project &&
      env.REQUESTED_PROJECT === project &&
      env.EVIDENCE_DIGEST === digest &&
      env.RELEASE_APPROVAL === "APPROVE " + project + " " + digest,
    "approval-mismatch",
  );
  checkWindow(policy, now);
}
