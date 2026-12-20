# Creator Growth Coach and provider preparation

Date: 20 December 2026

Status: read-only performance, mission feedback and sponsor readiness are
merged. The provider-neutral trends and keywords normalizer and its disconnected
bilingual Studio preview row are also merged, with no live feed connected. This
branch adds structured active-review requests to mission feedback using the
existing creator-scoped review tables. Meta Muse has a contract and readiness
gates only. No external provider is enabled or called.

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
- Uses the last successful snapshot when a refresh fails and includes a
  plain-language freshness/state note in the detailed answer.

The snapshot does not provide views, shares, saves, retention, profile visits,
revenue or audience demographics. Those stay absent. The feature does not claim
why a post performed well. It suggests looking at the actual comments and
testing a follow-up. A synced public snapshot is not the same thing as a
first-party Instagram Insights connection.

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

`feedback.state` becomes `revision` while requests are active. The growth row
then leads with the number of requested changes and the work item instead of an
older approved comment. The detailed answer shows the required categories,
optional markers when an item is not required, the creator's response deadline
in Hong Kong time, and an explicit statement that only reviewer-recorded items
are listed. Earlier reviewed feedback remains below as history. A failure to
read the review rounds fails the overview closed like the other core reads. This
uses existing tables and adds no migration, write tool or reviewer identity to
the API response.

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

A future media gateway accepts an editable brief:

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

## Suggested delivery order after this slice

1. Validate the real owner-scoped overview against synthetic staging accounts
   and the production schema without enabling new providers.
2. Validate the structured active-review projection against populated active
   mission staging cases, including a newer round clearing an older request, and
   improve performance only when higher quality first-party metrics are
   available.
3. Continue the normalized contract above by evaluating one approved live
   trends/keywords source. Assess Hong Kong coverage, freshness, quota, licensing
   and whether source-provided topic tags align with creator categories. Keep
   the live adapter read-only and server-side. No sample value is a substitute
   for provider evidence.
4. Complete a Muse capability check with approved credentials and synthetic
   references. Prototype generate-image and a short job lifecycle through the
   provider interface with no production enrollment.
5. Add a guarded media gateway, private asset review and confirmed brief
   handoff once access, costs and cancellation/reconciliation behavior pass.
