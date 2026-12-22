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

## Campaign angle

**Choose a campaign angle** opens a small dialog in the conversation. Studio offers three directions in English or Traditional Chinese based on confirmed campaign fields. The first explores a question the audience might ask. The second suggests a call to action tied to the goal. The third uses a complete short fact when available, otherwise a visual idea for the first channel or deliverable, or an everyday scene for the audience. Long facts are omitted to keep their qualifiers intact.

- Selecting a suggestion fills an editable field. The creator can also start with their own wording. Only **Use this angle** applies it. The normalized text must contain 1–180 characters.
- Opening the chosen angle allows editing or clearing it. Cancel and Escape leave the confirmed choice alone. Focus returns to the angle button.
- The choice is bound to the current plan and campaign version for that thread. The tab-local preview client restores it when the creator switches to another thread and returns in the same tab load. Refreshing resets it with the sample data. Removing the plan or changing the campaign clears it, while progress and checklist edits on the same plan keep it. Another thread never reads this choice.
- It applies to future step requests and new shooting outlines. Existing composer text and brief sections remain editable snapshots. The angle never becomes a brand preference or a verified fact.

## Opening hooks

After an angle is confirmed, **Try an opening hook** opens an editable picker with three short draft opening lines. The angle button stays compact, and the hook control sits beside it while the creator composes or revises direction.

- The question asks what the audience would like to know about the confirmed campaign title.
- The invitation offers a simple save-for-later call to action without adding a promotion, price or promised result.
- The detail opens with a complete confirmed fact when it fits the hook limit. A longer fact is omitted instead of truncated, and the option becomes a general closer look at the confirmed title.

The options are deterministic, localized and draw only on confirmed campaign fields. Choosing a suggested angle puts its matching opening style first. A custom edited angle keeps a neutral order. Selecting a suggestion fills the text field and the creator can write a different line. Only **Use this hook** confirms it. A normalized hook contains 1–72 characters. Editing an existing hook opens its current text; **Cancel** and Escape preserve it, **Clear hook** / **清除開場句** removes it and focus returns to the compact hook button.

The hook belongs to the current plan, campaign version and exact confirmed angle. The tab-local preview client remembers the confirmed direction per thread and restores both choices when the creator returns in the same tab load. Switching to another thread shows only that thread's own direction. Refreshing resets it with the sample data. Changing or clearing the angle, removing the plan or changing the campaign clears the hook. Progress edits and checklist collapses keep both choices. Clearing only the hook keeps the confirmed angle. Neither choice writes a brand preference or becomes a verified fact.

## One direction summary

While only an angle is confirmed, the compact **Try an opening hook** control stays directly visible so choosing a hook remains discoverable. Once both an angle and hook are confirmed, the two edit pills collapse into one compact summary showing the confirmed hook text beside a lightbulb and chevron. This keeps the chat and composer shorter on narrow screens and lets the hook stay readable without a long prefix. The full angle and hook values remain available in the button's tooltip.

- Confirming a hook with the picker moves focus to the summary. The summary exposes `aria-expanded="false"` and an accessible **編輯創作方向** / **Edit creative direction** label.
- Activating the summary expands the existing campaign-angle and opening-hook controls inline directly beneath it. The summary remains visible with `aria-expanded="true"` and its chevron rotates. While collapsed, those edit pills are hidden from focus and from the accessibility tree.
- Editing the hook while expanded keeps the controls open after confirmation. Activating the summary again collapses it while focus stays on the summary button.
- Clearing the hook removes the summary and returns to the angle and hook controls, with focus on the hook trigger. Changing the angle clears the invalid hook and follows the same path.
- Returning to a thread with restored angle and hook data starts collapsed without moving focus. A campaign-version change resets the summary to collapsed. Existing rules still hide direction controls while the request editor or remove-plan confirmation is active.

## Minimize the plan for chat

The active plan header includes a small upward-chevron control with a visible **收起** / **Minimize** label and the full accessible name **收起活動計劃** / **Minimize campaign plan**. It lets the creator fold the confirmed plan down to its title, campaign name and progress count when they want more room for conversation. The full body stays mounted but hidden and removed from the accessibility tree.

