# Studio campaign plan card

**Status: preview slice.** This adds a lightweight campaign plan to the existing in-conversation preview. It does not add a production route, database migration, feature flag, model call or background action.

## Intent

A confirmed campaign should help the creator decide what to do next without leaving the chat. The plan card turns the campaign's own fields into a short, editable sequence of actions and keeps simple progress beside the campaign chip.

## Proposal

When a conversation has a confirmed campaign and no plan yet, Studio offers a short plan:

- **Review plan** opens an editor with suggested steps derived only from confirmed campaign details.
- **Not now** hides that suggestion for the current campaign version in the current thread. A later campaign change can offer a fresh proposal.
- **Restore suggestion** brings that same offer back while the campaign version is unchanged. A later campaign change clears it.
- A pending campaign-context suggestion takes priority, so the plan proposal waits until the creator has handled the update card.

The starter is deterministic. It uses listed deliverables first and turns known Caption, Shot list, Carousel, Invitation, script and video labels into localized actions. Custom deliverable labels stay editable and are not replaced with invented work. When no deliverables are listed, the starter offers a main-message step, channel planning steps and an optional fact or deadline check. It never copies key-fact values into the plan, invents promotions or adds unlisted deliverables. A plan can hold up to eight steps of up to 140 characters each.

## Editing and confirmation

The creator can edit each step, move it up or down, remove it or add another before choosing **Confirm plan**. **Undo removal** restores only the latest removed step in its previous position while the editor is open and the plan is below its step limit. Another removal replaces that offer. Canceling or confirming the plan clears it. At least one non-empty step is required. Canceling dirty edits asks for confirmation. Nothing is stored until confirmation.

Focus moves to the first step when review opens, follows a moved or newly added step, returns to the plan heading after confirmation or a canceled edit and moves to the composer when the creator dismisses the proposal or removes the plan.
Undo move reverses the latest adjacent move while that step remains in its new position. Editing its wording keeps the offer. Another move, removal, added step, cancellation, or confirmation clears it.

## Active plan and progress

After confirmation, the plan appears as a compact card above the campaign chip in the same conversation.

- The header shows the campaign title and simple completion count.
- **View plan** reveals checkboxes for each step. Checking a step updates the count and is stored in the tab-local preview client.
- **Edit plan** reopens the steps, preserves completion for retained step IDs and requires confirmation.
- **Remove plan** asks before clearing the plan and its checked progress.
- **Undo removal** restores that plan, including checked progress, while no newer plan has been saved. Confirming another plan clears the offer.

The plan is stored per thread in the preview client, so changing tabs or returning to a thread in the same tab load retains it. Refreshing the page resets the preview, matching the existing campaign context sample. Production persistence remains behind the separate protected database release gates.

## Campaign changes

Each confirmed plan keeps the campaign identity and version it was created from. If the creator later saves a different campaign context:

- The existing plan and its checked progress stay visible.
- A notice explains that the plan still uses the earlier campaign details.
- **Review updated plan** opens a fresh suggested draft without replacing the existing plan.
- Canceling keeps the earlier plan. Confirming explicitly replaces it with a new revision tied to the updated campaign.

Removing campaign context leaves an existing plan available in the conversation. Saving or removing a campaign continues to preserve unsent chat text, messages, briefs and notes.

## Next-step suggestions

After the creator completes at least one plan step, the expanded plan shows a next-step suggestion for the first unfinished step. The suggestion keeps the creator in the conversation and includes the active campaign deadline when the plan still matches that campaign.

- **Review request** opens an inline editor prefilled with a draft chat request built only from that step and the deadline. The creator can edit the wording before doing anything with it.
- **Add to chat** appends the edited request to the composer through the existing draft-insertion helper. Existing unsent text is preserved on a new line, the composer receives focus at the end, and **Undo addition** restores the prior draft. If the combined text would exceed the 4,000-character composer limit, the request stays in its editor with an explanation.
- **Not now** hides the suggestion for that next step. Completing another step reveals the new first unfinished step. Unchecking a step that was previously dismissed or used makes its suggestion eligible again.
- **Restore suggestion** brings back that same next step while it remains the first unfinished step. Changing the next step, editing the plan, or removing it clears the offer.
- All steps complete shows a short completion status. A changed or outdated campaign suppresses next-step requests until the creator confirms a refreshed plan.

