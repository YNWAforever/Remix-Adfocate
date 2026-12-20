# Studio · Resume the last edited work

Date: 20 December 2026

## Intent

A creator can leave a conversation to start another idea and return to the exact
unsent message or private brief they were editing. The existing latest-chat card
and full history remain available. This first draft works in the same tab and
needs no schema, provider or rollout change.

## Pointer

`studio.lastWork.*` stores one tab-local pointer per workspace, signed-in owner
and brand. The value contains only:

- the thread ID and whether the last draft edit was in `chat` or `brief`;
- the workspace, owner and personal or named brand used to validate the key;
- a timestamp.

Message text, titles, brand profiles, campaign data and brief sections stay in
their existing storage and are never copied into the pointer. Unknown versions,
malformed IDs, wrong scope values and unavailable storage fail closed.

Only a change after the thread mounts records an edit. Opening or restoring an
existing draft is not a new edit. Clearing the active draft retires its pointer.
If another draft still exists in that thread, the pointer falls back to it so
remaining work stays reachable.

## Returning

The welcome screen puts the validated card above the composer. It says
**Unfinished brief / 未完成的簡報** with **Resume brief / 繼續編輯簡報**, or
**Unsent message / 未送出的訊息** with **Continue chat / 繼續對話**. The card
names the older edited thread even when a newer thread was created later.

The owner-scoped thread endpoint is authoritative for access. The loaded
thread's brand must match the pointer scope. A missing, forbidden or malformed
target retires the pointer and falls back to the ordinary latest-chat card.
Transient read failures hide the resume choice without deleting it. A 401
stays behind the existing login boundary and keeps the pointer for the same
tab and owner. A different owner or brand reads a different key and sees no
other scope's drafts.

The resume link carries a validated `resume=chat|brief` hint. Directly reopening
an older thread with a matching, current brief draft and brief pointer also
opens the brief pane. The other pane's draft is kept; switching tabs reveals
its existing text. Sending or accepting the active draft clears only that
pane and may leave the other draft as the next resume target.

## Changed sources and newer saved briefs

A cached brief is bound to its server thread revision. On recovery, each whole
section is checked against current source lineage. Missing, revoked, foreign
or ambiguous linked sources hide that section. Unaffected sections can be
recovered, and the sanitized draft replaces the cache. This prevents a source
revoked elsewhere from revealing its derived text on return.

An older cached brief with a newer saved version is compared before choosing:

1. **Keep my draft / 保留我的草稿** makes the safe cached sections an unsaved
   draft against the current revision, focuses the first section and still
   requires an explicit save.
2. **Use latest saved / 使用最新保存版本** clears the stale cache, leaves the
   newest saved version active and offers another unsent chat draft if present.

The comparison shows both versions and cannot be dismissed without choosing.
It is mounted at the Studio root so the native modal remains visible and keeps
Studio button styling. The cached draft stays intact while the choice is open.
Neither choice overwrites or publishes anything on the server by itself.

## Boundaries

This is same-tab recovery. Closing the tab clears browser storage. Cross-device
continuation, server-side last-activity ordering and notifications remain
separate authenticated pilot work. A real provider is not called. The campaign
plan remains preview-only. Draft recovery restores text and sections, never
campaign selections or plan progress.
