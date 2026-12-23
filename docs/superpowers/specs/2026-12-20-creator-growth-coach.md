# Creator Growth Coach and provider preparation

Date: 20 December 2026

Status: read-only performance, sponsor readiness, structured active-review
feedback, and the provider-neutral trends and keywords normalizer are merged.
The preview row uses offline sample evidence because no live trend feed is
connected. The guarded mock-only media gateway and editable brief contract for
future Meta Muse work are merged. Growth Coach trust hardening is also merged:
explicit fresh or stale snapshot status and age, accurate multi-work-item revision
headlines, Hong Kong-aware deadline urgency, compact historical feedback, and
accessible loading or unavailable states with explicit retry. The disconnected
bilingual **Next small experiment** preview is merged and records the creator's
manual outcome in tab-local history. The merged preview slices also include a
**Sponsor kit** for editable brand introductions from verified profile, approved
mission and fresh performance facts, plus a confirmed-experiment handoff to the
same chat composer that preserves unsent text. The preview-only **Before you
resubmit** checklist for active reviewer-requested changes is also merged.
Reflection notes, compact completed-experiment history, one-step outcome undo,
the in-thread experiment companion, explicit reflection saving into brand memory
and the editable Sponsor Kit outreach handoff with its draft-only scripted
working copy, the in-thread reviewer checklist and the compact comparison of the
latest three posts with the previous three are merged. This branch carries the
comparison into the editable Growth Experiment suggestions. Official Muse
entitlement, a live adapter, private asset storage and a production review UI
remain unverified or unimplemented. No external provider is enabled or called.

## Product direction

The primary job is to help a creator understand what is working, what to try
next and how to become ready for brand work. Writing a caption or planning a
video remains available after the creator chooses an action. The greeting
shows three short, evidence-backed results:

- Recent content performance.
- Brand mission feedback, prioritizing any active requested changes.
- Sponsor readiness.
- Optional source-qualified trends and keywords when fresh matching evidence exists.

Each row opens an editable natural-language question in the existing composer.
Adding a question keeps any unsent text and supports the existing Undo action.
The answer stays in the same conversation. Scripted preview answers use fixed
sample data and mark that fact in the interface.

## Implemented read-only overview

`GET /api/studio/growth-overview` uses the signed-in creator's user-scoped
Supabase client. RLS binds the returned rows to that creator. It returns no
email, bio, avatar URL, raw source payload, hidden mission requirement or
provider error. No new table, migration, secret, scheduled job or write tool is
part of this slice.

### Performance

Inputs are the creator's `creator_social_accounts` row and the latest successful
snapshot from `creator_social_scan_snapshots`. The snapshot stores recent posts
with `postedAt`, `likeCount` and `commentCount`. The overview:

- Counts only posts where both visible counts are valid and non-negative.
- Sums visible likes and comments for each post and compares the highest post
  with the median of the same sample.
- Requires at least three posts before calling the result a pattern or steady.
  One or two posts are labelled too limited.
- Reports a top post above the median, similar performance, a limited sample or
  unavailable data. Missing counts stay unknown.
- Uses the last successful snapshot when a refresh fails, visibly marks a stale
  headline and explains the age and latest refresh state in the detailed answer.

The snapshot does not provide views, shares, saves, retention, profile visits,
revenue or audience demographics. Those stay absent. The feature does not claim
why a post performed well. It suggests looking at the actual comments and
testing a follow-up. A synced public snapshot is not the same thing as a
first-party Instagram Insights connection.
The snapshot freshness product rule is deterministic over the stored successful
sync time and overview generation time. It is not a live provider check or a
promise about platform crawl cadence. A successful snapshot less than 72 hours
old with `syncStatus = synced` is **Fresh** and says to check again after the
next post or in a few days. `failed`, `rate_limited`, `pending`, `stale`, any
other non-synced refresh state, a snapshot older than 72 hours or a materially
future sync time is **Stale**. Stale headlines receive a visible prefix, and the
answer states the snapshot date and age plus guidance specific to the refresh
state. Failed or stale data asks the creator to sync again before comparing new
posts. Rate-limited data asks them to wait for the limit to reset. Pending data
explains that the refresh is still processing. Missing synced evidence stays
unknown rather than being called fresh or stale.

