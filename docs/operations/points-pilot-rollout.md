# Points-only pilot rollout plan

Status: **PREPARATION ONLY — HOLD. No deployment, hosted migration, creator invitation,
pilot enablement, publication, settlement, or payout is authorized by this document.**

This plan replaces the single-creator seven-day exit assumptions for this pilot
only. The existing guarded release, pilot, and observation commands remain
unchanged and cannot be treated as approval for this cohort plan.

## 1. Pilot charter

The brand and workspace are fixed for the whole pilot. The product owner records
the following values in the private change ticket before requesting approval:

| Item | Required value |
| --- | --- |
| Brand / workspace | One existing brand and one workspace ID |
| Pilot mission | One new mission in that workspace; no reuse of a legacy mission |
| Cohort | 5–10 distinct creator IDs in a private roster; never more than 10 admitted |
| Points cap | One positive integer `P` per completed workflow; total exposure is `P × admitted creators` |
| Window | Proposed seven consecutive Hong Kong calendar days, with explicit start/end dates |
| Completion target | At least one fully settled canary journey; owner sets the cohort completion target before go-live |
| Processing target | Existing workspace processing window or an approved pilot-specific value |
| Named roles | Product owner, release executor, independent approver, reviewer/operator, Finance/ledger owner, on-call/containment owner |

Defaults that require explicit confirmation rather than assumption:

- `P`, mission deadline, revision limit, review SLA, and response SLA;
- roster creator IDs and the two-creator first wave;
- processing target and whether the shared workspace setting may be changed;
- all owner names, evidence digest, and expiry.

## 2. Fixed scope and invariants

- **Points only:** mission `cash_reward = 0`; every pilot reward contract and
  pending reward has `cash_amount = 0`, `xp_amount = 0`, and `currency = HKD`.
  Mission `cpm_rate` and `cpm_budget_pool` are zero/null, and the pilot mission
  is not linked to a campaign. No earnings credit, workspace-budget debit,
  withdrawal, payout, or cash settlement is permitted.
- **No autonomous publication:** creators publish manually under the approved
  mission instructions and submit proof through the normal proof flow. No
  social publishing or provider expansion is enabled.
- **One mission, one workspace:** only the approved workspace/mission pair is
  active. Cross-tenant access, another active-workspace mission, and legacy
  submission paths for the pilot mission are stop conditions.
- **Named admission only:** use an application-gated mission
  (`access_type = 'application'`), quota no greater than the roster size and
  never above 10, and accept only creators on the private roster. A small quota
  alone is not an allowlist.
- **No direct writes:** no table edits, balance corrections, migration history
  changes, deadline rewrites, or manual ledger inserts. All transitions use
  existing authorized application routes/RPCs.
- **Historical records stay intact:** anomalies found during reconciliation are
  frozen and reported. Finance/Ops decide whether an acknowledged historical
  issue may remain; nothing is auto-replayed or rewritten.
- **Controlled points issuance only:** points settle only through the existing
  `settle_mission_reward_handoff` path, one reward at a time, with a unique
  idempotency key, after the affected reward and ledger snapshot pass
  reconciliation and a separately scoped settlement approval is recorded.

The current `release:pilot:evaluate` command is not a valid cohort exit gate:
it requires exactly one completed creator and one pending reward, and treats
any financial movement as containment. Do not use it to authorize this pilot or
its expansion. Define and approve a cohort-specific exit decision before
enablement, or record the exit as a manual owner-reviewed roadmap decision.

## 3. Roles and separation of duties

