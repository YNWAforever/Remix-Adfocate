import { describe, expect, it } from "vitest";
import { buildCreatorGrowthOverview, type GrowthCoachInput } from "./growthCoach";
import { revisionChecklistDeadlineLabel, revisionChecklistGroups, revisionChecklistPrompt } from "./revisionChecklist";

const base: GrowthCoachInput = {
  sample: false, generatedAt: "2026-12-20T09:10:00.000Z", level: "L1", categories: ["咖啡"],
  accounts: [], reviews: [],
};
const request = {
  workItemTitle: "Weekend café reel", roundNumber: 3,
  decisionAt: "2026-12-19T04:00:00.000Z", responseDeadline: "2026-12-22T10:00:00.000Z",
  changes: [
    { category: "compliance" as const, text: "Identify the paid partnership clearly.", required: true, position: 1 },
    { category: "quality" as const, text: "Show the full product before the final call to action.", required: false, position: 0 },
    { category: "compliance" as const, text: "Identify the paid partnership clearly.", required: true, position: 1 },
  ],
};

describe("revision checklist projection", () => {
  it("orders reviewer changes, localizes fixed sample text and keeps IDs stable across languages", () => {
    const overview = buildCreatorGrowthOverview({ ...base, sample: true, revisions: [request] });
    const en = revisionChecklistGroups(overview, "en");
    const zh = revisionChecklistGroups(overview, "zh-HK");
    expect(en).toHaveLength(1);
    expect(en[0]).toMatchObject({ workItemTitle: "Weekend café reel", roundNumber: 3 });
    expect(en[0].items.map(item => [item.text, item.required])).toEqual([
      ["Show the full product before the final call to action.", false],
      ["Identify the paid partnership clearly.", true],
      ["Identify the paid partnership clearly.", true],
    ]);
    expect(new Set(en[0].items.map(item => item.id)).size).toBe(3);
    expect(zh[0].items.map(item => item.text)).toEqual([
      "在最後行動邀請前展示完整產品。",
      "清楚標明付費合作關係。",
      "清楚標明付費合作關係。",
    ]);
    expect(zh[0].items.map(item => item.id)).toEqual(en[0].items.map(item => item.id));
  });

  it("keeps real reviewer text unchanged and returns no rows without active requests", () => {
    const overview = buildCreatorGrowthOverview({
      ...base,
      revisions: [{ ...request, workItemTitle: "咖啡短片", changes: [{ category: "quality", text: "加入字幕", required: true, position: 0 }] }],
    });
    expect(revisionChecklistGroups(overview, "en")[0].items[0].text).toBe("加入字幕");
    expect(revisionChecklistGroups(buildCreatorGrowthOverview(base), "en")).toEqual([]);
  });

  it("labels reply deadlines in Hong Kong time without inventing missing dates", () => {
    expect(revisionChecklistDeadlineLabel(base.generatedAt, request.responseDeadline, "en")).toBe("reply by 2026-12-22");
    expect(revisionChecklistDeadlineLabel(base.generatedAt, request.responseDeadline, "zh-HK")).toBe("回覆期限 2026-12-22");
    expect(revisionChecklistDeadlineLabel("2026-12-23T09:00:00.000Z", request.responseDeadline, "en")).toContain("overdue");
    expect(revisionChecklistDeadlineLabel(base.generatedAt, null, "en")).toBe("");
    expect(revisionChecklistDeadlineLabel(base.generatedAt, "not-a-date", "en")).toBe("");
  });

  it("builds editable bilingual requests grounded in one reviewer change with explicit guardrails", () => {
    const overview = buildCreatorGrowthOverview({ ...base, sample: true, revisions: [request] });
    const required = revisionChecklistGroups(overview, "en")[0].items[1];
    const optional = revisionChecklistGroups(overview, "en")[0].items[0];
    const en = revisionChecklistPrompt(required, "en");
    expect(en).toContain("Ask for any missing details before drafting.");
    expect(en).toContain("do not invent promotions, prices, qualifications or results");
    expect(en).toContain("Work item: Weekend café reel");
    expect(en).toContain("Review round: 3");
    expect(en).toContain("Requested change (required): Identify the paid partnership clearly.");
    expect(revisionChecklistPrompt(optional, "en")).toContain("Requested change (optional): Show the full product");
    const zh = revisionChecklistPrompt(revisionChecklistGroups(overview, "zh-HK")[0].items[1], "zh-HK");
    expect(zh).toContain("先問我缺少嘅資料");
    expect(zh).toContain("唔好自行加入優惠、價格、資歷或效果承諾");
    expect(zh).toContain("工作項目：Weekend café reel");
    expect(zh).toContain("審核輪次：第 3 輪");
    expect(zh).toContain("修改項目（必須）：清楚標明付費合作關係。");
    expect(en.length).toBeLessThan(4000);
    expect(zh.length).toBeLessThan(4000);
  });
});