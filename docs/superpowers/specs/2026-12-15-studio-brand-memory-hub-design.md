# Creator Studio Brand Memory Hub design

**Status: PROPOSED · design review only.** The initial Studio brand profiles migration has not reached production. This design builds on that release after it is applied and verified. It does not change the protected migration, release workflow, recovery evidence, or database approval rules.

## Intent

Creators should be able to see and control what the Studio assistant remembers about a brand without leaving the current conversation or learning a new configuration system.

The assistant should still notice durable preferences in normal conversation and offer to remember them. The creator can accept the suggestion, edit its wording, change its category, or ignore it. Confirmed memories belong to the active brand and are used only in that brand's Studio chats.

This turns the current memory toggle and preference list into a visible product surface: **Settings → My brand → Brand memory**, with memory suggestions and a compact hub available directly from the chat.

## Goals

- Show every saved memory for the active brand with its plain-language purpose, provenance, and current status.
- Let creators edit, pause, resume, add, and remove memories without navigating away from the current thread.
- Keep memory writes explicit. A model response or background job cannot save a memory by itself.
- Use only active memories from the current brand in assistant context.
- Preserve the existing brand profile fields and existing chat history.
- Provide a follow-up migration path that keeps older clients working during rollout.

## Non-goals and anti-goals

- No silent learning, hidden profile inference, or automatic memory creation.
- No sharing of memories between brands, creators, workspaces, or mission reviewers.
- No sending memory entries to the mission transfer or public brief flows.
- No change to the initial `studio_brand_profiles` migration after it has been reviewed for release.
- No separate settings page or redirect that removes the creator from the conversation.
- No embeddings, semantic retrieval service, or vector store. The existing cap of 20 memories is small enough for an explicit list.
- No content analytics, displayed memory text in logs, or model training on saved memories.

## What exists today

The current proposal creates `public.studio_brand_profiles` with `id`, `workspace_id`, `creator_id`, `profile jsonb`, and optimistic `revision`.

`profile` currently contains:

- Brand fields for name, business, audience, voice, visual style, platforms, and guidelines.
- `memoryEnabled`, the global switch for using memories in chats.
- `memories`, an array of up to 20 strings with a 240-character limit each.
- `reviewedMessageIds`, an optional list used to retire recent memory suggestions.

The active product behavior is:

| Surface | Current behavior |
| --- | --- |
| Chat suggestion | `memoryCandidate` detects a small set of explicit preference phrases in the creator's latest message. The candidate appears below the reply with Remember and Skip actions. |
| Approval | Remember opens `Settings · My brand` on the Memory tab with the candidate prefilled. Saving writes the full brand profile through `PUT /studio/brands`. |
| Manual management | The Memory tab lists editable strings, a global use-memory switch, an add action, and per-row remove actions. |
| Model context | `brandContext` sends `preferences` to the model only when `memoryEnabled` is true. Existing chats have a bounded history and a context version. |
| Limits and privacy | Maximum 20 entries, 240 characters each. Brand rows are service-role only, have row-level security, and are deleted with their owner. |

This is a good privacy baseline, but the string array has no stable per-memory identity, category, paused state, or provenance. A useful hub needs those properties without making brand-profile saves rewrite every memory.

## Approaches considered

### A. Keep the string array and improve only the dialog

This is the smallest client change and needs no follow-up migration. It cannot distinguish two identical strings, pause an entry without deleting it, or explain where a memory came from. Whole-profile saves also couple memory edits to brand identity form saves. This is too limited for the requested memory experience.

### B. Store structured memory objects inside `profile jsonb`

This adds richer objects without a new table. It keeps one optimistic revision and one write path, but every memory edit rewrites a potentially large profile document. Provenance, status queries, and future usage controls would be encoded inside JSON rather than enforced by constraints. Old and new clients also need projection logic for the nested shape. This is workable for a prototype, but it makes the most active part of memory management the least structured.

### C. Normalize memories into their own table with a compatibility projection

Recommended. Brand identity remains in `studio_brand_profiles`. Each memory gets a stable row, status, category, provenance, and independent revision. The server keeps returning the legacy string array while older clients are still open, then the Hub UI uses the new endpoints. This adds a separate follow-up migration and rollout work, but gives clear ownership, constraints, and a path to remove the old string array safely.

## Chosen experience

### Entry points

The existing **Brand memory · N** chip below an assistant reply remains the in-chat entry point.

