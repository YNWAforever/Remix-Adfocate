# Creator Studio brand memory · post-installation review

**Production decision remains HOLD.** This adds a read-only inspection for the [brand-only release review](2026-12-13-studio-brand-release.md). No step here installs SQL, changes history, or authorizes a release.

## Review sequence

From the reviewed checkout, generate the inspection for the appropriate stage. Both commands take no arguments. They read the pinned proposal and its manifest from disk and print SQL without opening a database connection.

| Stage | Command | Expected metadata |
| --- | --- | --- |
| Before the approved change | `node scripts/studio-memory/preflight.mjs` | Original 21 entries, no conflicting objects, intended predecessor routines and permissions |
| Immediately after that change | `node scripts/studio-memory/postflight.mjs` | Same 21 entries plus just `20261213001000 / studio_brand_profiles`, all 30 declared capabilities, and the additional checks below |

Confirm the target project and environment independently. Review the printed transaction, then run it as one unit on the authorized connection for that stage. It uses repeatable read, read-only mode, bounded waits and rollback. Save only the aggregate result. Do not run postflight against an unmodified target. Missing relations or routines can cause an error before a report is returned.

A matching postflight returns one report with `readOnly: true`, `historyRows: 22`, `capabilities: 30`, an empty `blockers` array and the reviewed SHA-256. The decision is always `HOLD`. The expected counts and version apply to this one change window. Any error, absent report or mismatch requires review. A later legitimate migration also invalidates this comparison.

## How to interpret a mismatch

| Indicator | Review |
| --- | --- |
| `history-changed`, `migration-entry` | Compare the prior ledger with the reviewed baseline. Investigate any missing, extra, renamed or reordered entry. |
| `migration-sql` | Compare the archived SQL with the [proposal](../../supabase/proposals/studio-brand-profiles/20261213001000_studio_brand_profiles.sql). The check joins statement fragments with LF and normalizes CRLF. A missing archive or different serialization needs independent reconciliation. |
| `catalog-mismatch`, `profile-columns`, `personal-default` | Check the full set of observed capabilities, required non-null profile fields, and that existing personal threads cannot silently acquire a named brand by default. |
| `profile-access` | Inspect direct table and column grants to browser roles, including inherited grants. |
| `brand-routines`, `cleanup-condition` | Check for unexpected overloads, changed function bodies or search paths, and the exact deletion condition on the creator status trigger. |
| Other names | The [predecessor checks](../../scripts/studio-memory/prerequisites.sql) still apply. Review the indicated role, schema, key, routine or trigger. |

Stop on a mismatch. Do not replay the proposal, edit migration history to match, drop the new tables, or delete profiles. Deletion can cascade into linked chats. Use the recovery process in the release runbook. Even after a clean comparison, verify the API schema cache, owner-only behavior, personal history and a second brand with an authorized test account.

## Verification on 13 December 2026

- Preflight SQL was byte-for-byte unchanged after normalizing line endings. The live read-only inspection at 14:42 Singapore time reported 21 entries, zero blockers and zero other thread locks. No production postflight ran.
- The automated in-memory test exercises drift in earlier and new entries, archived SQL, privileges, procedure definitions, cleanup behavior and brand defaults. Reproduce it with `npx --no-install vitest run server/test/studio-brand-postflight.test.ts`.
- A separate offline rehearsal tested the generated checks on two independent PostgreSQL 17 clusters on one Docker host. Both rejected a substitute ledger under the real pin. With a session-only test ledger and the corresponding test digest, both passed the simulated installation and rejected altered SQL. No fixture digest is accepted as a command-line option.
- A held reader caused a bounded lock failure with no partial change. The clear run preserved 1,002 existing chats. All 13 selected table counts and content hashes matched across recovery, including two shares linked to their original briefs and mission drafts. All 30 catalog checks passed. The temporary clusters used generated data and a local model stub.

Production still needs a reviewed brand-only execution path that preserves the archive format, a verified recovery point and operator, and explicit authorization. Keep the protected XP workflow and English names work separate.