When the featured snapshot is fresh and contains six posts with distinct dates
and complete like and comment counts, the overview also returns a comparison of
the newest three posts with the preceding three. Posts are ordered by date, not
by the provider's array order. Each group reports the median likes, comments and
combined interactions per post, plus the Hong Kong date range. The medians are
calculated separately, so likes and comments are not added together after taking
each median. Missing dates, duplicate dates, future dates, incomplete counts or
a stale snapshot omit the comparison. The existing top-post summary remains.

The successful scan time, rather than a later account update time, dates the
stored posts. A connected account with no usable posts asks the creator to sync
instead of asking them to connect again.

The performance row gains a **Compare / 比較** control only when that comparison
is available. Expanding it shows the account, one metric at a time, and the two
group medians. **Ask what to try next / 請 Studio 建議下一步** appends an editable
question for the selected metric and keeps any unsent draft. The preview reply
uses the sample comparison and does not treat the creator's other draft text as
instructions. The comparison is descriptive. Newer posts have had less time to
collect reactions, and six posts do not establish why the numbers changed.

### Mission feedback

Inputs are reviewed `mission_submissions` rows with their status, quality rating,
review notes, reviewed time, points and mission title. Only rows with a reviewed
time count. The latest written feedback or approved rating becomes the headline.
Totals separate approved and rejected outcomes. Average ratings include only
approved rows carrying a valid 1–5 rating.

The response presents the actual note and asks the creator to turn it into a
pre-submission checklist. It does not infer a quality theme that the reviewer
did not write.

The same read also inspects up to the 120 most recent `mission_review_rounds`
visible to the signed-in creator. It selects only work item, round number, state,
decision time, creator response deadline, creation time, work-item title and the
creator-visible `mission_review_items` fields: category, requested change text,
required flag and position. Reviewer identity, private requirement identifiers,
raw requirement snapshots, assets and submission URLs are not selected. RLS
continues to scope the rows to the creator and workspace.

For each work item, only its newest round counts. When that round is
`revision_requested`, its items become active requests. A later open or approved
round therefore clears an older request from the overview instead of leaving a
resolved checklist on the home card. Up to six requests and twelve items per
request are kept. Requested text is length-bounded and stripped of control
characters. Unknown categories become `other`, and items are ordered by their
reviewer-supplied position. Real feedback text is never translated or rewritten.

`feedback.state` becomes `revision` while requests are active. With one work
item, the growth row leads with the requested-change count and that work item.
With multiple work items, it reports the total requested changes across the
number of work items so the headline cannot attribute every change to only the
first item. The detailed answer shows the required categories, optional markers
when an item is not required and an explicit statement that only
reviewer-recorded items are listed.

Response deadlines use a Hong Kong calendar date and exact timestamp comparison.
A deadline already passed is **overdue** immediately. A later timestamp today
is **due today**, a later timestamp on the next Hong Kong date is **due
tomorrow**, and later dates show the reply date. Both languages expose these
states in the reviewer-item line. Earlier reviewed feedback is compact history
that retains the prior note and rating summary without repeating a second
**Next step** block after the active-revision action. A failure to read the
review rounds fails the overview closed like the other core reads. This uses
existing tables and adds no migration, write tool or reviewer identity to the
API response.

### Loading and recovery states

Studio renders a compact Growth Coach loading card with an accessible status
message while the owner-scoped query is pending. On failure it keeps the home
composer and other Studio tools available and shows a short unavailable message
plus an explicit **Try again / 重試** button. Retrying disables the button and
announces that it is trying again. A failed request hides previously cached
growth data rather than presenting it as current. Unsent composer text remains
untouched throughout loading, failure and retry. Existing standalone usage that
does not enable the growth query continues to render no extra placeholder.

### Sponsor readiness

The checklist is a coaching view over existing information:

