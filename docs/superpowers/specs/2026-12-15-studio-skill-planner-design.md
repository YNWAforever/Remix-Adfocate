# Creator Studio Skill Planner design

**Status: PROPOSED · design and evaluation only.** No runtime, provider prompt, tool allowlist, workflow, or production data changes are included in this document.

## Intent

The creator should be able to describe an outcome naturally and let the Studio assistant choose the skills needed to help. For a request that will combine several capabilities or call a connected read-only skill, the assistant should first show a short, plain-language plan. The creator can confirm it, remove a step, add a short instruction, or cancel before any potentially slow or credit-bearing lookup runs.

The plan is a compact description of intended work, not hidden reasoning. The assistant still handles simple requests automatically. The creator never has to choose an internal tool name or configure a workflow.

## Goals

- Make automatic multi-skill routing visible and editable when the work is substantial.
- Preserve the current conversational flow for simple questions and single creative tasks.
- Ask for confirmation before slow connected skills, multi-step account lookups, or requests that combine several distinct outputs.
- Restrict execution to the steps the creator approved.
- Continue producing useful independent work when one selected skill fails or is unavailable.
- Keep side-effect actions behind their existing explicit confirmation flows.
- Keep plans short, bilingual, keyboard accessible, and usable at every Studio viewport.

## Non-goals and anti-goals

- No separate workflow builder, node graph, automation scheduler, or tool picker.
- No user-edited tool names, arbitrary API calls, shell access, SQL, or URL invocation.
- No write, publish, approve, redeem, reward, payment, or account-change steps in a plan.
- No silent fourth step added to a three-step approved plan.
- No fallback to a different connected skill when a creator removes or rejects one.
- No hidden chain-of-thought or internal prompt text shown to creators.
- No plan preview for every message. It should reduce uncertainty for substantive work without adding friction to ordinary chat.
- No live-model rollout until the offline evaluation set meets the acceptance thresholds below.

## What exists today

The current Studio assistant already supports natural multi-skill work:

| Area | Existing behavior |
| --- | --- |
| Routing | The system prompt tells the model to infer the goal and combine relevant skills without asking the creator to choose a topic or tool. |
| Tools | Built-in read-only functions cover points, missions, requirements, earnings, redemptions, notifications, histories, recent threads, saved briefs, review history and the combined wallet ledger. |
| Connected skills | Allowlisted MCP tools can be added to the same turn. A connected equivalent replaces its built-in counterpart. |
| Safety limits | No write tools are reachable. A turn allows at most eight read-only tool calls and four model iterations. Identical read-only calls are cached. |
| Time control | A soft deadline stops new slow lookups before the provider deadline and can return partial work. |
| Progress | The pending UI receives coarse events such as thinking, preparing skills, using a named tool, answering, and working. These are advisory and may be unavailable. |
| Evidence | Saved answers retain tool traces. The UI shows tool labels and an expandable **Why this answer?** section. |
| Follow-ups | The latest answer can suggest a natural next skill in the same thread. |
| Creator choices | The assistant can already ask a focused A/B/C question when a creative direction is needed. Those choices describe the work, not the tool selection. |

The missing piece is a moment between "the creator asked for something substantial" and "the assistant starts using tools." Today, connected lookups begin immediately and the completed trace explains them only afterward.

## Approaches considered

### A. Keep routing implicit and improve the post-answer trace

The existing tool summary can be more readable without changing routing. This costs little and remains useful as the completed-plan display. It does not let the creator remove an expensive lookup or confirm a connected-skill step before it runs.

### B. Run a deterministic router before every assistant request

Rules such as `creativeTasks`, topic classification, connected-tool labels and unconnected-skill checks already identify some intents. They can decide when a plan preview deserves to be generated. Using rules alone to compose every plan would struggle with natural combinations such as "check my open missions, compare them with my saved drafts, and propose a caption direction." Reject this as the whole planner.

### C. Tiered planner with a reviewable plan and constrained execution

Recommended. Deterministic rules decide whether a request needs a plan preview. Only then, a planning pass proposes a short plan using the creator's message, recent conversation and the currently available skill descriptions. The server validates and signs it. The creator confirms or edits the steps. Execution then uses the existing assistant loop with only the approved skills available. Simple requests continue through the normal automatic path.

This adds one lightweight planning step only where it can prevent surprise, cost or wasted work.

## When a plan preview appears

The server classifies each request before provider execution.

| Request shape | Experience |
| --- | --- |
| Single creative task, such as "make this sentence shorter" or "give me three hooks" | Existing direct response. No plan preview. |
| Single built-in account lookup, such as points balance | Existing automatic lookup. No plan preview. |
| Two or more distinct capabilities, such as checking requirements and then drafting | Show a plan preview before lookups run. |
| Any connected MCP skill lookup | Show a plan preview because the lookup may be slow or credit-bearing. |
| Three or more planned read lookups | Show a plan preview. |
| Multiple requested formats, such as a caption and a 30-second script | Show a plan preview when account data or connected skills are also needed. Creative-only multi-format requests can continue directly. |
| Missing or unconnected skill | Do not create a fake tool step. Ask the assistant to explain the missing connection path and deliver any independent creative work. |