- Minimizing hides the checklist toggle, direction summary and edit controls, next-step or request editor, progress actions, remove notice, and plan footer. Focus moves to the downward-chevron **展開活動計劃** / **Expand campaign plan** control in the progress header.
- Activating the downward-chevron **展開** / **Expand** control, named **展開活動計劃** / **Expand campaign plan**, restores the exact prior state. An open request keeps its edited text, an expanded direction summary stays expanded, checklist visibility is preserved, and a chosen unfinished step remains **已選步驟** / **Your pick**.
- Each control moves focus to the other when toggled. The minimize control is hidden while minimized, and the expand control is hidden again after restoring the body.
- A reply-ready confirmation stays visible above the minimized header if a reply finishes while the plan is folded. The creator can still explicitly mark that step done or dismiss the prompt. Progress updates in the visible header, and Undo completion becomes available again when the body is expanded.
- Changing to an outdated campaign automatically expands the body so the update notice cannot remain hidden. Removing the plan resets the folded state.
- Leaving a thread while its plan is minimized and returning in the same tab restores that compact header for the same plan and campaign version without moving focus. Progress toggles keep the preference. Editing the plan, changing its campaign version or removing it clears the preference so a changed plan opens for review.
- Sending from the composer is unaffected by folding or expanding the plan. The request-completion focus fix keeps composer focus on **Add to chat** even when the direction summary remounts after the request editor closes.
- On screens up to 580px wide, the plan header action row uses 42px-minimum controls so undo, steps, minimize and expand remain reliable touch targets alongside the labelled header.

## One campaign control

While a confirmed plan matches the current campaign, the separate campaign chip repeats the same title and crowds the composer, especially on a narrow phone. The chip stays hidden in that state. The campaign title in the plan header, and in the plan editor, becomes the control that opens campaign context. Its accessible name stays **活動背景：…** / **Campaign context: …**.

- Undo, campaign suggestions and load errors remain available beside the composer.
- Closing the campaign dialog returns focus to the plan title.
- If the campaign changes and the plan no longer matches, the chip returns with the updated campaign and the old plan title stays plain text.
- Removing the plan brings the chip back.

While undo is available for the latest campaign save and a matching plan owns the campaign title, **復原上次儲存** / **Undo last save** moves into the plan header. This removes the detached recovery row above the composer. The header keeps the visible label, accessible name and tooltip at every width so the recovery action stays clear on touch screens.

- Expanding or minimizing the plan keeps undo in its header.
- Cancelling the editable recovery returns focus to undo. Saving the recovery clears undo and returns focus to the plan campaign control.
- If the plan becomes outdated or disappears, undo returns to the campaign slot beside the composer. A stale undo disappears without leaving a placeholder.
- Leaving and reopening the thread retires the component-local undo, matching its existing lifetime.

## First and next steps

Confirming the plan immediately shows the first unfinished step and any active deadline, even at zero progress and with the checklist collapsed. A pending reply confirmation takes priority. Removing the campaign or changing its version leaves manual checklist controls available and hides guidance tied to the previous details.

- **Review request** prepares an editable message from the step, deadline and any confirmed angle and opening hook. Opening or closing the checklist keeps that draft intact. Empty requests and requests over 500 characters stay in the editor for correction. The longest supported step, angle, hook and deadline fit together. Chinese keeps the conversational request. The compact English form separates the confirmed direction on its own lines while retaining the campaign-step marker used to link the reply.
- **Add to chat** appends the edited request to the composer through the existing draft-insertion helper. Existing unsent text is preserved on a new line, the composer receives focus at the end, and **Undo addition** restores the prior draft and makes that step available again if it is still current. If the combined text would exceed the 4,000-character composer limit, the request stays in its editor with an explanation.
- **Not now** hides the suggestion for that next step. Completing the suggested step reveals the new first unfinished step. Unchecking a step that was previously dismissed or used makes its suggestion eligible again.
- **Not now** is remembered for that thread, plan and campaign version in the tab-local preview client. Switching to another thread and returning in the same tab load keeps the suggestion hidden and leaves **Restore suggestion** available. Refreshing resets it with the sample data. Choosing another step, editing the plan, completing or unchecking that step, removing the plan or changing the campaign clears the dismissal. Another thread never reads it.
- **Restore suggestion** brings back that same next step while it remains unfinished and matches the campaign. Changing the chosen step, editing the plan, or removing it clears the offer.
- All steps complete shows a short completion status. A changed or outdated campaign suppresses next-step requests until the creator confirms a refreshed plan.

The generated request asks for missing details to be clarified. It keeps machine labels neutral so the confirmed opening line does not accidentally become a separate hooks task in creative-task detection. Studio adds no new claims, promotions or scheduling commitments. In this preview slice, the request is only placed in the composer for review. Sending remains the creator's action. The deterministic sample reply acknowledges the confirmed angle and opening hook, then repeats the confirmed campaign facts and asks for the missing detail. It does not claim to have produced a finished caption, carousel or script.

## Choosing another unfinished step

