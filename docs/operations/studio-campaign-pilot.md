# Studio campaign workspace pilot

**Disabled by default.** Production composition passes no campaign pilot runtime. The route answers `campaign_pilot_disabled` until a local rehearsal explicitly injects an in-memory store, sets `STUDIO_CAMPAIGN_PILOT=local`, and lists exact workspace and creator UUIDs.

The local route can save one campaign, save its plan, mark one step done, and link or clear that step for the authenticated owner. Its projection exposes only the bounded campaign fields, campaign version, plan revision and unfinished linked step. It omits internal campaign and plan IDs. The assistant receives that projection only when this same local runtime is injected, and the production assistant prompt stays unchanged. The store rejects stale revisions and duplicate request keys. It does not call a provider, write to a database, or activate the inactive campaign persistence proposal.

Production activation still needs the separate brand profile and campaign storage reviews, fresh backup and restore evidence, an independent reviewer, and final approval for the exact release. `#185` stays on hold.