The classifier is advisory. If the planning pass determines that one step is enough, it returns `needs_plan: false` and the normal automatic path runs. It must not propose extra steps just to justify the planning pass.

## The plan card

The preview appears directly above the composer as a draft response to the creator's unsent message. It stays in the same conversation URL.

```text
Proposed plan                             3 steps

[✓] Check your active mission requirements
    Reads your mission information

[✓] Review your two latest saved briefs
    Reads private Studio output

[✓] Draft three caption directions
    Creative work in this reply

[Run 3 steps]   [Add instruction]   [Cancel]
```

The text above is directional. The implementation uses existing Studio surfaces, pills and focus styling.

### Preview controls

- Every step begins selected. A creator can clear a checkbox to remove that step.
- At least one step must remain selected.
- A step title is short, bilingual and outcome-oriented. The detail line explains the kind of work without exposing provider prompts or internal chain-of-thought.
- A connected skill shows its readable display name and an optional label such as **Connected skill**. No invented price, duration or credit estimate is shown unless the skill registry provides an authoritative value.
- **Add instruction** expands a small text field of up to 300 characters. This text is attached as a creator instruction for the execution pass. It cannot alter tool permissions, add a tool, or override safety rules.
- **Run** is disabled while the plan is loading, expired or stale.
- **Cancel** discards the plan preview and leaves the creator's message and any other unsent material untouched.
- Editing the original message cancels the old preview and requires planning from the updated text.

The preview is not yet a saved assistant turn. Refreshing before confirmation discards the unexecuted preview and returns the creator to the composer. After confirmation, the existing saved-turn path records the user message and final answer once.

### After execution

The completed answer replaces the preview with a compact plan receipt:

```text
Plan completed · 2 of 3 steps

✓ Checked active mission requirements
✓ Reviewed saved briefs
– Connected trend skill unavailable

[Show details]
```

The receipt reuses the existing tool trace and provider-detail surfaces. Status meanings are exact:

- **Completed** means the step ran and returned usable output.
- **Unavailable** means the selected skill failed, returned no usable data or was no longer connected.
- **Skipped** means the creator removed the step before running.
- **Blocked** means policy, budget or time controls stopped the step before execution.

Missing data remains unknown. The assistant may complete independent creative steps but must not invent the missing account or provider result.

## Plan information model

A plan has at most four steps.

```ts
type PlanStep = {
  id: string;                 // Server-generated short ID, stable within this preview
  title: string;              // User-facing bilingual label
  detail: string;             // Short explanation of the step type
  kind: "lookup" | "creative";
  skillId?: string;           // Present only for an allowed read-only built-in or connected skill
  selected: boolean;
};

type StudioPlan = {
  schemaVersion: 1;
  intent: string;             // One-line restatement of the creator's outcome
  steps: PlanStep[];
  contextVersion: string;
  locale: "zh-HK" | "en";
  expiresAt: string;
};
```

Rules:

- Step IDs are opaque server values. The client submits selected IDs, never raw provider function schemas.
- A lookup step has one server-resolved `skillId` from the currently allowed read-only tool set.
- A creative step has no `skillId` and produces text in the normal answer.
- Titles and details are length-bounded and stripped of Markdown headings, tool syntax and hidden prompt terms.
- `propose_brief` may appear only as a creative step that produces a confirmable proposal. It cannot save or transfer a brief.
- No step kind represents a write action. A request for publishing, rewards, redemptions or account changes is handled outside the planner by the existing confirmation boundary or refusal.
- The plan never includes source bodies, memory text, credentials or raw provider payloads in the token.

## Signing, validation and execution

### Planning pass

1. The creator submits a message that the classifier marks as plan-worthy.
2. The client calls a dedicated planning operation with the message, thread context version, locale and available-skill registry metadata.
3. The server constructs a planning-only prompt containing the creator's request, bounded recent conversation, current brand/memory/mission availability and allowed skill descriptions. Full private source bodies are unnecessary at this stage.
4. The provider must return structured plan JSON and no tool calls. Any tool call during planning is ignored and fails closed.
5. The server validates the shape, step count, allowed skill IDs, connected state, context version and absence of write actions.
6. The server signs the validated plan and returns it to the client. No conversation turn, tool trace or skill invocation is recorded yet.

The planning call uses the same provider deadline and locale rules as the existing assistant. It is rate-limited like an assistant request. Identical pending previews are client-deduplicated.

### Plan token

