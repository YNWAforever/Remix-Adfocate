# Studio campaign plan storage proposal

**Proposed and inactive.** The SQL and its checksum live under `supabase/proposals/studio-campaign-plans/`. The active migration directory, release manifest, workflows and application routes do not include this proposal. No production client imports it. The preview and the local pilot store use separate in-memory stores.

## Data and ownership

Each workspace, creator and thread can have one active campaign plan. A plan belongs to a brand, references the campaign context it was last confirmed against, and keeps its own ID and integer revision. The four proposed tables are:

- `studio_campaign_plans` stores the ordered steps as a JSON array. Each step has an ID, text and a `done` flag. A plan keeps at most eight steps of up to 140 characters each, with unique IDs.
- `studio_campaign_plan_dismissals` remembers that a creator chose **Not now** for a plan offer for one thread and campaign version.
- `studio_campaign_plan_links` links one composer step to one plan revision. The linked step must be unfinished.
- `studio_campaign_plan_requests` holds replay receipts for save, step and remove operations.

The proposed SQL depends on the separate Brand Profiles proposal `20261213001000`, the Campaign Contexts proposal `20261217001000`, and the active Studio thread tables. A plan saves only for the authenticated owner. The server derives the workspace, creator, thread and brand from the owned session and thread, never from a request body. A personal thread maps to the creator's personal brand profile. A branded thread accepts only its own brand.

The inactive repository in `server/lib/studio/campaignPlanPersistence.ts` maps the proposed functions into the existing plan types. It validates normalized drafts and reply identities before returning a plan, maps persistence errors to explicit status codes, and keeps personal-brand mapping tied to the authenticated creator. No route composes it until a protected release is approved.

The inactive service in `server/lib/studio/campaignPlanService.ts` first checks that the Studio thread belongs to the authenticated workspace and creator, then derives the thread's brand before calling the repository. Request bodies cannot supply a brand, workspace or creator override. No route composes this service.

The guarded preview runtime in `server/lib/studio/campaignPlanPreview.ts` admits its host-injected routes only on a Vercel preview deployment with `STUDIO_CAMPAIGN_PLAN_PREVIEW=true` and an exact workspace/creator allowlist in `STUDIO_CAMPAIGN_PLAN_PREVIEW_ACTORS`. The database client must be composed and injected by the host; production entrypoints pass nothing, so both the gate and routes stay closed. The routes in `server/routes/studioCampaignPlanPreview.ts` accept the actor from `workspaceAuth` and never accept a brand override from the request body.

The browser adapter in `src/lib/studio/campaignPlanPreviewClient.ts` maps those route contracts into async read and command calls. The default app does not mount the guarded routes or supply this client to any screen.

All four tables enable row-level security. The proposal revokes inherited default grants from the API roles. The service role can read plans, dismissals and links directly and can call the owner-checked functions. It cannot read receipts or write any plan table directly. Browser roles cannot read or execute any proposed object. Every function uses an empty search path and locks the creator row before checking ownership. Only an approved server transport may call the functions.

## Revisions and privacy

- Creating a plan requires no plan ID and revision zero. The supplied campaign context must exist for the same owner and brand and its title must match the plan snapshot. Updates, step changes and removal match the current plan ID and revision. Recreation generates a fresh plan ID, so stale writes at the old revision cannot affect the replacement.
- Saving an existing plan with the same campaign reference allows editing an outdated plan snapshot. Changing the campaign reference requires the referenced context to exist with the supplied title. Removing campaign context never deletes an existing plan.
- Saving a new plan revision or changing a step clears any linked step, because links are bound to a plan revision. Marking a step done does not preserve an earlier link.
- The request key is scoped to workspace and creator. A receipt stores the request and plan IDs, brand, thread, action, revision, timestamp and a SHA-256 digest of normalized arguments. No step text, campaign title, result text or other draft content is retained in receipts.
- An identical save or step retry returns the matching live row. A superseded or removed row fails as stale. Changed operations or arguments fail as a request mismatch. Retrying a removal cannot delete a replacement plan. Receipts remain until the brand profile, thread, creator or workspace is deleted.
- Dismissals and step links are set or cleared only through owner-checked functions. Dismissing is idempotent for one thread and campaign version. Restoring a dismissal is idempotent. Confirming a plan for a campaign version clears that version's dismissal. Removing a plan cascades its link.

## Activation gates

1. Verify the Brand Profiles proposal `20261213001000`, then the Campaign Contexts proposal `20261217001000`. The active release stays pinned to its existing migration set until a separate protected release approves these proposals.
2. Review this SQL, its SHA-256 and its capability inventory as a separate protected release candidate. Validate default and effective privileges in the target catalog. A schema dump alone cannot prove revoked access.
3. Obtain fresh read-only preflight, isolated rehearsal and backup restore evidence for the exact release target. Verify cross-owner denial, request replay, stale writes, deletion cleanup, recovery ownership and the release window.
4. Require the existing independent review and final owner approval for that exact candidate before execution. Verify postflight before any application rollout.
5. Separately review an authenticated server route and an opt-in client flag. Keep both disabled until the deployed schema, owner resolution and access controls have been verified. Production keeps the campaign pilot runtime closed.

## Recovery and verification

Withhold the proposal to stop the release before execution. After a future activation, disable the client and server path first. Any destructive database rollback needs a verified backup and separate owner decision.

The offline PostgreSQL fixture applies the Brand Profiles, Campaign Contexts and Plan State proposals and exercises denied browser and service-role access, broad inherited default grants, normalized step validation, revision-safe saves and step changes, replay and mismatch handling, stale removal, campaign-context removal, dismissals, step links, receipt privacy and brand, thread and creator cleanup. Mocked repository tests cover scoped reads, personal-brand mapping, input validation, typed error mapping, exact RPC arguments and rejection of malformed replies. An in-process adapter runs the repository against the proposed SQL, and mocked service tests cover owned-thread brand derivation and denial before any RPC. A chain test drives the browser adapter through the host-injected guarded routes and owner-scoped service into the proposed SQL. These checks provide development evidence only. Hosted rehearsal, independent review and production approval are still outstanding.
