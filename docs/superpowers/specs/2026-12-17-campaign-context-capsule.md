# Studio Campaign Context Capsule prototype

**Status: preview prototype.** This slice adds a shared campaign context contract and an in-chat example for Creator Studio. Production storage, account writes, database migrations, and Skill Planner activation are outside this change.

## Intent

A creator should be able to give the studio the campaign goal, audience, channels, deliverables, important facts, and deadline once. Those details stay attached to the current brand and are available while the creator keeps working in the same conversation.

The same bounded contract is available to Buyer OS through its dry-run consumer. Buyer OS uses it for a sourcing campaign, while Creator Studio uses it for a creative campaign.

## Shared contract

`src/lib/planning/campaignContext.ts` defines a scoped campaign context with:

- Creator Studio or Buyer OS scope.
- Stable ID, optimistic revision, and deterministic context version.
- Required campaign name, goal, and audience.
- Up to four channels, six deliverables, and six key facts.
- An optional ISO calendar deadline.

Every field is normalized and bounded before it reaches storage or a planner prompt. The planner projection includes only campaign content. It omits storage ID, revision, timestamp, and context version.

Campaign data is treated as untrusted input in the planner prompt. A Creator Studio campaign cannot be attached to a Buyer OS registry or plan, and the reverse is also rejected.

## Creator Studio preview

The preview adds a compact campaign chip inside the composer on the welcome screen and in active conversations.

- The chip shows the campaign name and up to two channels.
- The editor opens over the current conversation.
- Saving or removing context keeps the thread, unsent chat draft, brief, and notes untouched.
- Dirty forms ask before closing.
- Save and remove operations are revision-checked and idempotent by request ID.
- The sample assistant includes the active brand campaign in replies and planned creative work.
- Removing or replacing the campaign affects later replies. Earlier messages stay unchanged.

The example client is in memory for one tab load. It is available only through the isolated Studio preview. It uses no network requests, browser storage, authentication, or production database writes.

## Suggestions from the conversation

When the latest creator message explicitly names a campaign or launch goal together with audience, channel, deliverable, or deadline details, the preview offers to use those details as campaign context.

- The suggestion appears beside the campaign chip and summarizes only fields copied from the creator's message.
- **Review & edit** opens the existing editor prefilled with those details. Nothing is saved until the creator confirms.
- Existing campaign fields that the suggestion does not mention remain intact during review.
- **Not now** dismisses that suggestion without changing the campaign. A later different suggestion can still appear.
- **Restore suggestion** brings that same suggestion back while it is unchanged. A different suggestion, save, or removal clears the offer.
- Saving or removing a campaign retires the handled suggestion.
- Ordinary creative requests and incomplete fragments produce no suggestion.

The preview parser is deterministic and bounded to 1,200 input characters. It recognizes explicit English and Traditional Chinese launch phrasing, known channels and deliverables, ISO or Chinese numeric dates, and English month-name dates. It does not infer missing details, call a model, or treat a channel name as an audience.

### Changes and one-step undo

For an active campaign, the preview recognizes explicit English and Traditional Chinese corrections to the name, goal, audience, channels, deliverables and deadline. It shows only changes beside the composer. Review opens the complete draft, including a cleared deadline or removal of the final channel. Unmentioned values and custom deliverables remain editable. The parser leaves dates without a year alone. A dismissed or saved message stays handled when the campaign changes again. A later message can propose the same change.

The mounted conversation holds one undo snapshot for its current brand. **Undo last save** or **Undo removal** sits beside the campaign chip and opens the previous values for review. On narrow screens the chip prioritizes the name when Undo is available. Cancel leaves the campaign and snapshot intact. Only **Save campaign** restores the reviewed fields, using a new identity after removal. Undoing the first creation opens the existing removal confirmation with **Keep** focused. Completion consumes the snapshot. A later edit replaces it, switching conversations or brands drops it, and a newer client mutation invalidates it even if the brand is empty again. Existing messages, saved briefs and the unsent chat draft stay untouched.

## Use in creative work

The active campaign feeds the creative workspace after the creator confirms it.

- **Create a shooting outline** starts the private brief with the campaign title, goal, audience, and optional deadline. Each deliverable gets an editable starter in the order it was entered. Campaign facts appear in their own section. The standard shot list fills in when the campaign has no shot-list deliverable.
- Unknown or optional campaign fields stay out of the brief. Every generated section remains editable and unsaved until the creator explicitly saves it.
- The sample caption direction uses the campaign title as its subject. The assistant still shows the bounded campaign summary after its reply.
- Removing or replacing the campaign affects later briefs and replies. Existing saved briefs and earlier replies stay unchanged.

## Buyer OS dry-run

The Buyer OS dry-run now attaches its own sample campaign to the shared shadow planner prompt. Its default scenario describes a Hong Kong coffee creator study, audience comparison, and invitation draft.

The consumer still dispatches no tools, signs no plan, sends no invitation, and writes no application data. Passing a Creator Studio campaign into Buyer OS fails before the provider is called.

## Next production step

Production storage is intentionally absent. A production release will need a server-owned brand and workspace boundary, access policies, revision-safe endpoints, and a cleanup path. Until that release is approved, the UI remains behind the preview-only campaign client and production chat continues to use its existing brand profile fields.