1. A social account has verified ownership.
2. The creator has selected content categories.
3. At least one brand mission has been approved.
4. At least three recent posts have valid visible-interaction data.

Each item is complete or incomplete. The response names the first incomplete
step. It reports no numeric readiness score and never changes eligibility,
mission ranking, application access or brand decisions. The response explicitly
states that brands still decide whom to invite or select.

### Chat availability

The read-only assistant tool `get_my_growth_overview` returns the same bounded
overview to Studio chat. It has no arguments and cannot write. Studio still
offers its existing account tools. Trend and keyword evidence will be added as
separate read-only tools when an approved provider is connected. Existing
planning and tool-loop safeguards apply.

## Growth experiment preview

`src/lib/studio/growthExperiment.ts` derives at most three deterministic small
actions from the current overview and interface language. It never invents a
metric or predicts that an action will cause a result. Suggestions are ordered
by the first current gap or opportunity: active reviewer change, missing social
verification, creator categories, approved mission proof, limited performance
baseline, unavailable connected performance, an applicable written reviewer note,
a fresh six-post comparison, then a standout or steady performance experiment.

When the newest three posts have a higher combined visible-interaction median
than the preceding three, the comparison suggestion asks the creator to publish
one more post in a close format and topic and compare it with the latest-three
median. When the median is lower, it asks the creator to describe one concrete
difference, such as the opening or format, and apply only that change to the next
post. Both directions use the exact latest-three median as the starting point.
The higher-median copy treats the next post as a replication, while the
lower-median copy describes a single controlled change. Both say that six posts
do not establish why the comparison differs.

An equal combined-interaction median does not produce a comparison suggestion,
so the existing standout or steady experiment remains. A stale or incomplete
comparison never produces one. Higher-priority reviewer, sponsor and baseline
gaps still come first, and the three-suggestion cap can omit the generic
standout/steady suggestion when those gaps and a comparison fill all three slots.

Every suggestion includes an editable action of at most 280 characters, what the
creator will compare, the current starting value, check-back guidance and why the
overview supports it. A reviewer-change suggestion quotes only the recorded
reviewer text and treats the response deadline as process guidance. Performance
suggestions compare visible likes and comments with the account's own recent
median and explicitly say that a higher or lower result does not prove the action
caused the change. New creators without a usable profile are offered a small
verification or baseline step instead of an ungrounded performance claim.

`GrowthExperimentCapsule` sits beneath the existing growth rows inside the same
snapshot card and stays collapsed as one line until requested. Expanding it shows
the direction choices. Choosing another direction updates the editable action.
The creator can edit the action and must press **Confirm experiment / 確認實驗**
before anything is stored. Cancelling or leaving the preview keeps the unsent chat
composer unchanged.

The disconnected Studio review client supplies `createReviewGrowthExperimentClient`.
It stores one active experiment per preview brand and up to five completed records
in tab-local memory. A fresh document resets it. Confirmation uses an idempotency
request ID so an unchanged retry returns the same active record, while a changed
retry or a second active experiment conflicts. After confirmation the card shows
the action, comparison measure, starting point and check guidance. **Ask Studio
for help / 請 Studio 幫我** appends a structured editable request to the existing
composer without sending it. The handoff preserves any unsent draft and its Undo
action, keeps the same confirmed experiment available, and collapses the card
only when insertion succeeds. A pending create command or the 4,000-character
composer limit leaves the card open and the draft unchanged. Repeating the same
handoff while its text is already present does not add a duplicate. **Record
result** remains a separate action. It asks the creator to choose **Better**,
**About the same** or **Not sure** manually and offers an optional reflection
note capped at 180 characters. The note is normalized as plain text, stored with
the completed record and shown beneath the latest result. Up to four older
completed records appear in a compact **Past experiments / 過去實驗** list with
outcome, Hong Kong completion date, title and any reflection.