| Role | Responsibility | Required sign-off |
| --- | --- | --- |
| Product owner | Mission, roster, cap, window, creator support, expansion proposal | Scope and exit |
| Release executor | Exact commit/schema/deployment checks and approved commands | Execution only after approval |
| Independent approver | Reviews evidence, target identity, reconciliation, and stop conditions | Deploy, enablement, publish, settlement, recovery |
| Workspace admin / reviewer | Accepts only roster applicants, performs draft/proof reviews | Admission and review actions |
| Finance / ledger owner | Owns pre-day-zero baseline, historical anomaly dispositions, settlement set, daily variance, and evidence | Reconciliation and each points batch |
| On-call / containment owner | Watches queues/errors, executes close/freeze, coordinates restore | Incident containment |
| Creator support owner | Communicates status and collects exception facts without promising payout timing | Support handoff |

One person may not silently approve their own high-risk action where an
independent approver is named. Names and contact rotation must exist before
the go/no-go review.

## 4. Current readiness snapshot

Checked on 2026-12-25 UTC from the working tree:

- Base commit `585950df`; the Phase 3 remediation changes are present in the
  working tree and are not committed or deployed. The manifest check passed
  for the current file set with digest
  `31f7086fb3fbf8ea14781505bf3b48eb903ba6843a94f22ea2732661d8cdbf76`.
- The 71-entry release manifest includes the four forward audit migrations.
  The historical protected 67-entry release packet intentionally rejects this
  manifest; it cannot authorize this release and must not be relaxed.
- `npm run release:provider:plan` is offline, reports `status: HOLD`, and
  explicitly lists production-provider equivalence, actual active-reward
  settlement, external publication, and owner acceptance as not covered.
- Hosted staging is **not run**. No approved staging project, committed source,
  pinned Node 22 runtime, owned provider stack, or restoration evidence is
  available in this environment. A remote `SUPABASE_DB_URL` is present in the
  ambient environment, but its ownership/environment has not been approved;
  it was not used. The local runtime is Node `v26.13.0`, not the provider
  runner's required Node 22.
- Docker access is unavailable to this process (`permission denied` on the
  Docker engine). The local PGlite fixture loads all 101 migrations and is the
  only execution performed here; it is not hosted provider evidence.
- The read-only reconciliation report in
  `docs/operations/points-pilot-reconciliation.sql` passes six fixture cases
  covering a clean roster, a clean cohort created through the real workflow
  RPC, payout/deadline anomalies, roster boundaries, misdirected awards, and a
  real points-only settlement in PGlite. It is ready for the approved target
  operator to run in a read-only transaction; it has not been run against a
  hosted target.

## 5. Stage 0 — payout and deadline reconciliation

### 5.1 Run the read-only report

Against the exact approved target, in a read-only transaction, set
`adfocate.workspace_id`, `adfocate.mission_id`, and `adfocate.roster_ids`
(5–10 comma-separated creator UUIDs). For daily runs also set
`adfocate.since` to the immutable day-zero baseline timestamp, then run
`docs/operations/points-pilot-reconciliation.sql`. Preserve only the JSON
report, opaque IDs, counts, and hashes; never export notes, account handles,
emails, proof URLs, or content.

```sql
begin transaction read only;
set local statement_timeout = '60s';
select
  set_config('adfocate.workspace_id', '<workspace uuid>', true),
  set_config('adfocate.mission_id', '<mission uuid>', true),
  set_config('adfocate.roster_ids', '<uuid>,<uuid>,<uuid>,<uuid>,<uuid>', true),
  set_config('adfocate.since', '<approved baseline ISO timestamp>', true);
-- Run docs/operations/points-pilot-reconciliation.sql in this transaction.
rollback;
```

For a draft mission, the expected pre-enable result is
`READY_FOR_OWNER_REVIEW`, zero findings, zero admitted creators, and valid
points-only settings. Any `HOLD` is a review gate, not an instruction to edit
data.

### 5.2 Mandatory inventory before approval

The report explicitly inventories:

- draft or pre-publication campaign completion bonuses, including missing or
  mismatched bonus ledgers;
- cash-prize ledger mismatches against stored ranks/tiers and any debit made
  while workspace budget enforcement was off;
- `point_balances`, `earnings_balances`, and budget ledger-to-balance variance;
- missing, duplicate, premature, misrouted, or wrong-amount mission-reward
  point entries;
