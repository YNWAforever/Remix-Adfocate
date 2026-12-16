// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { AssistantProvider } from "../lib/assistant/chat.js";
import {
  createSkillPlannerPreviewRuntime,
  parseSkillPlannerPreviewActors,
} from "../lib/assistant/skillPlannerPreview.js";

const WORKSPACE = "11111111-1111-4111-8111-111111111111";
const CREATOR = "22222222-2222-4222-8222-222222222222";

const provider = (): AssistantProvider => ({
  embed: vi.fn(async () => []),
  chat: vi.fn(async () => ({ content: "{}", toolCalls: [] })),
});

describe("guarded Skill Planner preview gate", () => {
  it("parses exact workspace:creator UUID pairs and rejects malformed or duplicate entries", () => {
    const parsed = parseSkillPlannerPreviewActors(` ${WORKSPACE}:${CREATOR} `);
    expect(parsed?.has(`${WORKSPACE}:${CREATOR}`)).toBe(true);
    expect(parseSkillPlannerPreviewActors("")).toBeNull();
    expect(parseSkillPlannerPreviewActors(`${WORKSPACE}:${CREATOR},bad`)).toBeNull();
    expect(parseSkillPlannerPreviewActors(`${WORKSPACE}:${CREATOR},${WORKSPACE}:${CREATOR}`)).toBeNull();
    expect(parseSkillPlannerPreviewActors(`*:${CREATOR}`)).toBeNull();
  });

  it("stays closed outside a preview deployment, without the switch or without injected providers", () => {
    const providers = { planner: provider(), executor: provider() };
    const base = {
      VERCEL_ENV: "preview",
      STUDIO_SKILL_PLANNER_PREVIEW: "true",
      STUDIO_SKILL_PLANNER_PREVIEW_ACTORS: `${WORKSPACE}:${CREATOR}`,
    } as NodeJS.ProcessEnv;
    expect(createSkillPlannerPreviewRuntime({ ...base, VERCEL_ENV: "production" }, providers)).toBeNull();
    expect(createSkillPlannerPreviewRuntime({ ...base, VERCEL_ENV: undefined }, providers)).toBeNull();
    expect(createSkillPlannerPreviewRuntime({ ...base, STUDIO_SKILL_PLANNER_PREVIEW: "false" }, providers)).toBeNull();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(createSkillPlannerPreviewRuntime(base)).toBeNull();
    expect(createSkillPlannerPreviewRuntime({ ...base, STUDIO_SKILL_PLANNER_PREVIEW_ACTORS: "bad" }, providers)).toBeNull();
    expect(warn).toHaveBeenCalledWith("[skill-plan-preview] disabled: provider_not_configured");
    expect(warn).toHaveBeenCalledWith("[skill-plan-preview] disabled: actors_invalid");
    warn.mockRestore();
  });

  it("admits only an exact allowlisted workspace and creator once providers are injected", () => {
    const providers = { planner: provider(), executor: provider() };
    const runtime = createSkillPlannerPreviewRuntime({
      VERCEL_ENV: "preview",
      STUDIO_SKILL_PLANNER_PREVIEW: "true",
      STUDIO_SKILL_PLANNER_PREVIEW_ACTORS: `${WORKSPACE}:${CREATOR}`,
    }, providers);
    expect(runtime?.planner).toBe(providers.planner);
    expect(runtime?.executor).toBe(providers.executor);
    expect(runtime?.allows(WORKSPACE.toUpperCase(), CREATOR.toUpperCase())).toBe(true);
    expect(runtime?.allows(WORKSPACE, "33333333-3333-4333-8333-333333333333")).toBe(false);
    expect(runtime?.allows("33333333-3333-4333-8333-333333333333", CREATOR)).toBe(false);
    expect(runtime?.allows("", CREATOR)).toBe(false);
  });
});