The latest completed record also offers **Undo result / 復原結果** while no newer
experiment is active. One undo restores that record to active tracking, clears its
outcome, completion time and reflection and removes it from history. A failed undo
leaves the recorded result in history so the creator can retry. After a successful
undo, recording the outcome again creates a fresh completion. Undo is limited to
the latest completed outcome and does not edit older history entries.

When a memory client is supplied, the latest saved reflection also offers **Save
to brand memory / 記住這個發現**. Saving is explicit and uses the existing
`MemoryHubClient.create` contract with category selection through
`memoryCategoryFor`, `sourceKind: "manual"` and a request ID bound to the
experiment and reflection text so a retry reuses the same request. In the preview
this adds an entry to the existing tab-local Memory Hub, which future preview
replies may read through the active brand memories. The UI distinguishes a saved
entry, an entry already present, full memory and a failed save. A failed save
leaves the reflection and recorded result intact for retry, while a full store
asks the creator to tidy Memory Hub first. **Undo result** removes the reflection
from the experiment record but does not delete a memory that was separately
saved. This slice adds no memory schema change, new source kind or production
write path.

In preview chat threads, an active experiment also appears as a compact collapsed
companion inside the composer above the message field. It renders only while the
current brand has an active experiment or after an outcome is recorded in that
mounted thread, so opening an unrelated thread without an active experiment leaves
the composer unchanged. Expanding shows the same confirmed action, comparison
measure, starting point and check guidance. Experiment-picker suggestions and past
history remain in the Growth Coach home instead of appearing in the thread. **Ask
Studio for help / 請 Studio 幫我** inserts the experiment prompt into the thread
composer using the existing draft-preserving addition and **Undo addition /
復原加入** flow. An overflow or busy command keeps the companion open and the
draft unchanged. **Record result** with its reflection and **Undo result** work
in place, restoring active tracking without leaving the thread. On mobile the
companion hides behind the brief sheet alongside the existing plan controls. The
growth overview query re-enables on preview threads only when the preview
`growthExperiment` capability exists; production thread behavior and network
calls are unchanged.

In the preview only, an explicit send of the generated handoff marker produces a
deterministic reply grounded in the confirmed active experiment for that brand.
It repeats the creator-edited action, comparison measure, starting point and check
guidance. Extra composer text is never treated as instructions, and the reply adds
no promotion, price, unconfirmed result or causal claim.

This is an interaction prototype. Outcomes and reflections are creator-reported, not measured from
a synced post or mission review. It has no production persistence, route, migration,
scheduler, write tool or provider call. Production Studio has no growth-experiment
client, so the capsule is absent there. A durable release still needs owner-scoped
storage, revision and replay protection, cross-device recovery, explicit publication
evidence, and careful causal language before automatic outcome comparisons.

## Revision checklist preview

The merged Growth Coach answer already uses structured active review requests.
The preview projects the same bounded `feedback.revisions` data into
`RevisionChecklistCapsule`, another collapsed row in the Growth Coach footer that
appears only when at least one reviewer-requested change exists.

- Changes are grouped by work item and round, ordered by reviewer position and
  localized only when they match the fixed preview strings. Real reviewer text
  stays unchanged.
- Each row shows the exact change and **Required / 必須** or **Optional / 可選**.
  The group shows the Hong Kong response date when one exists, including overdue
  and due-today wording.
- Checking a row updates the progress count. Preview state is held per brand in
  tab-local memory and filtered to the current active item IDs, so a new review
  round does not inherit old checks. A fresh document resets it. Unchecking is
  always available.
- Checking is a personal reminder in the preview. It does not resubmit work,
  change mission state, alter rewards or imply reviewer approval.
- Each row offers **Ask Studio for help / 請 Studio 幫我**. It appends an editable
  request for that one change to the existing composer, preserving unsent text
  and Undo, and collapses only when insertion succeeds. The request asks Studio
  for missing details, limits work to the selected change and forbids invented
  promotions, prices, qualifications or results.
- In the preview only, sending that generated request produces a deterministic
  reply that quotes the matching sample review change and asks for the platform,
  current draft text and one confirmed detail needed for creative help. Extra
  composer text is never treated as instructions. The reply says the creator must
  check the item and resubmit in Missions themselves.

