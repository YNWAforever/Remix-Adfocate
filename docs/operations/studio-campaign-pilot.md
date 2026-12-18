# Studio campaign workspace pilot

**Disabled by default.** Production composition passes no campaign pilot runtime. The route answers `campaign_pilot_disabled` until a local rehearsal explicitly injects an in-memory store, sets `STUDIO_CAMPAIGN_PILOT=local`, and lists exact workspace and creator UUIDs.

The local store keeps one campaign, plan, dismissal and step link for the authenticated owner. It rejects stale revisions and duplicate request keys. It does not call a provider, write to a database, or activate the inactive campaign persistence proposal.

Production activation still needs the separate brand profile and campaign storage reviews, fresh backup and restore evidence, an independent reviewer, and final approval for the exact release. `#185` stays on hold.
