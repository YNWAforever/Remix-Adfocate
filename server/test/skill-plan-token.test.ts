// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { planContentHash, planMessageHash, planSigningConfigured, signPlanToken, verifyPlanToken } from "../lib/assistant/planToken";
import { signProposalToken, verifyProposalToken } from "../lib/assistant/proposalToken";

const KEY = Buffer.alloc(32, 11).toString("base64");
const now = Date.UTC(2026, 11, 15, 2, 0, 0);
const plan = {
  intent: "Check points, then draft a caption.",
  steps: [
    { id: "step-1", title: "Check points", detail: "Reads your points balance", kind: "lookup" as const, skillId: "get_my_points", selected: true },
    { id: "step-2", title: "Draft caption", detail: "Creative work in this reply", kind: "creative" as const, selected: true },
  ],
};
const base = {
  creatorId: "creator-1",
  workspaceId: "workspace-1",
  threadId: "thread-1",
  conversationId: "conversation-1",
  requestId: "plan-request-1",
  executionRequestId: "run-request-1",
  contextVersion: "studio:abc123",
  message: "PRIVATE original creator message",
  locale: "en" as const,
  plan,
};

beforeEach(() => vi.stubEnv("PROPOSAL_SIGNING_KEY", KEY));
afterEach(() => vi.unstubAllEnvs());

describe("signed Skill Planner plans", () => {
  it("binds scope, message, locale, context, plan hash and expiry without storing creator text", () => {
    const signed = signPlanToken(base, now);
    expect(signed).toBeTruthy();
    expect(signed!.expiresAt).toBe(new Date(now + 10 * 60_000).toISOString());
    const payload = verifyPlanToken(signed!.token, now);
    expect(payload).toMatchObject({
      v: 1,
      kind: "studio_plan",
      creatorId: base.creatorId,
      workspaceId: base.workspaceId,
      threadId: base.threadId,
      conversationId: base.conversationId,
      requestId: base.requestId,
      executionRequestId: base.executionRequestId,
      contextVersion: base.contextVersion,
      locale: "en",
      messageHash: planMessageHash(base.message),
      planHash: planContentHash(base.plan),
      iat: now,
      exp: now + 10 * 60_000,
    });
    const decoded = Buffer.from(signed!.token.split(".")[0], "base64url").toString("utf8");
    expect(decoded).not.toContain("PRIVATE original creator message");
    expect(decoded).not.toContain("Draft caption");
  });

  it("rejects tampering, wrong keys, expiry and missing signing configuration", () => {
    const signed = signPlanToken(base, now)!;
    const [encoded, signature] = signed.token.split(".");
    const tamperedSignature = `${encoded}.${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`;
    expect(verifyPlanToken(tamperedSignature, now)).toBeNull();
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    const tamperedPayload = Buffer.from(JSON.stringify({ ...payload, creatorId: "other-creator" })).toString("base64url");
    expect(verifyPlanToken(`${tamperedPayload}.${signature}`, now)).toBeNull();
    const tamperedExecution = Buffer.from(JSON.stringify({ ...payload, executionRequestId: "other-run" })).toString("base64url");
    expect(verifyPlanToken(`${tamperedExecution}.${signature}`, now)).toBeNull();
    vi.stubEnv("PROPOSAL_SIGNING_KEY", Buffer.alloc(32, 12).toString("base64"));
    expect(verifyPlanToken(signed.token, now)).toBeNull();
    vi.stubEnv("PROPOSAL_SIGNING_KEY", KEY);
    expect(verifyPlanToken(signed.token, now + 10 * 60_000 + 1)).toBeNull();
    expect(signPlanToken({ ...base, executionRequestId: "" }, now)).toBeNull();
    vi.stubEnv("PROPOSAL_SIGNING_KEY", "");
    expect(planSigningConfigured()).toBe(false);
    expect(signPlanToken(base, now)).toBeNull();
    expect(verifyPlanToken(signed.token, now)).toBeNull();
  });

  it("domain-separates plan tokens from brief proposal tokens", () => {
    const signedPlan = signPlanToken(base, now)!;
    const signedProposal = signProposalToken({
      kind: "brief", threadId: base.threadId, creatorId: base.creatorId, workspaceId: base.workspaceId,
      requestId: base.requestId, content: ["One", "Two"],
    })!;
    expect(verifyPlanToken(signedProposal, now)).toBeNull();
    expect(verifyProposalToken(signedPlan.token, now)).toBeNull();
  });

  it("changes content hashes when any bindable plan or message field changes", () => {
    expect(planMessageHash("original")).not.toBe(planMessageHash("edited"));
    const original = planContentHash(base.plan);
    expect(planContentHash({ ...plan, intent: "Different intent" })).not.toBe(original);
    expect(planContentHash({ ...plan, steps: [{ ...plan.steps[0], skillId: "get_my_missions" }, plan.steps[1]] })).not.toBe(original);
    expect(planContentHash({ ...plan, steps: [{ ...plan.steps[0], title: "Changed title" }, plan.steps[1]] })).not.toBe(original);
    expect(planContentHash({ ...plan, steps: [{ ...plan.steps[1], selected: false }, plan.steps[0]] })).not.toBe(original);
  });
});