When more than one plan step is unfinished, the suggested task name is a small button with a downward chevron. Its accessible label names the action and current suggestion. Activating it opens **想先做哪一步？** / **Which step would you like to work on?** with the unfinished steps in plan order. The current suggestion is marked with a check and receives focus. With only one unfinished step, the task remains plain text.

- Choosing an option closes the picker without changing progress, the checklist state or the confirmed angle and hook. Focus moves to **Review request**.
- Choosing a later unfinished step changes the suggestion label to **已選步驟** / **Your pick** and shows that step. Choosing the first unfinished step again clears the explicit selection and returns the **下一步** / **Next up** label.
- **Review request** now prepares the editable request for the chosen step. Its confirmed deadline, angle and opening hook stay intact, so the same direction can be carried into a caption, carousel, video script or another planned task. **Add to chat**, **Undo addition**, **Not now** and **Restore suggestion** apply to that chosen step.
- After sending, the reply confirmation names the chosen step and checks only that step when the creator explicitly marks it done. The explicit choice then clears and the suggestion returns to the first unfinished step in plan order. Checking the chosen step directly has the same effect. Manually unchecking a completed step does not restore an earlier explicit selection. **Undo completion** does.
- **Cancel**, Escape or the close button keeps the current suggestion and returns focus to its task button.

An explicit choice survives **Not now**, **Restore suggestion**, checklist expansion, progress toggles that leave it unfinished and plan edits that keep that unfinished step. It clears when the step is completed, removed or replaced by a new plan, and it is ignored while the campaign no longer matches. Undoing the latest completion restores the chosen step. Where a reply prompt is not showing, the suggestion again shows **已選步驟** / **Your pick** and **Review request** prepares its request. The tab-local preview store remembers the choice per thread and exact plan identity across switching threads, so returning restores **Your pick** without moving focus. Choosing the first unfinished step again clears the explicit choice, and manually unchecking a completed step does not restore an earlier one. This preference makes no network call and is not a completion claim.

## Natural follow-ups in the preview

The deterministic sample assistant can read the remembered direction for that thread when the active plan still matches the current campaign. This lets creators type ordinary follow-ups after choosing an angle and hook, without repeating them or opening the request editor.

- A normal caption request in English or Traditional Chinese uses the confirmed opening hook as its first example opening. The reply lists the confirmed direction and opening hook beneath its examples so the creator can see which choices were applied.
- A script or reel follow-up places the confirmed hook in the first timed beat. A hooks request also uses the confirmed hook as its first suggestion.
- A carousel request in either language returns a short editable outline. The Cover slide uses the confirmed hook, the Context slide names the confirmed audience, the Detail slide presents only a confirmed fact or leaves the missing detail blank, and the Invitation slide points to the confirmed goal. Creative-task detection recognizes the bilingual carousel request, avoids adding unintended caption or script outputs, and can suggest a compatible next format such as turning the carousel into a caption.
- When a creator rewrites a tracked campaign-step request in natural language, the grounded step reply falls back to the remembered angle and hook if the message no longer contains the generated labels. It still repeats only confirmed campaign facts and asks for the missing detail.
- Refining or regenerating the previous reply keeps the confirmed hook as the revised opening. **Stronger opening** uses that chosen hook instead of swapping in a generic sample line. Shorter, natural-tone and question-ending revisions also retain the confirmed hook and list the confirmed direction beneath the revised reply. Refining a carousel keeps the carousel outline, its Context, Detail and Invitation slides and updates only its opening. Without a confirmed hook, **Stronger opening** on a carousel updates the Cover with the generic stronger-opening line rather than converting the reply into a caption. Other revisions without a confirmed direction keep their previous generic caption behavior.
- Removing either choice changes later sample replies. Clearing only the hook leaves the angle visible in the confirmed direction. Changing the campaign, replacing the plan or selecting another angle that invalidates the hook stops the stale values from influencing ordinary replies.
- These are deterministic sample replies. No production model receives this preview memory, and the sample does not invent offers, prices, results or finished campaign commitments.

## Reply-linked step confirmation

When the creator chooses **Add to chat** for a suggested next step, the preview records that unfinished plan step with the composer draft and shows a compact removable chip naming it. The creator can rewrite the request in their own words, and the association stays with the visible chip.