- submitted legacy point awards whose ledger row is missing, duplicated, wrong,
  or present on a non-approved/active-workspace row;
- open workflow/work-item timestamps inherited from UTC midnight instead of
  the last instant of the Hong Kong deadline day, plus derived review,
  response, and publication deadlines that exceed the workflow deadline;
- missized/invalid rosters, non-roster admissions, non-application missions,
  missing contracts, reward contracts that are not points-only, pending rewards
  without a matching `reward_pending` workflow, target-date drift, and
  unexpected cash/budget ledger entries for mission rewards.

Finance/Ops records a disposition for every non-pilot workspace anomaly:
acknowledge as immutable historical fact, block the pilot, or send to a separate
remediation change. Do not rewrite existing deadlines, rankings, awards, or
balances as part of this rollout.

### 5.3 Deadline rule to verify

A date-valued mission deadline `D` means the last instant of that day in
`Asia/Hong_Kong`, i.e. `D+1 00:00 HKT` minus one microsecond. The legacy
UTC-midnight assignment (`D 00:00 UTC`, or an unqualified session-time cast) is
not accepted for a new pilot workflow or work item. Existing open rows are
reported, not modified. Freeze mission deadline and deliverable templates
during the pilot; if they must change, pause and re-run reconciliation first.

## 6. Stage 1 — owned staging checks

Hosted staging is blocked until an approved target and operator are supplied.
The release executor must first verify target ownership, project reference,
exact source commit, deployment status `READY`, migration history alignment,
schema fingerprint, and expected capabilities. A preview deployment or a
different project is not staging evidence.

Required cases (all must pass before any production approval):

1. **Identity and tenant boundary:** roster creators can access only the pilot
   workspace/mission; an outsider cannot join or be accepted; cross-workspace
   reads/writes fail; operator/reviewer roles are scoped; named staff use MFA
   (AAL2) and the target's `STAFF_MFA_REQUIRED` posture is recorded, with an
   owner-approved exception if it is not enabled.
2. **Admission boundary:** application-only mission; exactly 5–10 roster IDs;
   an applicant outside the roster cannot enter; quota cannot be exceeded;
   accepting an application creates one workflow and one points-only contract.
3. **Points-only contract:** `cash_reward = 0`, points equal `P`, reward
   contract cash/XP zero, and no earnings or budget rows change on join,
   review, completion, or cancellation.
4. **Workflow and deadline:** new workflow ends at HKT deadline day end even
   with a non-Hong-Kong DB session timezone; work-item due offsets never
   exceed the workflow deadline; an expired/rejected/closed case cannot admit
   a new creator.
5. **Recovery cases:** interrupted upload resumes/abandons cleanly; a stale
   draft save returns 409 and reloads without losing saved work; a proof
   correction produces a new attempt without legacy resubmission; closing the
   mission stops admissions while preserving in-flight workflows; concurrent
   join/edit or publish/approval cannot change rewards.
6. **Pending reward:** required proof verification and operator completion
   create exactly one pending reward and one workflow event; no points, cash,
   earnings, or budget movement occurs before settlement.
7. **Controlled points settlement:** on disposable staging data only, a
   Finance/operator settlement creates exactly one `point_transactions` row
   for the reward, correct creator/workspace/amount/type, updates the balance
   once, and creates no earnings or budget row. Replay with the same
   idempotency key returns the same result; a different key is rejected;
   unauthorized roles and cross-workspace attempts fail.
8. **Pause and recovery drill:** demonstrate stopping admissions, freezing
   settlement, preserving all workflow/ledger rows, and restoring or
   reconciling from the approved backup reference within the agreed RPO/RTO.

Record each case as passed, failed, or not run with target ID, commit, schema
fingerprint, timestamp, and sanitized evidence hash. A skipped or mock-only case
is not a pass.

## 7. Stage 2 — separate approval gates

