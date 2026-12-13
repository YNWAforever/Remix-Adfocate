# Creator Studio brand memory · manual deployment review

**Production remains on hold.** Opening or merging this review does not run the database job. The [workflow](../../.github/workflows/studio-brand-release.yml) has only a manual dispatch trigger. It shares the production database concurrency group with the existing Supabase workflow and accepts neither arbitrary SQL nor a migration range. Keep the existing XP release and English names work separate.

The only candidate is [20261213001000, Studio brand profiles](../../supabase/proposals/studio-brand-profiles/20261213001000_studio_brand_profiles.sql). The [reviewed transaction](2026-12-13-brand-memory-production-review.md) has SHA-256 `be2c46330031b75c5b04ef7a20df7d8a0231708231bae357a67262e0cbb98559`. The command below prints the review record without a connection or an execution option.

```sh
node scripts/studio-memory/release-candidate.mjs
```

## Required before dispatch

1. Protect `main`. The reference check runs without secrets and fails if the ref is unprotected, is outside the expected repository, or is a rerun. The production job checks protection again through GitHub's API.
2. Restrict the GitHub **Production** environment to the one branch named `main`. Enable required reviewers and prevent self-review. The policy must name a configured individual reviewer distinct from the operator. The runner requires an actual approval for this deployment environment on this workflow run. An administrative bypass alone cannot satisfy that check.
3. Review and merge the workflow. Wait for a successful `push` run of `.github/workflows/ci.yml` on the exact new commit, including build, integration and provider acceptance. Verify that Vercel's production alias, its deployment and the API health response all identify the intended release. The approval digest cannot be finalized on a PR branch.
4. Agree on the change window and recovery objectives. Review the private backup, successful restore, rehearsal evidence and any accepted gaps with the recovery owner. Refresh them if too old. Never upload a database archive or private recovery receipt to GitHub.

At preparation time the environment had a main-only branch policy and one required user reviewer with self-review disabled. GitHub reported the branch itself as unprotected. The four configuration names below were absent from the lists of repository and environment settings. No settings were changed.

| Production setting | Purpose |
| --- | --- |
| Secret `SUPABASE_DB_URL` | Only the approved project's direct endpoint or Tokyo session pooler on port 5432, database `postgres`. Percent-encode the credential. The runner enforces certificate and hostname verification with the pinned CA. |
| Secret `VERCEL_TOKEN` | Read access to the deployment and alias for the reviewed project. No AI Gateway credential is used. |
| Variable `SUPABASE_PROJECT_REF` | Exact target reference, independently checked against the fixed project, operator input and serving API. |
| Variable `STUDIO_BRAND_RELEASE_POLICY_JSON` | The reviewed metadata below. It must be configured independently of dispatch inputs. |

The built-in workflow token has read access to contents, actions and deployments. Keep database and Vercel secrets in the protected environment. The release job uses commit-pinned actions, Node 24.22.3 and the digest-pinned PostgreSQL client. It installs no application dependencies.

## Review evidence

Use one flat JSON object in a private file outside the repository. All fields below are required. Do not add credentials, raw URLs or customer data. The release owner must check the references and artifacts independently. The runner validates the metadata, its digest, timing and live provider records. It cannot independently read or authenticate private backup files held outside GitHub.

| Keys | Reviewed values |
| --- | --- |
| `schemaVersion`, `project`, `commit` | Number 1, fixed project reference, full lowercase 40-character merged commit |
| `ciRunId`, `operatorId`, `reviewerId`, `recoveryOwnerId` | Numeric strings for the successful main CI run and the three responsible GitHub users |
| `ticket` | Opaque change reference, up to 80 letters, digits, dots, underscores or hyphens, starting with a letter or digit |
| `backupAt`, `restoreVerifiedAt`, `windowStart`, `windowEnd` | UTC timestamps with seconds and a trailing Z, no fractions. Backup and restore verification must precede the window. The maximum window is one hour, with an exclusive end. |
| `maxDataLossSeconds`, `maxRecoverySeconds`, `measuredRestoreSeconds` | Positive integers. The age of the backup at window end must fit the accepted data loss limit. Round observed restore time up to whole seconds and compare it with the recovery limit. |
| `backupSha256`, `recoveryReceiptSha256`, `rehearsalSha256` | Lowercase 64-character SHA-256 values of the verified backup manifest, recovery receipt and rehearsal receipt |
| `vercelProjectId`, `vercelTeamId`, `deploymentId` | Exact reviewed project, team and production deployment IDs |

From a clean checkout of that exact merged commit, run the offline calculator. Independent reviewers should reproduce the same digest.

```sh
node scripts/studio-memory/release-evidence.mjs < /private/path/to/reviewed-policy.json
```

The calculator binds the repository, workflow bytes, reviewed program and inspection hashes, and normalized policy to a SHA-256 digest. It always returns HOLD. Altering any approved input requires renewed review. Obtain explicit authorization for that digest and target **before** dispatch.

## Execution and containment

After final authorization only, the named operator may select the manual workflow on `main` and supply the exact `project_ref`, `evidence_digest` and `approval` in the form `APPROVE <project_ref> <evidence_digest>`. The named reviewer verifies the inputs and environment before approving the run. The example is a format, never authorization.

The runner checks the checkout, window, providers and [read-only preflight](2026-12-13-studio-brand-release.md). Before taking locks it checks providers again. It sends the fixed transaction once and checks both the runner and database clocks before commit. The [postflight](2026-12-13-studio-brand-postflight.md) must match the complete 22-entry history and all 30 capabilities. A previously recorded candidate takes the read-only verification path.

| Receipt | Operator response |
| --- | --- |
| `HOLD` | Stop and investigate the indicated stage. Recheck live state independently. |
| `ROLLBACK_UNCONFIRMED` or `COMMIT_UNCERTAIN` | Keep affected writes contained and inspect history and schema independently. Do not retry a lost acknowledgement. |
| `COMMITTED_REVIEW_REQUIRED` | The commit was acknowledged but postflight failed. Preserve subsequent creator changes and involve the recovery owner. |
| `COMMITTED_VERIFIED` or `ALREADY_INSTALLED_VERIFIED` | Require a successful job and confirmed cleanup. Verify the API schema cache and owner-only behavior with an authorized test account. |

A missing receipt, cancelled job or `cleanup-unconfirmed` requires investigation. Never overwrite history, delete brand profiles or run a destructive reversal to force a match. A new dispatch requires a new operator decision.

## Local verification boundary

The tests use generated data and simulated provider responses. The offline PostgreSQL 17 exercise used a fixture history and its own checksum on a network-disabled cluster. An unexpected history and an expired transaction both left 21 entries and no brand table. The successful run added one entry. The repeat performed read-only verification, and a subsequent unexpected column grant was detected. No protected workflow dispatch or production database test was performed.
