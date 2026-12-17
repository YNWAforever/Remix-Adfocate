# Studio campaign storage proposal

**Proposed and inactive.** The SQL and its checksum live under `supabase/proposals/studio-campaign-contexts/`. The active migration directory, release manifest, workflows and application routes do not include this proposal. No production client imports the repository. The preview uses a separate in-memory client.

## Data and ownership

Each workspace, creator and brand can have one confirmed campaign. The campaign contains a name, goal, audience, channels, deliverables, key facts and an optional deadline. It has its own ID and integer revision. It cannot update briefs, missions, rewards, connected accounts or profiles.

The proposed repository in `server/lib/studio/campaignPersistence.ts` expects the future server route to authenticate the active creator and derive the workspace and brand from an owned thread. Never accept the actor from the request body. For a personal thread, the server maps a null brand to the creator ID, as specified by the separate Brand Profiles proposal. A matching profile must already exist before the first save. A missing profile fails the write without creating one. A named brand must belong to the same creator and workspace.

The two tables have row-level security enabled. The proposal revokes inherited default grants from the API roles and grants the service role only direct campaign reads and execution of the save and remove functions. The service role cannot directly edit campaigns or read receipts. The functions use an empty search path, check owner status and serialize writes with a creator lock. Only an approved server transport may call them. No browser role may execute them.

## Revisions and privacy

- Creation requires a null campaign ID and revision zero. Updates and removal match both the current ID and revision. Recreation generates a fresh ID, so a stale edit at the same revision cannot affect it.
- The request key is scoped to workspace and creator. A receipt holds the request and campaign IDs, brand, action, revision, timestamp and a SHA-256 digest of normalized arguments. No draft or result text is retained in receipts.
- An identical save retry returns the matching live row. A superseded or removed row fails as stale. Changed operations or arguments fail as a request mismatch. Retrying removal cannot delete a replacement campaign.
- Removing a campaign deletes its content. Digest receipts remain until profile, creator or workspace deletion to prevent an old create request from restoring it. Confirm receipt retention with the release owner before activation. The Brand Profiles soft-delete cleanup also cascades to both tables.
- A separately approved planner may receive only the bounded campaign projection. The proposal does not enable provider access.

## Activation gates

1. Approve and verify the separate Brand Profiles proposal `20261213001000` and the personal-profile prerequisite first. The active release remains pinned to its existing migration set.
2. Review the campaign SQL, SHA-256 and capability inventory as a separate protected release candidate. Validate default and effective privileges in the target catalog. A schema dump alone cannot prove revoked access.
3. Obtain fresh read-only preflight, isolated rehearsal and backup restore evidence for the exact release target. Verify cross-owner denial, request replay, deletion cleanup, recovery ownership and the release window.
4. Require the existing independent review and final owner approval for that exact candidate before execution. Verify postflight before any application rollout.
5. Separately review an authenticated server route and an opt-in client flag. Keep both disabled until the deployed schema, owner resolution and access controls have been verified.

## Recovery and verification

Withhold the proposal to stop the release before execution. After a future activation, disable the client and server path first. Any destructive database rollback needs a verified backup and a separate owner decision.

The offline PostgreSQL fixture exercises both proposed schemas, including broad default grants, denied access, stale writes, receipt privacy, and removal of brands and creators. Mocked server tests cover ownership filters, personal brands, missing schema, and unexpected responses. These checks provide development evidence only. Hosted rehearsal, independent review and production approval are still outstanding.
