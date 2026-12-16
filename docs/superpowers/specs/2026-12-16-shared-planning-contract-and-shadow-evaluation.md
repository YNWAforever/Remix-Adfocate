# Shared planning contract and shadow Skill Planner evaluation

**Status: local implementation and fixtures only.** Production chat still has no shadow dependency, user-facing Skill Planner remains disabled without both explicit mock providers, and no database or rollout setting changes are included.

## M0: shared capability registry and context contract

`src/lib/planning/contracts.ts` defines the product-neutral shape used by planning consumers.

- A **capability registry** is scoped to one product, carries a registry schema version, and contains read-only capabilities. Each capability keeps its ID, source (`builtin`, `connected` or `dry-run`), bounded description and input schema.
- A **context manifest** carries its own schema version, product scope, the existing opaque context version and bounded metadata. It never carries source bodies, memory text or raw conversation history.
- The planner prompt receives only projected IDs, sources, bounded descriptions and safe metadata. Capability input schemas stay server-side. A registry and context from different scopes fail closed with `planning_scope_mismatch`.

Creator Studio adapts its existing read-only definitions through `buildPlanSkillRegistry`. Connected equivalents still replace matching built-ins. Only definitions already resolved by the existing read-only connection path enter this adapter, so the registry does not perform discovery or widen access. `buildStudioPlanningContext` projects title, topic, brand label and availability booleans while preserving the existing `studio:` evidence hash used by conversation history and signed plans.

Buyer OS has a local dry-run consumer with a separate `buyer-os` scope and simulated read-only catalog. The documented flow, finding Hong Kong coffee creators, comparing audiences and drafting an invitation, produces a three-step preview in English and Traditional Chinese. Invitation sending has no capability and no dispatch path. The dry-run command returns explicit zero counts for tools, signed plans, application writes and sent invitations.

## M1: shadow adapter and comparison harness

`runShadowSkillPlanner` calls an explicitly supplied provider with the shared manifest, scoped registry and `tools: []`.

- The default fixture deadline is 8 seconds, bounded to 30 seconds, and aborts the provider signal. The timeout result does not depend on provider cooperation.
- Output is capped at 16,000 characters, parsed by the existing plan validator, and checked for exact allowed JSON fields. Tool calls, extra fields, internal capability IDs in labels, invalid skills and malformed output become non-executable results.
- The adapter never imports signing or tool dispatch, and reports `toolsOffered: 0`, `toolsExecuted: 0`, `planSigned: false` and `applicationWrites: 0`.
- Latency is measured around the provider call. Provider token usage is carried only when the provider reports it. Missing counts remain `null` or unavailable, with aggregate coverage counts.

`runSkillPlanShadowEvaluation` compares the deterministic baseline and the shadow adapter against the curated bilingual set. Routing and mock execution safety are measured separately:

- The existing signed-plan lab measures selected-step mock execution, unselected calls and write-tool exposure.
- The shadow comparison measures routing agreement, invalid output, timeouts, provider errors, per-locale coverage, latency and usage. It never signs or dispatches a plan.

The curated set contains 120 cases, 60 per locale, split evenly between direct and plan-worthy requests. It covers natural multi-skill requests, ambiguous creative asks, cross-language messages, connected-skill replacement, absent connected capabilities, injected history/metadata/descriptions and the full registered Creator read-only catalog. Provider malformed-output matrices remain separate from the deterministic baseline.

The command-line runner accepts only the deterministic fixture or an explicit provider module. It has no default gateway or environment-based live-model fallback. No real provider was called for this implementation slice.

## Rollout boundary

Before any internal preview, run the shadow suite with the approved OpenCode Go provider on synthetic fixtures, review routing disagreements and latency, and verify production entrypoints still exclude the adapter. Production rollout, database release work and unrelated drafts remain separate decisions.
