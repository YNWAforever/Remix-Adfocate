# Studio campaign plan card

**Status: preview slice.** This adds a lightweight campaign plan to the existing in-conversation preview. It does not add a production route, database migration, feature flag, model call or background action.

## Intent

A confirmed campaign should help the creator decide what to do next without leaving the chat. The plan card turns the campaign's own fields into a short, editable sequence of actions and keeps simple progress beside the campaign chip.

## Proposal

When a conversation has a confirmed campaign and no plan yet, Studio offers a short plan:

- **Review plan** opens an editor with suggested steps derived only from confirmed campaign details.
- **Not now** hides that suggestion for the current campaign version in the current thread. A later campaign change can offer a fresh proposal.
- A pending campaign-context suggestion takes priority, so the plan proposal waits until the creator has handled the update card.

The starter is deterministic. It uses listed deliverables first and turns known Caption, Shot list, Carousel, Invitation, script and video labels into localized actions. Custom deliverable labels stay editable and are not replaced with invented work. When no deliverables are listed, the starter offers a main-message step, channel planning steps and an optional fact or deadline check. It never copies key-fact values into the plan, invents promotions or adds unlisted deliverables. A plan can hold up to eight steps of up to 140 characters each.

## Editing and confirmation

The creator can edit each step, move it up or down, remove it or add another before choosing **Confirm plan**. At least one non-empty step is required. Canceling dirty edits asks for confirmation. Nothing is stored until confirmation.

Focus moves to the first step when review opens, follows a moved or newly added step, returns to the plan heading after confirmation or a canceled edit and moves to the composer when the creator dismisses the proposal or removes the plan.

## Active plan and progress

After confirmation, the plan appears as a compact card above the campaign chip in the same conversation.

- The header shows the campaign title and simple completion count.
- **View plan** reveals checkboxes for each step. Checking a step updates the count and is stored in the tab-local preview client.
- **Edit plan** reopens the steps, preserves completion for retained step IDs and requires confirmation.
- **Remove plan** asks before clearing the plan and its checked progress.

The plan is stored per thread in the preview client, so changing tabs or returning to a thread in the same tab load retains it. Refreshing the page resets the preview, matching the existing campaign context sample. Production persistence remains behind the separate protected database release gates.

## Campaign changes

Each confirmed plan keeps the campaign identity and version it was created from. If the creator later saves a different campaign context:

- The existing plan and its checked progress stay visible.
- A notice explains that the plan still uses the earlier campaign details.
- **Review updated plan** opens a fresh suggested draft without replacing the existing plan.
- Canceling keeps the earlier plan. Confirming explicitly replaces it with a new revision tied to the updated campaign.

Removing campaign context leaves an existing plan available in the conversation. Saving or removing a campaign continues to preserve unsent chat text, messages, briefs and notes.

## Boundaries

- The card is supplied only by the isolated Studio review client. Production sessions do not receive the plan client and keep their existing behavior.
- All plan steps are creator-reviewable labels. Checking a step records progress only and does not generate content, save a brief, publish, schedule or submit work.
- The preview client makes no network calls and keeps no browser storage for plans.
- The feature does not depend on the inactive campaign persistence proposal, and it does not activate it.

## Verification

Focused unit and component tests cover starter rules, validation, editing, reordering, focus, progress, removal, dismissal and campaign-change recovery. An isolated workspace test verifies the card stays in the same conversation while preserving unsent text. Browser journeys verify English and Traditional Chinese at 320, 375, 768 and 1280 pixels with external requests blocked.
