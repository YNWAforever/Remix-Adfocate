# Creator Studio brand memory · 13 December 2026

**Local checks passed. Production remains on hold.** Creators can keep using their existing chats. The live database still lacks the tables that enable **設定 · 我的品牌** and saved preferences across conversations. No production writes, deployments, release workflow changes or PR actions were part of this rehearsal.

The [Studio design review](2026-12-13-creator-studio-conversation.md) describes the interaction. A creator reviews the suggested wording, can edit it, and chooses whether to save. Pausing a preference keeps the rest of the brand brief available. Removing it stops the assistant receiving it as a saved preference. The original messages remain in their conversation.

## Rehearsal results

The base application was `5c81bf1c2b446130de95a9ff74bf57fd690965b9`. The test used the unchanged [SQL proposal](../../supabase/proposals/studio-brand-profiles/20261213001000_studio_brand_profiles.sql) with normalized SHA-256 `4f09df12d14935446d273f1b54d71fc21c3da715dfd1085864ebf5c795512483`.

| Scenario | Observed result |
| --- | --- |
| Existing creator | A personal conversation opened before the upgrade. An uncommitted upgrade rolled back cleanly. After a fresh local commit, the original thread and request receipt still worked. Retrying did not duplicate the chat. |
| Database contract | All 30 items in the [proposal manifest](../../supabase/proposals/studio-brand-profiles/manifest.json) matched PostgreSQL. An automated in-memory test detected a deliberately introduced read grant. |
| Creator control | Five saved turns exercised two brands. After fresh sign-in, the edited Cantonese preference appeared in a different chat for the same brand. Pause, removal and switching brands excluded the corresponding saved preference from the model input. |
| Privacy | A second creator and a separate workspace could not read the owner's data. Anonymous and signed-in clients could not use the privileged writes directly. Identical brand IDs in separate workspaces stayed isolated. |
| Creator tools | Recent chats, saved briefs and the assistant's history tools stayed scoped to the selected brand. The lists omitted private brief text. |
| Simultaneous saves | One writer won each race. A stale edit returned a conflict. Two attempts to claim the last slot left 20 named brands and room for a personal profile. |
| Account lifecycle | The export included the owner's current memory. Account deletion erased that creator's profiles and threads, denied the prior session and left other creators' profiles intact. |
| Regression suite | 328 tests passed across 34 files, including Studio navigation, chat, proposal confirmation, tools, SQL and privacy. |

The API rehearsal used the application's Hono handlers with real local GoTrue, PostgreSQL, PostgREST and Storage. A local model stub recorded inputs and returned fixed replies. This checks what Studio sends to the assistant. It does not evaluate a hosted model's writing quality or test an end-to-end browser session against the upgraded database.

## Running the checks

From the repository root with dependencies installed, the ordinary test uses in-memory PostgreSQL and requires no Docker services.

```sh
npx --no-install vitest run server/test/studio-brand-readiness.test.ts server/test/studio-brands-sql.test.ts
npx --no-install vitest run server/test/studio server/test/assistant-studio server/test/integrations-privacy src/components/studio src/lib/studio --maxWorkers=2 --minWorkers=1
```

For the API rehearsal use local Linux Docker or Docker Desktop on Windows. The following images must already be cached under `public.ecr.aws/supabase/`. The runner never pulls images.

- `postgres:17.12.0.006`
- `gotrue:v2.199.0`
- `postgrest:v16.7`
- `storage-api:v1.106.5`

```sh
node scripts/studio-memory/rehearse.mjs
```

The command accepts no target or credentials. It creates a fresh database on temporary storage with networking disabled, shares its loopback interface with three containers and exchanges requests over Docker's standard streams. It reads local migrations through `20261113090000` only into that empty database. No project data or live account is required. Check for a zero exit status and the final `verified` and `owned-stack-removed` records. A run identifier is printed before creation so a failed run can be inspected by the Docker label `adfocate.studio-memory=<runId>`.

An earlier CLI-based attempt published two ports on all host interfaces and stopped before creating test users or applying the proposal. The five containers, two test volumes and network were removed. A follow-up check found no remaining resources or listeners on those ports. The committed offline runner publishes no ports.

## Before a production release

A read-only metadata comparison at 04:19 Singapore time found 21 migration records. The first 17 matched the earlier reviewed history and four later records concerned Instagram. The three Studio function bodies used by this proposal matched the offline fixture after line-ending normalization. The expected keys, row security and account cleanup trigger were present. The new brand objects were absent. The local fixture does not reproduce the full production migration history or its data.

The [protected Phase 3 workflow](../operations/phase3-protected-delta.md) only covers the assignment XP change. The history comparison remains **HOLD**. This report grants no release approval.

1. Review a separate brand-only release against fresh target history and verify its dependencies and permissions. Keep the existing Phase 3 workflow intact. Do not replay historical migrations against the shared database.
2. Verify recovery and rehearse against a representative staging copy. The tested rollback covers an uncommitted transaction. Recovery after creators have saved real profiles must preserve those profiles and linked threads.
3. Verify a connected assistant turn in staging, reload the same chat, and check a different brand. Obtain release approval before applying the proposal to production. Keep PR #185 separate.