No single approval covers all actions. Before each write, record the exact
scope and obtain the applicable owner approval:

1. **Deployment approval:** exact commit, project ref, migration range/evidence
   digest, staging results, backup/restore reference, expiry, and rollback
   owner. This is separate from pilot enablement.
2. **Pilot enablement:** after the guarded release and deployment are verified,
   use the existing pilot inspection and atomic enable phrase only with the
   actual approved evidence digest. Never substitute a direct table update.
3. **Publication and admission:** approve the exact mission specification,
   publication instructions, application-gated admission, and first-wave
   roster. Creator invitations are a separate authorized action.
4. **Points settlement:** for each batch, list pending-reward IDs and expected
   point movement; Finance and the independent approver sign after the
   before-snapshot and reconciliation are clean.
5. **Expansion:** separately approved after the cohort exit review. Silence or
   a successful canary is not expansion authority.

## 8. Stage 3 — controlled rollout

Use a private roster manifest with 5–10 distinct creator IDs and an internal
alias only. Do not put names, emails, or handles in evidence. Because the
product currently has no server-side cohort allowlist table, the application
gate plus manual acceptance is the admission control for this pilot:

1. Author the mission as draft/legacy with `access_type = 'application'`, zero
   cash/CPM, positive capped points, one required deliverable, complete
   publication instructions/proof policy, and no submissions or workflows.
   Save a redacted specification and the private roster.
2. Run Stage 0 reconciliation again after the draft is saved and before
   enablement. Any blocker or unacknowledged review finding stops the launch.
3. After approval, enable the pilot atomically, publish through the normal
   mission-authoring route, and admit no more than two roster creators first.
   Verify one workflow, one contract, one working draft, and zero initial
   point/XP/cash movement for each.
4. Observe the first wave through the first daily reconciliation. Admit the
   remaining approved roster members only after the product owner and on-call
   owner record a clean wave-gate check: zero findings, zero stranded
   workspaces, and healthy queue/error thresholds. Never admit a creator
   outside the roster; never exceed 10 admitted.
5. Run the seven-day observation window (or the owner-approved window) with
   the same mission, roster cap, and rules. Keep all mission/template/reward
   settings frozen.
6. After each `reward_pending` handoff, perform the controlled points
   settlement only when its separate approval is recorded. After settlement,
   immediately capture a same-creator/same-workspace before/after snapshot
   and run the reconciliation report again. Start with one canary settlement;
   only continue the approved batch if the ledger difference is exactly `P`.
7. At the end of the window, the product owner, Finance, and independent
   approver use the evidence bundle to choose **expand**, **hold**, or
   **close**. Keep the pilot contained; expansion is a new decision.

No cash rewards, cash settlement, budget debit, withdrawal, payout, referral
payment, campaign bonus, or autonomous publication is part of any wave.

## 9. Daily reconciliation and alerting

Run the read-only report at least once each Hong Kong calendar day and
immediately after every settlement, admission batch, deployment, or incident:

- **Zero unexplained variance:** every roster creator's point balance equals
  the sum of point transactions; workspace earnings/budget ledgers reconcile;
  expected point movement equals `P × settled rewards`, and no other movement
  occurs.
- **Zero duplicate/misdirected awards:** each settled reward has exactly one
  matching points transaction; each pending/cancelled reward has none; no
  cash/earnings/budget transaction exists for a pilot reward.
- **Zero stranded submissions:** every required work item is either moving
  through a normal state or has an assigned reviewer/SLA; overdue items and
  failed jobs are listed with an owner and next action.
- **Deadline integrity:** no new workflow/work-item HKT-boundary mismatch and
  no derived deadline beyond its workflow deadline.
- **Admission integrity:** admitted set is a subset of the roster, no duplicate
  workflow, no outsider, no over-quota acceptance, and no unexpected mode or
  reward-contract transition.