In preview chat threads launched from a checklist handoff, the same checklist
also appears as a compact collapsed companion inside the composer. It renders
only when the thread's stored initial prompt carries the review checklist handoff
marker, so opening an unrelated thread leaves its composer unchanged. Checking an
item updates the same per-brand preview state used by the Growth Coach home row.
**Ask Studio for help / 請 Studio 幫我** inserts the selected change into the current
thread composer using the shared draft-preserving addition and **Undo addition /
復原加入** flow. On mobile the companion hides behind the brief sheet alongside
the existing plan controls. The in-thread component is injected through
`StudioReviewClient.revisionChecklistThread`, so `StudioWorkspace` has no static
preview component import. Preview thread growth data is enabled only when a
preview thread companion capability exists; production behavior is unchanged.

Production Studio supplies no `revisionChecklist` or
`revisionChecklistThread` capability, so both rows are absent. The preview client
and deterministic reply markers are excluded from the production bundle. This
slice adds no route, migration, storage, write tool, provider call or real
submission path. Durable checklist storage still needs owner-scoped access,
review-round revision matching, replay safety and staging validation.

## Sponsor Kit preview

`src/lib/studio/sponsorKit.ts` creates an editable brand introduction from four
evidence groups in the owner-scoped overview. Only ready facts enter the draft.

- **Verified social account** contributes the verified handle and platform when
  available, or a generic verified-account statement when no current handle is
  attached. An unverified handle is omitted completely.
- **Creator categories** contribute the creator's own normalized, deduplicated
  category names. The overview now exposes up to twelve cleaned category labels
  to the signed-in creator for this purpose. They remain user-authored text and
  are not translated or expanded.
- **Approved brand missions** contribute only the count of approved missions and
  the average valid approved quality rating when available. Private reviewer
  notes, rejected submissions, mission requirements and reviewer identities are
  excluded.
- **Recent visible performance** contributes the fresh sample size, median visible
  likes-plus-comments value and highest visible-interaction count. Failed,
  pending, rate-limited, stale, future-skewed or otherwise stale snapshots are
  marked **Update** and their figures are omitted. Samples below three complete
  posts are marked **To add** and their comparisons are omitted.

Every kit includes a four-row evidence list with **Ready / 已齊備**, **To add /
待補** or **Update / 需更新** status and the exact fact or gap. The introduction
cites only visible likes and comments, never reach, saves, views, revenue or
funnel results. It states that brands still decide invitations and sponsorship
and that the kit does not guarantee selection. A creator with no ready facts gets
an honest profile-building draft instead of invented experience.

`SponsorKitCapsule` is another collapsed row inside the preview Growth Coach card.
Expanding it shows the editable introduction capped at 1,200 characters, ready
and missing evidence, and a draft-only warning whenever any evidence needs work.
The creator can edit the wording, copy the trimmed text to the clipboard, download
it as `creator-sponsor-introduction.txt` through a local data URL, or reset the
draft to the grounded suggestion. Copy failure is announced without discarding
edits. Editing changes only local text. No message is sent, no public link is
created and no brand or mission record is changed.

`sponsorOutreachPrompt` builds a bilingual editable request from the current
trimmed introduction and up to six deduplicated evidence-gap labels. **Draft
outreach in Studio / 請 Studio 幫我寫合作邀請** appends that request to the existing
composer without sending, preserves any unsent draft and its Undo action, and
collapses the kit only when insertion succeeds. A rejected insertion keeps the
panel open and the edited introduction intact. The request asks for the target
brand and collaboration goal before adding details, limits the message to the
current introduction, forbids invented rates, budgets, audience size, performance
results or guarantees, and states explicitly that unresolved evidence gaps are
not complete.