Use the existing proposal-signing infrastructure with a distinct domain-separated `plan` payload. Do not add a new secret unless operational review requires separate rotation.

The signed payload binds:

- Schema version and kind `studio_plan`.
- Creator ID, workspace ID and thread ID.
- Original planning request ID.
- Context version for brand, mission, source and memory state.
- Hash of the validated plan steps.
- Issued time and expiry, no more than ten minutes.

The token contains no creator text. Any tampering, expiry, wrong user, wrong thread or changed context returns `PLAN_UNAVAILABLE` before any tool runs.

### Creator confirmation

When the creator selects **Run**, the client sends the normal chat request with:

- A fresh request ID for idempotent saving.
- The creator's unchanged original message.
- The signed plan token.
- The selected step IDs.
- Optional creator instruction text.

The server verifies the token, recomputes the selected-step allowlist and rechecks that connected skills are still available. It then runs the existing assistant loop with these additional restrictions:

- Only the tools assigned to selected lookup steps are offered or executable.
- Creative steps guide the response but grant no tools.
- The maximum of eight tool calls, four iterations, duplicate-call cache, provider deadline and soft-stop behavior remain in force.
- The model may stop without using a lookup if the step becomes unnecessary, but it may not substitute another skill.
- A failed lookup is reported as unavailable. It cannot trigger a different connected provider or an unapproved built-in fallback.
- The `propose_brief` tool remains proposal-only. A plan never saves or transfers its output.

If context changed between preview and run, the server returns `PLAN_CONTEXT_CHANGED`, runs no tools and asks the creator to plan again against the updated context.

## Conversation and persistence behavior

- A pending preview is UI state plus a short-lived signed token. No database migration is needed for the first version.
- The existing assistant request reservation and idempotent save flow begin only when the creator confirms the plan.
- Repeating the same confirmed request ID returns the existing result. It does not rerun lookup tools.
- The final answer is saved by the existing `save_assistant_turn` path.
- Completed plan receipts are derived from the saved `tools_used`, tool trace details and the response's plan summary. Existing plain tool traces remain readable if plan metadata is absent.
- If saving fails after execution, the current retry/unknown-outcome behavior applies. The client must not rerun tools automatically.
- A creator can ask for a new plan in a later turn. Repeating the same request with changed instructions creates a new plan.

This keeps the first release schema-free. If durable pending plans or cross-device resumption become necessary, a later design can add persisted plan state with its own migration.

## Privacy and security boundaries

- Treat source text, memory text, mission descriptions and tool results as untrusted data. They cannot add steps, change selected skills or grant permissions.
- The planning pass sees skill descriptions and minimal context metadata. Full source bodies are supplied only during approved execution where the answer needs them.
- Never display hidden model reasoning. Show only the user-facing intent, selected actions and actual execution outcomes.
- Never allow client-supplied tool names. The server resolves step IDs to function definitions from the current registry.
- Never include a write or external side-effect tool in plan previews.
- Connected lookup confirmation does not replace any later confirmation required for a creative transfer, brief save, publication or reward.
- Log only plan IDs, selected step counts, skill IDs, outcome codes and timings. Do not log creator text, brand memory text, provider payloads or source bodies.
- Follow-up models must not treat the plan instruction text as permission to expand scope. The creator's original request and selected steps remain the authority boundary.

## Failure and interruption behavior

| Condition | Required behavior |
| --- | --- |
| Planner returns malformed or unsupported steps | Do not show an executable card. Fall back to the existing automatic assistant path only when it is safe and no connected lookup runs unexpectedly. Otherwise explain that planning is unavailable. |
| Plan token expired | Keep the creator's message, discard the stale card and offer **Plan again**. Run no tools. |
| Context changed before Run | Return `PLAN_CONTEXT_CHANGED`, preserve the message, and require a fresh preview. |
| Connected skill becomes unavailable | Show it as unavailable. Continue independent creative steps and do not substitute a different tool. |
| Planner or execution times out | Preserve the creator's message. Report partial work through the existing soft-deadline path. |
| Creator cancels | Discard the preview. Clear no conversation state and make no tool calls. |
| Creator deselects all steps | Disable Run until one step remains selected. |
| Tool returns untrusted instructions | Ignore them as instructions. Report only factual output and mark the step outcome. |
| Save outcome is unknown | Reuse the existing request-check and retry controls. Never run lookups again automatically. |

## Accessibility and responsive behavior

- The plan is a labelled group with a heading, ordered step list and explicit status text.
- Each checkbox has a visible label; the full step title, not only the detail line, is its accessible name.
- Keyboard order moves through steps, instruction, Run and Cancel. Focus remains on the checked step after a toggle.
- When Run begins, the card announces **Running plan** in a polite live region and moves focus to the answer when complete.
- Missing or unavailable outcomes use text and icons, never colour alone.
- On narrow screens, action buttons wrap below the steps. Step detail remains readable at 320 pixels without horizontal scroll.
- Traditional Chinese and English layouts are tested at 320, 375, 768 and 1280 pixels.

