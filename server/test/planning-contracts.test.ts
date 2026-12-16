// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  BUYER_OS_PLAN_SCOPE,
  CREATOR_STUDIO_PLAN_SCOPE,
  createPlanningCapabilityRegistry,
  createPlanningContextManifest,
  planningCapabilityIds,
  projectPlanningCapabilities,
} from "../../src/lib/planning/contracts.js";
import {
  BUYER_OS_DRY_RUN_CAPABILITY_IDS,
  buildBuyerOsDryRunCapabilityRegistry,
} from "../lib/buyerOs/dryRun.js";
import { buildPlanMessages, buildPlanSkillRegistry } from "../lib/assistant/skillPlanner.js";
import { buildStudioPlanningContext } from "../lib/studio/planningContext.js";

const connectedDef = (name: string) => ({
  type: "function" as const,
  function: {
    name,
    description: "Read one connected item",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
});

describe("shared planning contract", () => {
  it("routes the Creator Studio registry through one scoped read-only capability contract", () => {
    const registry = buildPlanSkillRegistry([
      connectedDef("mcp__fixture__list_open_missions"),
      connectedDef("mcp__fixture__lookup"),
    ]);
    const contract = registry.capabilityRegistry;
    expect(contract.schemaVersion).toBe(1);
    expect(contract.scope).toBe(CREATOR_STUDIO_PLAN_SCOPE);
    expect(planningCapabilityIds(contract).has("get_my_points")).toBe(true);
    expect(planningCapabilityIds(contract).has("get_open_missions")).toBe(false);
    expect(planningCapabilityIds(contract).has("mcp__fixture__list_open_missions")).toBe(true);
    for (const capability of contract.capabilities) {
      expect(capability.effect).toBe("read");
      expect(capability.source).toBe(capability.id.startsWith("mcp__") ? "connected" : "builtin");
      expect(typeof capability.description).toBe("string");
      expect(capability.inputSchema).toEqual(expect.any(Object));
    }
    expect(registry.skills).toEqual(projectPlanningCapabilities(contract));
    expect(registry.skills.every(skill => !("inputSchema" in skill))).toBe(true);
  });

  it("gives Buyer OS its own simulated read-only catalog with no Creator leakage or send action", () => {
    const buyer = buildBuyerOsDryRunCapabilityRegistry();
    const creator = buildPlanSkillRegistry().capabilityRegistry;
    expect(buyer.scope).toBe(BUYER_OS_PLAN_SCOPE);
    expect(buyer.scope).not.toBe(creator.scope);
    const buyerIds = planningCapabilityIds(buyer);
    const creatorIds = planningCapabilityIds(creator);
    expect([...buyerIds].sort()).toEqual(Object.values(BUYER_OS_DRY_RUN_CAPABILITY_IDS).sort());
    expect([...buyerIds].filter(id => creatorIds.has(id))).toEqual([]);
    for (const capability of buyer.capabilities) {
      expect(capability.source).toBe("dry-run");
      expect(capability.effect).toBe("read");
      expect(capability.inputSchema).toEqual(expect.any(Object));
      expect(capability.id).not.toMatch(/send|invite|publish|award|save_brief/i);
    }
  });

  it("rejects write, duplicate, malformed and cross-scope capabilities", () => {
    expect(() => createPlanningCapabilityRegistry({
      scope: CREATOR_STUDIO_PLAN_SCOPE,
      capabilities: [{
        id: "send_invite",
        source: "connected",
        effect: "write" as never,
        description: "Send an invitation",
        inputSchema: { type: "object" },
      }],
    })).toThrow("planning_capability_not_read_only");
    const read = {
      id: "get_my_points",
      source: "builtin" as const,
      effect: "read" as const,
      description: "Read points",
      inputSchema: { type: "object" },
    };
    expect(() => createPlanningCapabilityRegistry({
      scope: CREATOR_STUDIO_PLAN_SCOPE,
      capabilities: [read, read],
    })).toThrow("planning_capability_duplicate");
    expect(() => createPlanningCapabilityRegistry({
      scope: CREATOR_STUDIO_PLAN_SCOPE,
      capabilities: [{ ...read, id: "not valid!" }],
    })).toThrow("planning_capability_id_invalid");
  });

  it("projects only bounded metadata and projected descriptions into planner prompts", () => {
    const registry = createPlanningCapabilityRegistry({
      scope: CREATOR_STUDIO_PLAN_SCOPE,
      capabilities: [{
        id: "get_my_points",
        source: "builtin",
        effect: "read",
        description: "Read points\nwith extra spaces",
        inputSchema: { type: "object", description: "PRIVATE_SCHEMA_ONLY" },
      }],
    });
    expect(projectPlanningCapabilities(registry)).toEqual([{
      id: "get_my_points",
      source: "builtin",
      description: "Read points with extra spaces",
    }]);
    const context = createPlanningContextManifest({
      scope: CREATOR_STUDIO_PLAN_SCOPE,
      contextVersion: "studio:abc",
      metadata: {
        title: "  Coffee\nbrief ",
        topic: "creation",
        brandName: "Island Coffee",
        hasMission: true,
        sourceCount: 2,
        hasMemoryPreferences: true,
      },
    });
    expect(context.metadata.title).toBe("Coffee brief");
    expect(context.contextVersion).toBe("studio:abc");
    const messages = buildPlanMessages({
      message: "Check my points and draft a caption",
      locale: "en",
      context,
      history: [],
      registry,
    });
    const all = JSON.stringify(messages);
    expect(all).not.toContain("PRIVATE_SCHEMA_ONLY");
    expect(all).toContain("Read points with extra spaces");
  });

  it("keeps raw source bodies and memory text out of the Studio planning manifest", () => {
    const manifest = buildStudioPlanningContext({
      contextVersion: "studio:existing-evidence-hash",
      context: {
        title: "Coffee brief",
        topic: "creation",
        brand: { name: "Island Coffee", preferences: ["SECRET MEMORY", "Use warm tone"] },
        mission: null,
        sources: [{
          id: "source-1",
          title: "Source title",
          content: "SECRET SOURCE BODY",
          status: "unverified",
        }],
      },
    });
    expect(manifest).toEqual({
      schemaVersion: 1,
      scope: "creator-studio",
      contextVersion: "studio:existing-evidence-hash",
      metadata: {
        title: "Coffee brief",
        topic: "creation",
        brandName: "Island Coffee",
        hasMission: false,
        sourceCount: 1,
        hasMemoryPreferences: true,
      },
    });
    const serialized = JSON.stringify(manifest);
    expect(serialized).not.toContain("SECRET MEMORY");
    expect(serialized).not.toContain("SECRET SOURCE BODY");
    expect(serialized).not.toContain("Use warm tone");
  });

  it("refuses to combine a registry with another product scope's context", () => {
    const buyer = buildBuyerOsDryRunCapabilityRegistry();
    const creatorContext = createPlanningContextManifest({
      scope: CREATOR_STUDIO_PLAN_SCOPE,
      contextVersion: "studio:scope",
      metadata: { title: "Coffee", topic: "creation", hasMission: false, sourceCount: 0, hasMemoryPreferences: false },
    });
    expect(() => buildPlanMessages({
      message: "Find creators",
      locale: "en",
      context: creatorContext,
      history: [],
      registry: buyer,
    })).toThrow("planning_scope_mismatch");
  });

  it("bounds context versions and metadata before they can reach a provider", () => {
    expect(() => createPlanningContextManifest({
      scope: CREATOR_STUDIO_PLAN_SCOPE,
      contextVersion: "studio:contains whitespace",
      metadata: { title: "Coffee", topic: "creation", hasMission: false, sourceCount: -3, hasMemoryPreferences: false },
    })).toThrow("planning_context_version_invalid");
    const manifest = createPlanningContextManifest({
      scope: CREATOR_STUDIO_PLAN_SCOPE,
      contextVersion: "studio:ok",
      metadata: {
        title: "T".repeat(300),
        topic: "P".repeat(200),
        brandName: "B".repeat(200),
        hasMission: false,
        sourceCount: -3,
        hasMemoryPreferences: false,
      },
    });
    expect(manifest.metadata.title.length).toBe(240);
    expect(manifest.metadata.topic.length).toBe(120);
    expect(manifest.metadata.brandName?.length).toBe(120);
    expect(manifest.metadata.sourceCount).toBe(0);
  });
});