In the preview only, an explicit send of the generated outreach marker produces
a deterministic working-copy reply based on the fixed sample overview's Sponsor
Kit. It includes a `[brand name]` placeholder, the evidence-bounded sample
introduction, a request for the brand's brief and budget range, and the
outstanding evidence labels. It states that the result is a draft the creator
reviews and sends personally and that the brand still decides whether to reply or
collaborate. Extra composer text is never treated as instructions. The scripted
reply uses the fixed sample overview rather than interpreting arbitrary edits to
the introduction; the prompt itself still carries the creator's current edited
text for a real provider. The preview planner also skips explicit experiment,
checklist and Sponsor outreach handoff markers, so quoted mission, task or caption
words in creator content cannot open an unrelated multi-step plan before the
direct reply. No message is sent, no external outreach is performed and no
unverified handle or invented commercial term is added.

The disconnected review context supplies `sponsorKit: true`. Production supplies
no such capability, so both preview footer rows remain absent there. This slice
adds no production storage, route, migration, scheduler, write tool or provider
call. Before enabling the kit broadly, validate its copy with creators and brand
review, add appropriate analytics and export accessibility, and confirm the new
category labels are safe in populated staging.
## Trends and keyword provider contract

An approved trend or keyword source supplies normalized observations. Platform
posts are not a trend feed. Search volume is not mention count. Each observation
must carry:

- `kind`: `topic`, `keyword` or `question`.
- `label`: the topic, search phrase or recurring question in the audience's
  language.
- `locale`, `region`, `windowStart`, `windowEnd` and `observedAt`.
- `source`: provider name, dataset or query reference and source URL when public.
- `measure`: the source's own metric and unit. Keep absolute search volume,
  relative interest, rank and sample mention count distinct.
- `sampleSize` when available and the provider's limitations.
- An optional source-provided trend direction. Do not infer one from a single
  snapshot.

Provider output is untrusted data. It is size-bounded, schema-checked and never
executes instructions from labels or descriptions. The read-only Studio MCP
runtime can host such a provider after its URL, allowlist, consent and timeout
are reviewed. Its current limits are at most five servers, ten tools per server,
15 seconds per call and 512 KiB per response. A provider that needs batch jobs or
larger payloads needs a server-side cache, which is separate release work.

Personalization compares signals with the creator's stated categories, language,
confirmed past results and current goal. A relevant-sounding topic is still a
proposal. Display source, region, time window and freshness. If coverage or
sample size is weak, say so. Never fill gaps with generic worldwide hashtags or
unverified search volumes.

Initial provider candidates must support Hong Kong and the relevant Chinese and
English queries with acceptable licensing and quota. The repository's
`local_trends` entries are offline evaluation fixtures and supply no live
market data. Before enabling a real feed, run schema, stale-data, prompt
injection, duplicate and coverage tests against the normalized contract.

### Implemented offline normalization and preview slice

`src/lib/studio/growthSignals.ts` accepts untrusted provider-shaped observations
and returns a bounded `CreatorGrowthSignals` value. One normalized item contains
`kind`, `label`, `locale`, `region`, window start/end and observation time,
source provider/dataset/query and optional public HTTPS URL, metric name/value/unit,
optional source-provided direction, sample size, limitation and a stale flag.
It also accepts bounded `topics` tags for matching against the creator's stated
interests. Matching is exact after case and whitespace normalization. This slice
does not infer relevance, translate provider labels or add a taxonomy model.

The first normalized units are deliberately narrow so unlike metrics cannot be
mixed. `search_volume` uses integer `queries`, `mention_count` uses integer
`mentions`, `rank` uses integer `position` and `relative_interest` uses a 0–100
`index`. Unknown names or mismatched units discard the observation. Missing or
unrecognised direction stays `null`. The normalizer also rejects inverted or
unbounded windows, observations materially in the future, invalid sample sizes
and missing source/interest metadata. Observations older than seven days are
flagged stale. Text is length-bounded and stripped of control and format
characters. Public source URLs must be HTTPS without credentials, and query
strings and fragments are removed.