- Selecting it opens the Memory Hub as a side sheet over the current conversation on wide screens.
- On phones, the same hub opens as a full-height sheet.
- The current thread stays mounted behind the hub, including its transcript, unsaved brief, undo state, and unsent composer text.
- Closing the hub returns focus to the chip that opened it.
- **Settings · My brand** keeps the Brand profile form. Its Memory tab becomes a short entry to the same hub, so there is one management interface.

The hub always names the active brand and follows the brand selected for the current thread. Memories never mix between named brands or the implicit personal brand.

### Hub layout

```text
[Brain] Brand memory · Island Coffee             [Memory on] [Close]
12 active · 2 paused                                  [Add memory]

Active memories
  Voice
  "Use short, conversational Cantonese captions."
  Suggested in chat · 15 Dec                 [Pause] [Edit] [Remove]

  Boundary
  "Avoid health claims and always disclose paid partnerships."
  Added by you · 12 Dec                      [Pause] [Edit] [Remove]

Paused
  Workflow
  "Put a filming checklist before every draft."
  Paused · Suggested in chat · 10 Dec         [Resume] [Edit] [Remove]
```

This sketch is directional. The implementation uses the existing Studio dialog and form patterns, pink focus treatment, and 44-pixel touch targets.

### Memory card behavior

| Action | Behavior |
| --- | --- |
| Pause | Makes the memory inactive for future model context immediately. The row stays visible under Paused. One click, reversible with Resume. |
| Resume | Makes the memory active again if the global memory switch is on and the brand is below its limit. |
| Edit | Expands an inline text field and category selector. Save validates length and trims whitespace. Cancel leaves the saved value unchanged. |
| Remove | Shows an inline confirmation explaining that future replies stop using the memory and earlier chats stay intact. Confirmed removal hard-deletes the row. |
| Add memory | Opens the same inline editor with empty text and the `Preference` category. The entry is marked Added by you. |

No optimistic success state is shown for a failed mutation. Pending rows disable only their own controls. A failed edit keeps the creator's text available for retry.

### In-chat suggestion flow

The current deterministic `memoryCandidate` detection can remain the first version. It already avoids obvious one-off requests, option picks, questions, and explicit requests to forget.

When a candidate appears:

1. The suggestion shows the proposed memory text and a category such as Voice, Audience, Workflow, Boundary, or Preference. Category inference is a small deterministic mapping with Preference as the fallback.
2. **Remember** expands the suggestion in place. The creator can edit the text or category. The confirmed action calls the memory create endpoint with the source thread and message IDs.
3. **Not now** dismisses this suggestion without saving or changing any brand data.
4. If the text duplicates an existing memory, the suggestion points to that memory instead of creating another row.
5. A successful save shows the active memory and updates the Brand memory count without opening settings or navigating.

The model may suggest a candidate through the existing conversation result later, but it never writes memory directly. Any model-proposed memory must pass through the same explicit creator confirmation and command endpoint.

### Global switch and paused memories

The existing **Use approved preferences in chats** switch stays in the Hub. Turning it off blocks every memory from model context while preserving all rows and their individual statuses. Turning it back on restores only memories whose own status is active.

When the global switch is off, the Hub states that new replies are not using saved memories. The chat chip says **Memory off** instead of showing an active count.

### Empty and unavailable states

- No saved memories: explain that the creator can tell the assistant a lasting preference or add one directly.
- Memory schema not available: keep the current legacy behavior until the follow-up migration and Hub flag are ready.
- Brand profile missing: show the same recovery path used by Studio brand settings.
- Stale update: reload that brand's memory list, preserve the creator's draft, and ask them to review before saving again.
- Offline or server failure: keep the draft, announce the failure in the card, and retry the same idempotent create request when possible.

## Memory information model

Add a follow-up table after the initial brand-profiles release:

| Field | Meaning |
| --- | --- |
| `id uuid` | Stable identifier used by edits, pause/resume, and removal. |
| `workspace_id uuid`, `creator_id uuid` | Ownership boundary copied from the brand row. |
| `brand_id uuid` | References the brand profile row. The implicit personal brand keeps using the creator ID as its profile ID. |
| `text text` | Trimmed memory text, 1 to 240 characters, with no NUL characters. |
| `category text` | One of `voice`, `audience`, `workflow`, `boundary`, or `preference`. |
| `status text` | `active` or `paused`. |
| `source_kind text` | `chat`, `manual`, or `migrated`. |
| `source_thread_id uuid`, `source_message_id uuid` | Optional provenance from an approved chat suggestion. The thread reference clears if that thread is deleted. No message body is copied into provenance fields. |
| `created_at`, `updated_at` | Server timestamps. |
| `revision integer` | Incremented on each edit, pause, or resume for stale-write detection. |