Finance owns the daily numeric comparison; On-call owns queue/error checks;
the independent approver reviews exceptions. Store only sanitized reports.
Alert thresholds for unexpected 5xx/database errors, queue age, proof failures,
notification dead letters, and unhandled 409s must be agreed before enablement;
a missing or unverified alert source is a hold, not a pass.

## 10. Stop, containment, and recovery

Stop new admissions and freeze settlement immediately on any of:

- any duplicate, misdirected, missing, or wrong points award;
- any unexpected cash/earnings/budget movement, unenforced debit, or balance
  variance;
- a non-roster admission, cross-tenant exposure, auth/MFA incident, unexpected
  mission/template/reward mutation, or migration/deployment mismatch;
- a deadline audit blocker, stranded submission past the agreed SLA, repeated
  unhandled 409/5xx, or unavailable reconciliation/alert/backup evidence;
- any unexplained reconciliation `HOLD` or a failed pause/recovery drill.

Containment sequence:

1. Containment owner records the time, trigger, opaque IDs, and affected
   creator count.
2. Close the mission through the approved close route to stop new entry and
   pause invitations and settlement; do not edit balances, delete events, or
   rewrite deadlines/history. Closing does not freeze in-flight workflow
   mutations, so the on-call owner also uses the approved route/RPC freeze
   procedure and feature boundary.
3. Capture read-only before/after counts, ledger rows/digests, workflow states,
   and proof history. Notify the product owner, Finance, and independent
   approver.
4. Preserve all records and relevant logs. If rollback is needed, use the
   approved application/route rollback; if restoration is needed, restore to
   the approved clean reference and reconcile the restored environment before
   reopening anything.
5. Return to normal operation only after a written root cause, correction
   plan, new evidence, and explicit approval. Do not flip a mission with
   existing workflows back to legacy mode as a shortcut.

## 11. Evidence and exit review

The private evidence bundle must include:

- exact source commit and manifest digest, target project reference, schema
  fingerprint/capabilities, deployment ID/state, and staging case receipts;
- redacted mission specification, roster count (not PII), points cap,
  application-gate proof, and approval phrases/digests;
- pre-day-zero reconciliation JSON/hash, daily reconciliation reports, and
  same-creator before/after snapshots for each settlement;
- queue/error alert evidence and on-call coverage;
- pause/recovery drill timestamp, RPO/RTO measurement, and containment owner;
- Finance, product, and independent approver sign-offs, plus explicit expiry.

Proposed exit criteria before any expansion:

1. Zero duplicate or misdirected awards.
2. Zero unexplained points, earnings, budget, or balance variance.
3. Zero stranded submissions and no unresolved integrity/tenant/security
   incident.
4. A demonstrated pause/close plus restore/recovery drill within the approved
   RPO/RTO.
5. Cohort stayed within one brand, one workspace, 5–10 roster creators, and
   capped points; no cash or autonomous publication occurred.

## 12. Next big production phase to develop

After a clean points-only pilot, the next phase should be **production cohort
operations and cash readiness**, not a broad launch:

1. **Cohort controls and observability:** persistent private roster/cohort
   admission, server-enforced allowlist bypass prevention, cohort-aware
   observation and exit evaluation, alerting for stalled workflows,
   reconciliation jobs, and runbooked support handoff.
2. **Finance-grade ledger operations:** automated read-only reconciliation
   snapshots/diffs, idempotent controlled settlement batches with maker-checker,
   enforced-budget invariants, lock-order testing for concurrent approvals and
   settlements, and exception queues.
3. **Release confidence:** owned provider staging, exact-source CI, backup
   restore/RPO/RTO evidence, and browser/device acceptance for the full creator
   and reviewer journey.
4. **Only then, capped cash beta:** one workspace with an explicitly enforced
   budget, finance-approved payout/settlement scope, and separate legal/
   accounting review. Do not combine it with this points-only pilot.

Each phase needs its own scope, evidence, and approval; none is authorized by
this preparation plan.