- Sending moves the association to that request. After a final reply is ready, the plan card offers a short confirmation above the active plan.
- The prompt names the linked unfinished step and asks whether it is finished.
- **Mark step done** marks only that step complete, expands the plan, updates the completion count and refreshes the next-step suggestion.
- **Undo completion** reverses the latest completion from either the reply prompt or a plan checkbox while the plan revision is unchanged. If the creator had explicitly chosen that unfinished step, Undo restores that selection, so the suggestion returns to **已選步驟** / **Your pick** rather than only the first unfinished task. When the completion came from a reply prompt, undoing also makes that same prompt available again. Manually unchecking a step, editing the plan, or removing it clears the offer.
- **Not now** hides the prompt for that reply while leaving the step and its progress unchanged. A later qualifying reply can prompt again.
- **Undo dismiss** restores that same prompt while the reply and unfinished step are unchanged. A later reply, progress edit, plan edit, or plan removal clears it.
- A reply never marks a step complete automatically. The creator can also update the same checkbox in the plan.
- Ordinary chat messages, replies to a request with no tracked step, completed steps, outdated plans, replies still waiting for a choice and incomplete streaming replies show no reply prompt.

Clearing the composer, using **Undo addition** or removing the step-link chip unlinks the draft. The chip stays hidden with the plan card while the narrow brief sheet is open and returns with the draft when the creator goes back to chat.

The in-memory preview records the creator's link decision with the sent message. Opening another chat and returning restores the prompt for a rewritten request only if its campaign version, plan, unfinished step and step wording still match. Removing the link keeps the reply unlinked even if the original wording is unchanged. A full refresh clears the sample conversation.

Older preview messages without this decision can match one unambiguous unfinished step by its full quoted label. Nested quotes in custom deliverables stay intact in the first reply and its follow-ups. Incomplete or ambiguous labels never select a step.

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
- Confirmed angle and hook choices use the same tab-local preview client, keyed by thread and bound to the plan identity and campaign version. They are not written to browser storage, a production session or a brand profile.
- The feature does not depend on the inactive campaign persistence proposal, and it does not activate it.

## Verification

Focused unit and component tests cover first-step guidance, choosing another unfinished step, picker focus and cancellation, angle and hook choices and confirmation, version changes, editor limits, hook ordering, complete-fact safeguards, request length, caption/carousel/script routing labels, starter rules, validation, editing, reordering, focus, progress, removal, dismissal, next-step request preparation, reply linking, brief formatting and campaign-change recovery. The tab-local client tests confirm per-thread direction isolation, cloned reads, normalized writes, stale identity rejection and clearing on plan removal or campaign-version change. Isolated workspace tests verify the card stays in the same conversation while preserving unsent text, restoring it through Undo addition, keeping the chosen plan step linked through a full natural-language rewrite, clearing that link on undo, updating progress only after the creator confirms a reply, and carrying the current plan into an editable unsaved shooting outline without later silent rewrites. A remount test confirms confirmed angle and hook choices return on the same thread, hook-only clearing keeps the angle, clearing the angle removes the stored direction, and a fresh prompt appears. Conversation tests verify bilingual carousel detection, mixed caption and carousel requests, follow-up suggestions that omit the current format and a carousel-to-caption next step. Sample reply tests verify that ordinary bilingual caption, script and carousel requests use the remembered hook, a rewritten grounded step falls back to the remembered angle and hook, and a changed campaign ignores the old direction. Revision tests confirm stronger-opening and shorter regenerations preserve the confirmed hook with correct punctuation and do not fall back to the generic sample opening; carousel refinements in both languages keep the outline with an updated Cover and retained middle and Invitation slides, including a generic stronger opening without a confirmed direction. Existing caption revisions without a confirmed direction keep their prior output. Direction summary tests confirm both choices collapse into one button with the hook summary, hook confirmation moves focus to that button, edit pills leave the accessibility tree while collapsed, expanding reveals both controls with the correct `aria-expanded` state, collapsing hides them again, and clearing the hook returns directly to the angle and hook prompts. Minimize tests confirm the header keeps progress, expanded controls and an edited open request disappear from the accessibility tree while folded, focus alternates between minimize and expand, the edited request returns on expansion, and an outdated campaign expands the plan automatically. Browser journeys verify English and Traditional Chinese at 320, 375, 768 and 1280 pixels with external requests blocked. They choose, edit and confirm an angle and hook, verify the collapsed summary receives focus and return to it after leaving the thread for a new chat, switch to another unfinished step, minimize the plan to its progress header and expand it again at every width, add the request, recover both through Undo, send the request, verify the grounded reply names the chosen step and direction, explicitly mark that step done, undo from the reply prompt, send ordinary caption and carousel follow-ups and confirm they use the remembered direction and hook, regenerate the last carousel reply with a stronger opening and confirm it stays a carousel with the chosen hook on its Cover and direction labels retained, then verify the brief snapshot.