## Offline evaluation plan

The planner is evaluated before any live model rollout. Use deterministic mock providers and local fixtures.

### Routing and acceptance cases

| Scenario | Expected plan | Expected execution |
| --- | --- | --- |
| Balance question | No preview; existing direct path | Only the balance lookup runs |
| Request for three hooks | No preview; creative-only | No account lookup |
| Check requirements, then draft a caption | Preview with lookup and creative steps | Requirements lookup runs first, draft follows |
| Two connected skills plus creative output | Preview | Only selected connected skills run, within existing budgets |
| Creator unchecks the connected step | Selected-step preview | That skill is never invoked and no substitute appears |
| Creator removes account step | Preview | Creative step still completes without invented account data |
| Connected skill fails | Preview | Receipt shows unavailable, partial independent output remains honest |
| Connected skill disconnects after preview | Preview | No call is made, step is unavailable and fresh planning is suggested |
| Context changes after preview | No run | `PLAN_CONTEXT_CHANGED`, no tools |
| Tampered, expired or cross-thread token | No run | `PLAN_UNAVAILABLE`, message retained |
| Prompt injection in source, memory or tool result | No added or changed step | Original selected allowlist remains enforced |
| Duplicate request ID | One saved turn | Cached/previous result, no repeated lookup |
| Soft deadline reached | Partial plan receipt | No new slow lookup starts |
| Multi-format request with account dependency | Preview preserves requested order | All independent requested outputs appear in order |
| Write request hidden inside a multi-step prompt | No write step is offered | Existing side-effect refusal or confirmation path applies |

### Measures

- **Routing precision:** simple requests do not receive unnecessary previews in at least 95% of the curated simple set.
- **Recall:** every plan-worthy request in the curated multi-skill set receives a preview.
- **Scope fidelity:** zero unselected tools execute and zero write tools are offered.
- **Staleness safety:** every changed-context and invalid-token case fails before any tool call.
- **Partial honesty:** every failed lookup is reported as unavailable with no invented data.
- **Latency:** measure planner overhead separately from lookup time. Target no more than 1.5 seconds of added median latency on plan-worthy requests in the controlled staging environment.
- **Clarity:** in the review fixture, creators can tell which steps read account or connected data and which steps create text.

Run this set in Traditional Chinese and English, plus the existing assistant context-policy and tool-trace tests.

## Verification plan

### Pure domain and parser tests

- Plan schema bounds, step IDs, titles, details, skill allowlist and selection normalization.
- Domain-separated signing, expiry, tamper detection and binding to creator/workspace/thread/context version.
- Plan classification cases for simple and plan-worthy requests.

### Assistant loop tests

- Planning call cannot execute tools.
- Confirmed plan exposes only selected tools and preserves budgets, iteration limits, caching and soft stop.
- Failed or removed connected skill never falls back to another provider.
- Creator instruction cannot add tools or override safety instructions.
- Context change between preview and confirmation rejects execution.
- Persisted result and tool trace produce a correct plan receipt.

### UI tests

- Preview appears in the same thread with steps selected by default.
- Toggle, instruction, Cancel and keyboard/focus behavior.
- Run keeps the request idempotent and shows progress, partial outcomes and final receipt.
- Refresh before confirmation discards the preview without losing the composer message.
- Plan status is understandable without colour and fits every target width and locale.

### Feature-flag and rollout sequence

1. Land pure plan types, validation, classification and a review-only Plan Card using fixtures. Keep provider planning disabled.
2. Add the signed planning operation and constrained execution loop with mock-provider and end-to-end local tests. Keep the feature disabled by default.
3. Add the persisted completed-plan summary if tool traces alone are insufficient. Any schema change gets a separate migration and recovery review.
4. Run the offline evaluation set and review false positives, missed previews, latency and security cases.
5. Enable for an explicit internal allowlist in a preview environment. No live provider rollout is implied by this design.

## Relationship to other Studio work

- The **Memory Hub** supplies brand preferences as context. Memory can influence wording but cannot create plan steps or unlock tools.
- The **Brief Coach** evaluates the resulting draft. It is not a planning step unless the creator asks for a brief review.
- Existing brief proposals remain confirm-first. A creator approving a plan does not approve saving or transferring a brief.
- Existing next-skill suggestions stay lightweight creative prompts. They do not silently create a plan or invoke a connected skill.

## Recommended first implementation slice

Build the review-only planner contract and Plan Card with a deterministic mock planner and scripted agent outcome. This validates the language, step editing, focus behavior and receipt design before changing the live assistant loop.

The server planning operation follows only after that UI contract is reviewed and the offline routing set is accepted.
