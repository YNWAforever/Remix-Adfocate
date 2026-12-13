# Creator Studio brand memory · production decision

**13 December 2026 · Singapore time · HOLD for production**

**Requested decision** — approve the scope of the brand-only change and preparation of its protected deployment workflow. No production migration has run. Approval of this review does not authorize a database write.

## What creators will see

Existing conversations stay in the personal workspace. Once a separately approved database change is installed and the API sees the schema, **設定 · 我的品牌** can store a personal profile, up to 20 additional brands, and preferences a creator confirms. New conversations can use a selected brand. Pausing or removing a preference preserves the original conversation. The change does not backfill old chats, publish content, issue rewards, or include the English names or XP changes.

## Decision record

| Item | Verified result |
| --- | --- |
| Application | [Merged #199](https://github.com/YNWAforever/Remix-Adfocate/pull/199) at `23821436e840f24e7684857a19429296914e3388`. [Main CI](https://github.com/YNWAforever/Remix-Adfocate/actions/runs/49082783281) passed. The Vercel production alias and API health matched that commit and the intended Supabase project. |
| Database | Remix-Adfocate, PostgreSQL 17.6. The 16:16 read-only preflight matched the original 21 entries and returned zero schema blockers and zero other thread locks. This observation can expire or change. |
| Change | Only [20261213001000 / studio_brand_profiles](../../supabase/proposals/studio-brand-profiles/20261213001000_studio_brand_profiles.sql). Expect one new history entry and a total of 22. |
| Source SHA-256 | `4f09df12d14935446d273f1b54d71fc21c3da715dfd1085864ebf5c795512483` |
| Transaction body SHA-256 | `be2c46330031b75c5b04ef7a20df7d8a0231708231bae357a67262e0cbb98559` |
| Recovery | Fresh read-only backup captured from 15:52 to 15:55. Complete offline archive reads and checksums passed before and after restore. Backup and recovery references are private. |
| Offline restore | The application fingerprint matched across 107 tables and 640 rows. The managed Auth and Storage comparisons covered table counts. The restored copy also matched all 21 migration records. |
| Offline change | The exact candidate body passed rollback, installation, all 30 catalog checks, and a second invocation on a disposable restore. The first install took 497 ms locally. Existing chats stayed personal. Original application data matched before and after the change and retry. |
| Staging | The [two-cluster exercise](2026-12-13-studio-brand-postflight.md) preserved 13 table comparisons and two populated shares. [OpenCode Go testing](2026-12-13-studio-claims-retest.md) used isolated replies and replay. Direct provider authentication and live streaming remain unverified. |

The first upgrade comparison used a different separator for the changed table and reported a mismatch. Repeating on a new restore with identical formatting and an independent SHA-256 comparison confirmed equality, excluding only the new empty table and the new nullable column. The source application fingerprint still matched the backup at 16:16. All disposable restore containers were removed.

The backup covers one logical database and a separate role export without login passwords. It excludes Storage object bytes, hosted service settings, extension binaries, point-in-time recovery and changes after the snapshot. Do not assume zero data loss or use the local duration as a production guarantee.

All 42 focused tests passed. They included a corrupt archive insert, rollback after a late failure, a changed baseline, a retry after saving new branded work, and a retry with changed privileges. TypeScript, lint, module checks and the active manifest check passed.

## How the candidate works

```sh
node scripts/studio-memory/release-candidate.mjs
npx --no-install vitest run server/test/studio-release-candidate.test.ts
```

The review command accepts no target, connection, credentials, SQL or execution flags. It prints a summary and hashes only. The transaction body has no final commit. The hashes identify review materials and cannot authorize execution.

1. The generator verifies the proposal, its manifest and both reviewed inspection programs. It removes the proposal's outer transaction boundaries for one controlled transaction and keeps the full LF-normalized source for the new ledger entry.
2. Under a shared migration advisory lock and bounded table locks, it rechecks the 21-row baseline. The two-second lock timeout, 15-second statement timeout and 30-second idle-transaction timeout limit waits. Creators may see brief delays opening or saving chats.
3. It applies only the pinned schema, records the exact SQL, checks deferred constraints, verifies chat count and personal scope, and validates the post-installation catalog and 22-row history before requesting a transactional API schema refresh.
4. If the version already exists, only a matching archive, expected history, and matching postflight allow a no-op. Any discrepancy stops the attempt.

Standalone preflight and postflight must run on read-only connections with no blockers. Inside the candidate's write transaction, the same metadata queries must report write mode, exactly the transaction-mode flag, and no other blocker. These internal assertions cannot replace the independent checks.

## Before requesting final execution approval

1. **Protected path.** Review the candidate independently. The existing production workflow covers a reviewed source range and an XP-only delta. Neither applies this proposal. Prepare an isolated, manual, main-only path with the production reviewer gate and existing release concurrency group. No new workflow or credentials were installed during preparation.
2. **Target and evidence.** Verify the project binding and database connection inside the protected environment. At review time the GitHub environment had one required reviewer and a main-only policy. No database URL secret or project binding was listed at the repository or production-environment level. Do not send credentials in chat.
3. **Operator decision.** Record a change window, named operator, recovery owner, accepted recovery time and data loss limits, and the verified private recovery reference. Recheck backup freshness, active writes, CI, deployed application, API target and the [read-only preflight](2026-12-13-studio-brand-release.md) immediately before the approved window. Refresh evidence if anything changed.
4. **Approval.** Bind the actual protected workflow revision, target, tests, recovery evidence, scope and expiry into the reviewed evidence digest. Seek explicit final approval for that digest. A general approval of this document is insufficient.
5. **After approval only.** Require the independent reviewer and exact evidence match. Verify [postflight](2026-12-13-studio-brand-postflight.md) immediately after the controlled commit. Confirm the API sees the schema, an old personal chat still opens, and two brands remain isolated.

## If something goes wrong

Before commit, stop and roll back on any lock, timeout, history or catalog mismatch. If commit status is unclear, inspect the actual history and schema before retrying. After commit, contain affected writes and reconcile later creator changes against an isolated recovery copy. **Do not delete profiles or drop the schema as a rollback.** Deleting brand profiles can cascade to linked conversations and briefs. Obtain a separate recovery decision before repairing production.
