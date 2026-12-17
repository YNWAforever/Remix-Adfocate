// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  CAMPAIGN_CONTEXT_LIMITS,
  CAMPAIGN_CONTEXT_SCHEMA_VERSION,
  assertCampaignContextScope,
  createCampaignContext,
  normalizeCampaignDraft,
  projectCampaignContextForPlanner,
} from "./campaignContext";
import { BUYER_OS_PLAN_SCOPE, CREATOR_STUDIO_PLAN_SCOPE } from "./contracts";

const input = {
  scope: CREATOR_STUDIO_PLAN_SCOPE,
  id: "campaign-weekend-brunch",
  revision: 1,
  updatedAt: "2026-12-17T02:00:00Z",
  title: "  Weekend brunch launch ",
  objective: "Bring new visitors in for the weekend menu",
  audience: "Hong Kong office workers near the café",
  channels: ["Instagram", " instagram ", "Reels"],
  deliverables: ["Caption", "30-second reel", "caption"],
  keyFacts: ["Opens at 10:00", " Mention the weekend menu ", "Opens at 10:00"],
  deadline: "2026-12-20",
};

describe("shared campaign context", () => {
  it("normalizes bounded fields and gives equivalent content the same version", () => {
    const first = createCampaignContext(input);
    const second = createCampaignContext({
      ...input,
      updatedAt: "2026-12-17T03:00:00Z",
      channels: ["Instagram", "Reels"],
      deliverables: ["Caption", "30-second reel"],
      keyFacts: ["Opens at 10:00", "Mention the weekend menu"],
    });
    expect(first.schemaVersion).toBe(CAMPAIGN_CONTEXT_SCHEMA_VERSION);
    expect(first.scope).toBe(CREATOR_STUDIO_PLAN_SCOPE);
    expect(first.title).toBe("Weekend brunch launch");
    expect(first.channels).toEqual(["Instagram", "Reels"]);
    expect(first.deliverables).toEqual(["Caption", "30-second reel"]);
    expect(first.keyFacts).toEqual(["Opens at 10:00", "Mention the weekend menu"]);
    expect(first.deadline).toBe("2026-12-20");
    expect(first.updatedAt).toBe("2026-12-17T02:00:00.000Z");
    expect(first.contextVersion).toBe(second.contextVersion);
    expect(first.contextVersion.startsWith("campaign:creator-studio:")).toBe(true);
    expect(first.contextVersion.length).toBeLessThanOrEqual(80);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.keyFacts)).toBe(true);
  });

  it("changes the version when scope, revision, or creator-facing content changes", () => {
    const base = createCampaignContext(input);
    expect(createCampaignContext({ ...input, revision: 2 }).contextVersion).not.toBe(base.contextVersion);
    expect(createCampaignContext({ ...input, objective: "Fill weekday mornings" }).contextVersion).not.toBe(base.contextVersion);
    expect(createCampaignContext({ ...input, scope: BUYER_OS_PLAN_SCOPE }).contextVersion).not.toBe(base.contextVersion);
  });

  it("bounds large lists and long text before provider projection", () => {
    const normalized = normalizeCampaignDraft({
      ...input,
      title: "T".repeat(300),
      objective: "O".repeat(500),
      audience: "A".repeat(400),
      channels: Array.from({ length: 10 }, (_, index) => `Channel ${index}`),
      deliverables: Array.from({ length: 12 }, (_, index) => `Output ${index}`),
      keyFacts: Array.from({ length: 12 }, (_, index) => `Fact ${index}`),
    });
    expect(normalized.title.length).toBe(CAMPAIGN_CONTEXT_LIMITS.title);
    expect(normalized.objective.length).toBe(CAMPAIGN_CONTEXT_LIMITS.objective);
    expect(normalized.audience.length).toBe(CAMPAIGN_CONTEXT_LIMITS.audience);
    expect(normalized.channels).toHaveLength(CAMPAIGN_CONTEXT_LIMITS.channels);
    expect(normalized.deliverables).toHaveLength(CAMPAIGN_CONTEXT_LIMITS.deliverables);
    expect(normalized.keyFacts).toHaveLength(CAMPAIGN_CONTEXT_LIMITS.keyFacts);
    const projected = projectCampaignContextForPlanner(createCampaignContext({ ...input, ...normalized }));
    expect(Object.keys(projected).sort()).toEqual([
      "audience", "channels", "deadline", "deliverables", "keyFacts", "objective", "title",
    ]);
    expect(JSON.stringify(projected)).not.toContain(input.id);
  });

  it("rejects missing required text, malformed dates, revisions, and cross-scope use", () => {
    expect(() => createCampaignContext({ ...input, title: " " })).toThrow("campaign_context_title_required");
    expect(() => createCampaignContext({ ...input, objective: "" })).toThrow("campaign_context_objective_required");
    expect(() => createCampaignContext({ ...input, audience: "\n" })).toThrow("campaign_context_audience_required");
    expect(() => createCampaignContext({ ...input, deadline: "2026-02-30" })).toThrow("campaign_context_deadline_invalid");
    expect(() => createCampaignContext({ ...input, revision: 0 })).toThrow("campaign_context_revision_invalid");
    expect(() => createCampaignContext({ ...input, updatedAt: "not-a-date" })).toThrow("campaign_context_timestamp_invalid");
    expect(() => createCampaignContext({ ...input, scope: "other" as never })).toThrow("campaign_context_scope_invalid");
    const campaign = createCampaignContext(input);
    expect(() => assertCampaignContextScope(campaign, CREATOR_STUDIO_PLAN_SCOPE)).not.toThrow();
    expect(() => assertCampaignContextScope(campaign, BUYER_OS_PLAN_SCOPE)).toThrow("campaign_context_scope_mismatch");
  });
});