The generated request asks for missing details to be clarified and makes no claims, promotions or scheduling commitments. In this preview slice, the request is only placed in the composer for review. Sending remains the creator's action.

## Reply-linked step confirmation

When the creator chooses **Add to chat** for a suggested next step, the preview records that unfinished plan step with the composer draft and shows a compact removable chip naming it. The creator can rewrite the request in their own words, and the association stays with the visible chip.

- Sending moves the association to that request. After a final reply is ready, the plan card offers a short confirmation above the active plan.
- The prompt names the linked unfinished step and asks whether it is finished.
- **Mark step done** marks only that step complete, expands the plan, updates the completion count and refreshes the next-step suggestion.
- **Undo completion** reverses the latest completion from either the reply prompt or a plan checkbox while the plan revision is unchanged. Unchecking a step, editing the plan, or removing it clears the offer.
- **Not now** hides the prompt for that reply while leaving the step and its progress unchanged. A later qualifying reply can prompt again.
- **Undo dismiss** restores that same prompt while the reply and unfinished step are unchanged. A later reply, progress edit, plan edit, or plan removal clears it.
- A reply never marks a step complete automatically. The creator can also update the same checkbox in the plan.
- Ordinary chat messages, replies to a request with no tracked step, completed steps, outdated plans, replies still waiting for a choice and incomplete streaming replies show no reply prompt.

Clearing the composer, using **Undo addition** or removing the step-link chip unlinks the draft. The chip stays hidden with the plan card while the narrow brief sheet is open and returns with the draft when the creator goes back to chat.

For restored or older preview replies without tracked draft state, Studio falls back to matching the exact generated request marker and quoted unfinished step. If that marker or quoted wording is missing, the reply stays ordinary chat and does not claim a plan association.

## Brief handoff

When the creator builds a **shooting outline** while an active confirmed plan matches the current campaign context, the new brief includes an editable campaign-plan progress section. It appears after the campaign deliverables and facts and before the standard shot list.

- Completed steps use `✓ Done` / `✓ 已完成`.
- The first unfinished step uses `→ Next` / `→ 下一步`.
- Remaining steps use `○ To do` / `○ 未完成`.
- A fully completed plan shows every step as done. Step wording is carried over without adding claims, promotions or new metrics.

The generated brief is a snapshot. Later plan progress edits do not silently rewrite its text. Every section stays unsaved and editable until the creator explicitly saves the private brief.

On narrow layouts the brief opens as a full-height sheet. The plan and reply-ready cards stay mounted but hidden while that sheet is open so they cannot cover brief actions. Returning to chat shows their current state.

## Boundaries

- The card is supplied only by the isolated Studio review client. Production sessions do not receive the plan client and keep their existing behavior. The campaign-plan brief section appears only in that preview and only when the plan matches the active campaign context.
- All plan steps are creator-reviewable labels. Checking a step records progress only and does not generate content, save a brief, publish, schedule or submit work. Next-step suggestions only prepare editable composer text and never send a message automatically. Reply prompts never mark a step done without an explicit click. The draft step-link chip is local to the preview composer and disappears when the request is sent or unlinked.
- The preview client makes no network calls and keeps no browser storage for plans. Its reply prompt is part of the deterministic sample conversation. Generated brief content remains a local editable snapshot and never saves automatically.
- The feature does not depend on the inactive campaign persistence proposal, and it does not activate it.

## Verification

Focused unit and component tests cover starter rules, validation, editing, reordering, focus, progress, removal, dismissal, next-step request preparation, reply linking, brief formatting and campaign-change recovery. Isolated workspace tests verify the card stays in the same conversation while preserving unsent text, restoring it through Undo addition, keeping the chosen plan step linked through a full natural-language rewrite, clearing that link on undo, updating progress only after the creator confirms a reply, and carrying the current plan into an editable unsaved shooting outline without later silent rewrites. Browser journeys verify English and Traditional Chinese at 320, 375, 768 and 1280 pixels with external requests blocked.
