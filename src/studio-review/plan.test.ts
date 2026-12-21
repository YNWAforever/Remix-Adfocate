import { describe, expect, it, vi } from "vitest";
import { buildPlanContinuation } from "@/lib/studio/skillPlan";
import { createReviewPlanClient } from "./plan";

describe("review skill planner fixture", () => {
  it("proposes a deterministic multi-step plan in English and Traditional Chinese", async () => {
    const client = createReviewPlanClient();
    const english = await client.propose({
      message: "Check my open missions, review current content trends, and draft a caption for the best fit.",
      locale: "en", threadId: "thread", conversationId: "conversation", contextVersion: "review:1",
    });
    expect(english).toMatchObject({
      schemaVersion: 1,
      contextVersion: "review:1",
      locale: "en",
      intent: "Check the requested context, then draft caption directions.",
    });
    expect(english?.steps.map(step => [step.id, step.kind, step.skillId])).toEqual([
      ["lookup-missions", "lookup", "get_my_missions"],
      ["lookup-trends", "lookup", "mcp__social_trends__content_angles"],
      ["creative-draft", "creative", undefined],
    ]);
    expect(english?.steps.every(step => step.selected)).toBe(true);

    const chinese = await client.propose({
      message: "請檢查我的公開任務，查看內容趨勢，再幫我寫三個文案方向。",
      locale: "zh-HK", threadId: "thread", conversationId: "conversation", contextVersion: "review:1",
    });
    expect(chinese?.locale).toBe("zh-HK");
    expect(chinese?.steps.map(step => step.title)).toEqual(["查看你的公開任務", "查看目前內容趨勢", "草擬文案方向"]);
  });

  it("returns no plan for simple or single-skill requests", async () => {
    const client = createReviewPlanClient();
    for (const message of ["Write a caption", "What is my points balance?", "Give me three hooks"]) {
      expect(await client.propose({
        message, locale: "en", threadId: "thread", conversationId: "conversation", contextVersion: "review:1",
      })).toBeNull();
    }
  });

  it("leaves explicit experiment, checklist and Sponsor outreach handoffs to their direct replies", async () => {
    const client = createReviewPlanClient();
    const messages = [
      "Keep my note\nHelp me carry out this growth experiment in Creator Studio. Approved brand missions and caption context.",
      "保留\n請幫我執行呢個成長實驗，建議我而家可以做嘅一個小步驟。品牌任務同文案背景。",
      "Help me address one reviewer-requested change in Creator Studio. Work item: mission and caption.",
      "My mission draft\nCompare likes on my latest 3 posts with the previous 3. Use the median per post and suggest one thing to try next.",
      "保留我的任務\n比較我最近 3 篇貼文同之前 3 篇嘅留言中位數，建議下一篇可以試嘅一個改動。",
      "請幫我處理一項品牌審核指出嘅修改。工作項目：品牌任務文案。",
      "Help me draft a short, honest sponsor outreach message in Creator Studio. Approved brand missions and caption request.",
      "請幫我寫一段簡短、真實嘅品牌合作邀請訊息。已通過品牌任務，想寫貼文。",
    ];
    for (const message of messages) {
      expect(await client.propose({
        message, locale: message.match(/[一-龥]/) ? "zh-HK" : "en",
        threadId: "thread", conversationId: "conversation", contextVersion: "review:1",
      })).toBeNull();
    }
  });
  it("runs selected steps, reports unavailable connected data and applies an instruction", async () => {
    const client = createReviewPlanClient();
    const plan = (await client.propose({
      message: "Check open missions, review trends and draft a caption.",
      locale: "en", threadId: "thread", conversationId: "conversation", contextVersion: "review:1",
    }))!;
    const result = await client.run({
      plan, message: "Check open missions, review trends and draft a caption.",
      requestId: plan.executionRequestId, selectedStepIds: plan.steps.map(step => step.id),
      instruction: "Keep it warm and practical.", conversationId: "conversation",
    });
    expect(result.results).toEqual([
      { stepId: "lookup-missions", status: "completed" },
      { stepId: "lookup-trends", status: "unavailable", note: "Connected skill unavailable in this sample" },
      { stepId: "creative-draft", status: "completed" },
    ]);
    expect(result.answer).toContain("two example missions");
    expect(result.answer).toContain("unavailable in this sample");
    expect(result.answer).toContain("Applied your instruction: Keep it warm and practical.");
  });

  it("never invokes unselected steps and completes independent creative work", async () => {
    const client = createReviewPlanClient();
    const plan = (await client.propose({
      message: "Check my saved briefs and draft three caption directions.",
      locale: "en", threadId: "thread", conversationId: "conversation", contextVersion: "review:1",
    }))!;
    const result = await client.run({
      plan, message: plan.intent, requestId: plan.executionRequestId,
      selectedStepIds: ["creative-draft"], instruction: "", conversationId: "conversation",
    });
    expect(result.results).toEqual([
      { stepId: "lookup-briefs", status: "skipped" },
      { stepId: "creative-draft", status: "completed" },
    ]);
    expect(result.answer).not.toContain("Saved brief review");
    expect(result.answer).toContain("Suggested directions");
  });

  it("models a recovered connected lookup only in a fresh confirmed continuation plan", async () => {
    const client = createReviewPlanClient();
    const message = "Check open missions, review trends and draft a caption.";
    const first = (await client.propose({
      message, locale: "en", threadId: "thread", conversationId: "conversation", contextVersion: "review:1",
    }))!;
    const firstRun = await client.run({
      plan: first, message, requestId: first.executionRequestId,
      selectedStepIds: first.steps.map(step => step.id), instruction: "Keep it warm.", conversationId: "conversation",
    });
    const continuation = buildPlanContinuation(first, firstRun.results)!;
    expect(continuation).toMatchObject({
      completedLookupSkillIds: ["get_my_missions"],
      completedCreative: true,
      remaining: [{ kind: "lookup", skillId: "mcp__social_trends__content_angles", status: "unavailable" }],
    });
    const continued = (await client.propose({
      message, locale: "en", threadId: "thread", conversationId: "conversation", contextVersion: "review:1", continuation,
    }))!;
    expect(continued.token).not.toBe(first.token);
    expect(continued.executionRequestId).not.toBe(first.executionRequestId);
    expect(continued.steps.map(step => [step.id, step.kind])).toEqual([
      ["lookup-trends", "lookup"], ["creative-draft", "creative"],
    ]);
    const recovered = await client.run({
      plan: continued, message, requestId: continued.executionRequestId,
      selectedStepIds: continued.steps.map(step => step.id), instruction: "Keep it warm.", conversationId: "conversation",
    });
    expect(recovered.results.every(result => result.status === "completed")).toBe(true);
    expect(recovered.answer).toContain("connected trend check succeeded");
    expect(recovered.answer).toContain("Applied your instruction: Keep it warm.");
  });

  it("records a confirmed turn once and rejects invalid selections or expired plans", async () => {
    const complete = vi.fn<(input: {
      receipt: { intent: string; steps: Array<{ id: string; title: string; kind: string; status: string }> };
    }) => boolean>(() => true);
    const client = createReviewPlanClient(complete);
    const plan = (await client.propose({
      message: "Check open missions and draft a caption.",
      locale: "en", threadId: "thread", conversationId: "conversation", contextVersion: "review:1",
    }))!;
    const input = {
      plan, message: "Check open missions and draft a caption.", requestId: plan.executionRequestId,
      selectedStepIds: plan.steps.map(step => step.id), instruction: "", conversationId: "conversation",
    };
    const first = await client.run(input);
    expect(await client.run(input)).toEqual(first);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0][0].receipt).toMatchObject({
      intent: plan.intent,
      steps: plan.steps.map(step => ({ id: step.id, title: step.title, kind: step.kind, status: "completed" })),
    });
    await expect(client.run({ ...input, instruction: "Make it urgent instead." })).rejects.toThrow("plan_request_mismatch");
    await expect(client.run({ ...input, selectedStepIds: ["creative-draft"] })).rejects.toThrow("plan_request_mismatch");
    expect(complete).toHaveBeenCalledTimes(1);
    await expect(client.run({ ...input, requestId: "fresh-request-id" })).rejects.toThrow("plan_request_mismatch");
    const emptyPlan = (await client.propose({
      message: "Check open missions and draft a caption.",
      locale: "en", threadId: "thread", conversationId: "conversation", contextVersion: "review:1",
    }))!;
    await expect(client.run({ ...input, plan: emptyPlan, requestId: emptyPlan.executionRequestId, selectedStepIds: [] })).rejects.toThrow("plan_selection_empty");
    await expect(client.run({
      ...input, requestId: "expired", plan: { ...plan, expiresAt: "2020-01-01T00:00:00Z" },
    })).rejects.toThrow("plan_unavailable");
  });
});
