# Creator Studio brand memory release review

**Production decision — HOLD.** The schema matches the observed prerequisites. A separate release path, staging checks and production approval remain outstanding. Merging these preparation tools changes no database objects.

## Scope

| Item | Reviewed value |
| --- | --- |
| Application | [#196](https://github.com/YNWAforever/Remix-Adfocate/pull/196), merged as `d34677e97041b74fe8a54b8dc0da3bfc0fe3a3bf` |
| Application verification | [Post-merge CI](https://github.com/YNWAforever/Remix-Adfocate/actions/runs/49063154248) passed. Vercel reported the production alias ready on that commit. |
| Candidate | [20261213001000_studio_brand_profiles.sql](../../supabase/proposals/studio-brand-profiles/20261213001000_studio_brand_profiles.sql) |
| SHA-256 after LF normalization | `4f09df12d14935446d273f1b54d71fc21c3da715dfd1085864ebf5c795512483` |
| Expected database changes | [30 catalog checks](../../supabase/proposals/studio-brand-profiles/manifest.json) for private brand storage, eligible owners, linked threads, cleanup and permissions |

Only the brand proposal is in scope. It gives existing chats a nullable brand reference so they stay in the personal workspace. A successful save can carry up to 20 reviewed message IDs for the repeat-prompt fix. These IDs stay out of the assistant's brand context.

The [protected Phase 3 workflow](../operations/phase3-protected-delta.md) covers assignment XP only. Keep its history baseline, manifest and workflow intact. Do not apply the historical migration directory to the shared database or repair its history. English names and XP are separate releases.

## Inspect the target without writing

From the reviewed checkout, run the following command to print a SQL inspection. It takes no credentials, connection string, arguments or apply switch.

```sh
node scripts/studio-memory/preflight.mjs
```

1. Confirm the Supabase project and environment independently. A copy can have the same metadata as the intended target.
2. Review the generated SQL and run it as one unit on the verified connection. It opens a repeatable-read, read-only transaction, limits the statement and lock waits and ends with rollback. It reads migration metadata and system catalogs. Keep only the returned aggregate report.
3. Stop on any error, a false `readOnly`, an unexpected proposal hash or any entry in `blockers`. A changed history calls for a fresh comparison of the complete ordered records. An existing version, conflicting object or partial installation calls for reconciliation before any retry. Never rerun the raw proposal as a retry.
4. Check `threadLocks` before the planned window. The column and index changes affect `studio_threads`. A zero count is a point-in-time observation. Recheck for contention and establish bounded lock and statement waits for any approved change.

On **13 December 2026 at 12:00 Singapore time**, the read-only inspection returned 21 history records, zero blockers and zero other thread locks. The ordered version, name, statement count and statement checksums matched the earlier observation. The original 17 records were followed by four Instagram changes. All three predecessor routine bodies and their access checks matched. No brand objects were installed. The inspection always reports `HOLD`, even on a match.

## Rehearse and verify recovery locally

Use the [offline dependencies and cached image versions](2026-12-13-studio-brand-memory-readiness.md#running-the-checks). No hosted keys or database URLs are needed.

```sh
npx --no-install vitest run server/test/studio-brand-preflight.test.ts server/test/studio-brand-readiness.test.ts server/test/studio-brands-sql.test.ts
node scripts/studio-memory/rehearse.mjs
```

The rehearsal checks the predecessor schema, rolls back a trial change, checks the same prerequisites again, then commits the proposal locally. It checks that a second installation is flagged, reloads the local API schema and exercises the creator flow. The database container has no network access. The local model stub tests which preferences the assistant receives.

After test data is saved, the runner dumps the fixture and restores it to a second empty database in the same disposable cluster. It compares row counts and SHA-256 hashes of sorted full rows, then checks the restored catalog. Require a zero exit and all three records `restored-offline-copy`, `verified` and `owned-stack-removed`. Any failure leaves release approval on hold.

| Local result | Observed |
| --- | --- |
| Saved work | 25 brand profiles, four threads, two briefs, one private source and seven command receipts |
| Conversation data | Four conversations, ten messages and five saved requests |
| Shares | Zero. Populated share recovery remains unverified. |
| Integrity | All nine tables matched. All 30 permissions and schema checks passed on both databases. |
| Failure cases | A different 21-row history, a disabled cleanup trigger, a browser-callable command, a partial install and a changed preference with unchanged row count were detected. |
| Regression coverage | 333 tests passed across 35 Studio, assistant and privacy files. |

The archive is discarded with the test container. This checks the recovery method on test data. It supplies no production backup, point-in-time restore guarantee, storage file recovery or independent failure domain.

## Gates for a later production decision

- **Staging** — Use an isolated, representative database and staging-only credentials. Verify application and database identities before connecting. Rehearse this single proposal and a restore with representative volumes, saved sources and populated shares. Measure lock time, recovery time and data loss exposure.
- **Creator experience** — Verify an existing personal chat, two brands, an edited preference and a connected assistant turn. Reopen the thread in a fresh session. Verify that the original prompt stays dismissed and the other brand's context stays private. Test pause, removal, export and deletion using disposable accounts.
- **Release control** — Review a protected brand-only execution path against the fresh target report and the pinned proposal. Record the operator, recovery owner, change window, backup reference and accepted recovery objectives privately. Obtain explicit production authorization before any write.
- **Postflight** — Verify exactly one matching new history entry, an unchanged prior ledger, and an exact match between [the catalog query](../../scripts/studio-memory/catalog.sql) and the 30 declared capabilities. Confirm the API sees the schema and check owner-only access. Stop on unexpected permissions, missing data or duplicate requests.

If an error occurs before commit, roll back and recheck the original schema and history. After commit, contain new writes and preserve the current data for reconciliation. Deleting brand rows can cascade into linked threads and briefs. Avoid destructive reversal. Recover into an isolated copy, compare against the last verified state, account for later writes and have the recovery owner review the repair before resuming.