At most 100 observations are inspected and at most three matches are kept
for each requested locale, region and interest set. Provider order is preserved
because values such as a mention count, search volume and rank are not
comparable. Observations older than seven days remain flagged stale, and the UI renders only fresh `zh-HK` evidence for Traditional Chinese
and `en-HK` evidence for English. Each answer keeps the source dataset/query,
Hong Kong-local observation window, sample size when supplied, limitation and
unit. Mention counts are explicitly distinguished from search volume and a UI
measurement without a source direction shows none.

The production overview loader does not pass observations and always returns
`signals: { state: "unavailable" }`. The fourth **Trends & keywords / 趨勢與關鍵字**
row is therefore hidden in production until an approved server-side source is
connected. The disconnected Studio preview uses `SAMPLE_GROWTH_SIGNALS` with
clearly illustrative values for a sample Hong Kong coffee creator. Those six
bilingual observations are labelled offline sample data in the card headline,
scripted answer, every item's limitation and the preview banner. They are not a
trend feed, search result, survey or claim about real market demand.

This slice does not add an external call, scheduler, cache, database table,
secret, write tool or production feature flag. Connecting a live source still
requires the provider review, licensing, freshness, quota and staging checks in
the following contract.

## Meta Muse media provider contract

[Official Meta documentation](https://ai.meta.com/blog/introducing-muse-meta-model-api-and-muse-code/)
describes Muse as generating images and videos and editing video through the Meta Model API.
A [community MCP wrapper](https://github.com/useapi/muse-mcp) also exists.
Official API access is preferred when it is available to Adfocate and approved
for the use case. Neither route is connected here. The workspace has no
confirmed Muse entitlement or dedicated credential. A third-party wrapper also
depends on its own account and service terms.

The existing Studio MCP runtime is deliberately read-only: its policy rejects
servers whose `readOnly` flag is not true. It returns bounded text to a model
inside a 15-second call. Generative media instead creates persistent binary
assets with longer jobs and possible usage costs. Do not route it through the
current read-only tool runner or give the chat model an unbounded media client.

The guarded media gateway accepts an editable brief:

- Explicit action: generate image, generate video or edit video.
- Prompt or edit instructions, language, aspect ratio and duration where relevant.
- Creator-owned or licensed reference assets with recorded rights claims.
- Confirmed brand, campaign or style guidance needed for this request.
- AI-generation provenance and any disclosure requirements.
- Idempotency key, creator/workspace scope and an approved cost or credit ceiling.

The gateway returns an asynchronous job ID rather than media bytes in chat.
Status moves through queued, running, succeeded, failed, cancelled or unknown.
Success stores bounded asset metadata and a private storage reference with
checksum, provider job reference, model, dimensions/duration and usage. The
creator must confirm generation before dispatch. Retry reuses the idempotency key
and reconciles an unknown outcome instead of billing twice. Cancellation and
provider loss have explicit states. A failed job keeps the creator's prompt and
brand materials.

Generated images and videos enter a private review surface. The creator can
accept, edit again or discard. Saving a result to a private brief is separate
from publishing, submitting to a mission or issuing a public link. Existing
mission disclosure rules still apply. Provider output is untrusted, URLs are
not rendered directly from tool text, and no generated asset is passed to a
social publisher without the existing approval path.

### Implemented mock-only media gateway foundation

`src/lib/studio/mediaBrief.ts` normalizes untrusted drafts into an editable
`MediaBrief`. It supports three explicit actions: `generate_image`,
`generate_video` and `edit_video`. Prompts and confirmed guidance are bounded
and stripped of control characters. Image output uses only `1:1`, `4:5`, `16:9`
or `9:16` and has no duration. Generated video uses `1:1`, `16:9` or `9:16`
with an integer 1–60 second duration. Video editing accepts an optional duration
in that range and requires exactly one creator-visible `edit_source` video.
Generated media cannot declare an edit source.

Up to four unique reference assets may be supplied. Each must use a
`private://` storage reference, record `creator_owned` or `licensed`, and carry a
non-empty rights reference. Public URLs, duplicate IDs and missing rights claims
are rejected. Only `confirmedGuidance` is read for brand, campaign and style.
Unknown draft fields are ignored so unconfirmed guidance cannot enter a dispatch.
`ai_generated` provenance is always included. Requested paid-partnership or
simulated-scene disclosures are retained in a fixed order. Idempotency keys use
a bounded ASCII identifier format and the credit ceiling is an integer from 1 to
10,000.

`server/lib/studio/mediaGateway.ts` defines the provider and store interfaces
plus `MediaJobGateway`. It is server-side infrastructure with an in-memory store
for mock tests only. It is not composed into any route, chat tool, worker or
production application. A future durable store and approved Muse adapter must
implement the same ports before enrollment.

The gateway lifecycle is:

- `prepare` normalizes the draft and issues a scope-bound, single-use confirmation
  token with a configurable ten-minute default expiry. It makes no provider call.
- `confirm` requires that token and scope. It asks the provider for a quote, rejects
  quotes above `maxCredits`, and atomically reserves the idempotency key before
  calling `submit`. Concurrent identical confirmations reuse one reservation.
  Reusing a key with a changed normalized brief fails with `idempotency_conflict`.
- A provider submission, refresh or cancellation response is treated as untrusted
  data. Only `queued`, `running`, `succeeded`, `failed`, `cancelled` and `unknown`
  are accepted. Provider errors become bounded gateway codes; raw errors never
  enter the job view.
- An ambiguous submission or refresh becomes `unknown` while preserving the brief
  and any provider job reference. Repeating the same confirmation or calling
  `refresh` reconciles that reference and never submits a second billed job. A
  definitive submission failure becomes `failed`, keeps the prompt and brand
  materials, and is returned unchanged on an identical idempotency key.
- `cancel` returns terminal jobs unchanged and records an uncertain provider
  cancellation as `unknown`. A refreshed or cancelled job may not silently become
  a success with malformed metadata.
- Success requires bounded private asset metadata: an asset ID, expected image or
  video kind, `private://` storage reference, SHA-256 checksum, allowed MIME type,
  byte size, dimensions, video duration when applicable, model, provider job
  reference and derived `ai_generated` provenance. A public URL, wrong kind,
  impossible value or mismatched provider reference turns the outcome into
  `unknown` with no exposed asset.
- `review` accepts `accepted`, `edit_again` or `discarded` only after success.
  Repeating the same decision is idempotent and changing it conflicts. Reviewing
  an asset never publishes it, submits it to a mission or creates a public link.

The gateway exposes job state and private metadata only. It has no method to
return media bytes in chat, publish to a social network, issue a share link or
hand an asset to the social publisher. Saving an accepted result to a private
brief, the production asset store, live Muse adapter, job persistence and the
creator review surface remain later rollout work behind entitlement, licensing,
cost and staging approval.

## Suggested delivery order after this slice

1. Validate the real owner-scoped overview against synthetic staging accounts
   and the production schema without enabling new providers.
2. Validate the structured active-review projection against populated active
   mission staging cases, including a newer round clearing an older request, and
   improve performance only when higher quality first-party metrics are
   available.
3. Pilot the Sponsor Kit with creators and brand reviewers, validate category
   display and export accessibility in isolated staging, then explicitly enable
   its production capability when approved. Keep every generated claim tied to
   the current evidence list.
4. Design durable owner-scoped Growth Experiment storage and replay protection
   before production exposure. If automatic outcome comparison is added, bind it
   to a specific post, published time, metric window and approved first-party
   evidence, and keep causal wording conservative.
5. Continue the normalized contract above by evaluating one approved live
   trends/keywords source. Assess Hong Kong coverage, freshness, quota, licensing
   and whether source-provided topic tags align with creator categories. Keep
   the live adapter read-only and server-side. No sample value is a substitute
   for provider evidence.
6. Use the mock-safe brief and gateway ports for a live Muse capability check
   only after approved credentials and references are available. Compare official
   entitlement and supported image/video/edit operations with the provider port.
7. Add a durable job store, approved live adapter, private binary asset storage,
   creator review surface and separate private-brief handoff once access, costs,
   cancellation, reconciliation and staging tests pass.
