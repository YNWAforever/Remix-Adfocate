// Offline reviewer tool. No credentials or production connections.
import { prepareEvidence } from "./release-policy.mjs";

try {
  if (process.argv.length !== 2 || process.stdin.isTTY) throw new Error("stdin-only");
  process.stdin.setEncoding("utf8");
  let raw = "";
  for await (const chunk of process.stdin) {
    raw += chunk;
    if (raw.length > 8192) throw new Error("policy-size");
  }
  const { digest, policy, candidate, workflowSha256 } = await prepareEvidence(raw);
  const receipt = {
    decision: "HOLD",
    releaseApproved: false,
    commit: policy.commit,
    workflowSha256,
    programSha256: candidate.review.programSha256,
    evidenceDigest: digest,
  };
  process.stdout.write(JSON.stringify(receipt, null, 2) + "\n");
} catch {
  process.stderr.write("HOLD: unable to validate Studio release policy and reviewed files.\n");
  process.exitCode = 1;
}