Constraints and indexes:

- Primary key on `id`.
- Composite ownership and brand foreign key with cascade delete from the brand profile.
- Check constraints for text length, nonempty trimmed text, category, status, and positive revision.
- Unique index for case-insensitive trimmed text within a brand to prevent duplicate entries.
- Index ordered by `creator_id`, `workspace_id`, `brand_id`, status, and creation time for the Hub and context loader.
- The existing global limit of 20 memories per brand applies to active and paused rows together. Paused rows are excluded from model context but still occupy the brand allowance.
- Row-level security enabled. Direct access is revoked from `public`, `anon`, and `authenticated`; only `service_role` executes the reviewed functions and reads the table through authenticated server routes.
- Account and brand deletion cascade removes memories. Deleting one memory never deletes or edits chat messages or saved briefs.

The global `memoryEnabled` switch remains part of the brand profile row. `reviewedMessageIds` can remain profile metadata in this phase so suggestion-retirement behavior stays bounded.

## Commands and API boundary

Memory writes use dedicated, narrow operations rather than replacing the entire brand profile.

| Operation | Required behavior |
| --- | --- |
| List memories | Reads one owned brand, ordered by active first and then most recently updated. Returns text, category, status, source metadata, and revision. |
| Create memory | Accepts a client-generated request ID, brand, text, category, and optional source thread/message. The same request ID is idempotent. Locks the brand row, enforces the 20-row limit and duplicate rule, inserts once, and increments the brand revision. |
| Edit memory | Requires the row ID and expected memory revision. A stale revision returns `STALE_MEMORY` without overwriting newer text. |
| Pause or resume | Requires the row ID and expected revision. Pausing is allowed even when the global switch is off. Resuming checks the active limit and global state warning in the UI. |
| Remove memory | Deletes one owned row. Retrying an already-removed row is treated as success for the same client action. |

All functions are security-definer routines with an empty `search_path`, fixed ownership checks, and service-role-only execution. Edits and status changes update the memory revision. Every committed create, edit, status change, or removal increments the brand profile revision so older whole-profile saves cannot silently undo a memory change.

The HTTP routes stay under the existing authenticated Studio boundary:

- `GET /studio/memories?brand=<uuid>` (the query is omitted for the implicit personal brand)
- `POST /studio/memories`
- `PATCH /studio/memories/:memoryId`
- `POST /studio/memories/:memoryId/status`
- `DELETE /studio/memories/:memoryId`

The existing brand profile route remains responsible for brand fields and the global memory switch.

## Assistant context and privacy

`loadStudioContext` resolves the thread's brand, then loads its active memory rows only. It builds `preferences` from active text when `memoryEnabled` is true.

- Paused or deleted memories never enter the model prompt.
- Memories from another brand or creator are never queried or merged.
- The model receives text, not provenance IDs, row revisions, ownership fields, or review metadata.
- The context version includes the global switch and a digest of active memory IDs and revisions. Adding, pausing, removing, or editing a memory changes the version and follows the existing context-change handling.
- Brand phrase protection reads active memories for the current brand so paused phrases stop affecting generated drafts.
- The suggestion path remains proposal-only. The creator's explicit confirmation is the only route to a create command.
- Logs, error codes, and analytics record action outcomes and counts, never memory text.

## Compatibility and rollout

The initial brand-profiles migration remains untouched and must be applied and verified first. The Hub then follows this sequence:

1. **Bridge-capable application release, Hub flag off.** Server code can detect whether the follow-up memory table exists. Before it exists, the current JSON memory path continues. After it exists, the server exposes the new memory routes and returns a legacy `memories: string[]` projection inside `GET /studio/brands` for older browser bundles.
2. **Protected follow-up migration.** Add `studio_brand_memories`, constraints, indexes, and service-role functions. Backfill existing string entries as active `migrated` rows with the Preference category. Keep the brand profile's global switch and identity fields unchanged. Use the same preflight, backup, restore, review, operator, and approval process as other production schema changes.
3. **Compatibility checks.** While the flag is off, confirm old Memory settings still load and save through the server projection. If an older client submits a changed string list through `PUT /studio/brands`, the server reconciles that list inside one database transaction under the brand lock, preserving provenance for unchanged text and treating new text as manual entries.
4. **Enable the Hub.** Turn on the Hub UI for the licensed Studio surface. New suggestions and the Hub use the memory endpoints. The legacy projection remains read-only compatibility output for a bounded release window.
5. **Remove the bridge.** After client telemetry shows no supported legacy memory editor in use, remove string-array reconciliation, stop returning `profile.memories`, simplify the brand parser, and delete the old Memory tab from `StudioBrandSettings`.

The initial migration and follow-up migration are separate review units. The Hub application code can be built and tested with local fixtures while the initial production release waits for a new approved window.

## Failure, recovery, and deletion behavior

- A stale edit or status change fails closed and preserves the creator's draft.
- A creation request ID can be retried safely after a timeout.
- If the database commit succeeds but the response is lost, a refresh shows the saved row; the client never duplicates it silently.
- Pausing is reversible. Removing is confirmed and hard-deletes the memory row.
- Removing a memory leaves earlier conversations and saved briefs unchanged. Future assistant context excludes it.
- Deleting a source thread clears the provenance link while leaving the creator-approved memory text available for management.
- Deleting a brand or account removes its memory rows through the ownership cascades.

## Accessibility and responsive behavior

- The Hub uses a labelled dialog or complementary region with a visible title and brand name.
- Focus moves into the Hub on open, stays within it while modal, and returns to the opener on close.
- Escape closes the Hub only when no inline edit or removal confirmation needs a decision.
- Pause, Resume, Edit, Remove, and Close actions have text or accessible names and 44-pixel touch targets.
- Status changes announce through a polite live region without repeating every keystroke.
- At narrow widths, memory cards stack actions below the text. At wide widths, a compact action row stays aligned to the card edge.
- Horizontal overflow is covered at 320, 375, 768, and 1280 pixels in English and Traditional Chinese.

## Verification plan

### Domain and server tests

- Active-only context selection, global off state, per-memory pause and resume, category ordering, and deterministic prompt order.
- Cross-brand, cross-creator, and cross-workspace isolation for list, edit, pause, resume, remove, and source linkage.
- Limit and duplicate enforcement under concurrent create attempts.
- Stale memory revision returns no overwrite.
- Idempotent create and removal retries.
- Brand, account, and source-thread deletion rules.
- Context-version changes after each memory mutation.
- Legacy projection and reconciliation behavior during rollout.

### Component tests

- Suggest, edit, confirm, and duplicate handling in the current chat.
- Remember writes once. Not now writes nothing.
- Pause and resume rollback cleanly on failure.
- Edit preserves text after a failed or stale save.
- Remove requires confirmation and leaves chats and briefs untouched.
- Global off state hides active usage while preserving the list.
- Focus return, keyboard operation, and live status announcements.

### Browser journeys

- Open the Hub from a reply, edit and pause a memory, return to the same thread, and confirm the composer note and brief draft remain intact.
- Add a manual memory, remove it, and reload to confirm persistence.
- Confirm a suggestion in place and verify the count updates without navigation.
- Switch between two named brands and confirm separate lists and model behavior.
- Run English and Traditional Chinese at 320, 375, 768, and 1280 pixels with layout and focus assertions.

### Release verification

- Read-only preflight and isolated restore for the follow-up migration.
- Local two-database recovery comparison using only generated data.
- Proof that no initial brand-memory migration row, workflow, or evidence changes during Hub development.
- Staging or review-mode checks with the Hub flag off and on.

## Success signals

- Creators can identify why a memory is stored and remove or pause it without opening settings.
- Memory suggestions are confirmed, edited, or dismissed in the same thread without a page transition.
- No model request contains a paused, removed, disabled, or other-brand memory.
- Memory edits survive transient failures and stale-concurrency handling.
- Creators can still use the full Studio chat and brief flow when memory is unavailable.

## Delivery slices after approval

1. Pure memory domain model, Hub UI components, suggestion edit flow, and review fixtures behind a disabled flag.
2. Bridge-capable server routes and context loader with local tests against both legacy and table-backed fixtures.
3. Protected follow-up migration and recovery exercises.
4. Enablement, legacy compatibility verification, and bridge cleanup in a later release.
