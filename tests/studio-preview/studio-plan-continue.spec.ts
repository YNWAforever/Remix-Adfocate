import { expect, test } from "@playwright/test";

for (const en of [true, false]) {
  test((en ? "English" : "Chinese") + " reviews remaining plan work in a fresh signed preview", async ({ page, baseURL }) => {
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
    });
    await page.setViewportSize({ width: 375, height: 860 });
    await page.goto("/creator");
    if (en) await page.getByRole("button", { name: "切換語言", exact: true }).click();
    const start = page.getByRole("textbox", { name: en ? "What would you like to ask?" : "想問甚麼？", exact: true });
    await start.fill("Weekend café");
    await start.press("Enter");
    const draft = page.getByRole("textbox", { name: en ? "Continue the conversation" : "繼續討論", exact: true });
    const request = en
      ? "Check my open missions, review current content trends, and draft a caption for the best fit."
      : "檢查我的公開任務，查看內容趨勢，再幫我寫三個文案方向。";
    const thread = page.url();
    await draft.fill(request);
    await draft.press("Enter");
    const plan = page.locator(".cs-skill-plan:not(.cs-plan-saved)");
    await expect(plan.getByRole("heading", { name: en ? "Proposed plan" : "建議計劃" })).toBeFocused();
    await expect(plan.getByRole("checkbox", { name: en ? "Review current content trends" : "查看目前內容趨勢" })).toBeChecked();
    await plan.getByRole("button", { name: en ? "Add instruction" : "加入指示" }).click();
    const instruction = plan.getByRole("textbox", { name: en ? /Additional instruction/ : /補充指示/ });
    await expect(instruction).toBeFocused();
    await instruction.fill(en ? "Keep it warm and practical." : "保持親切、實用。");
    await plan.getByRole("button", { name: en ? "Run 3 steps" : "執行 3 個步驟" }).click();
    await expect(plan.getByRole("heading", { name: en ? "Plan completed" : "計劃完成" })).toBeFocused();
    await expect(plan).toContainText(en ? "2 of 3 steps" : "2 / 3 步完成");
    await plan.getByText(en ? "Show details" : "查看詳情", { exact: true }).click();
    await expect(plan.getByText(en ? "Unavailable" : "不可用", { exact: true })).toBeVisible();
    await expect(plan.getByRole("button", { name: en ? "Review remaining work" : "檢視餘下步驟" })).toBeEnabled();

    await plan.getByRole("button", { name: en ? "Review remaining work" : "檢視餘下步驟" }).click();
    await expect(plan.getByRole("heading", { name: en ? "Proposed plan" : "建議計劃" })).toBeFocused();
    await expect(draft).toHaveValue(request);
    await expect(plan.getByRole("checkbox", { name: en ? "Check your open missions" : "查看你的公開任務" })).toHaveCount(0);
    await expect(plan.getByRole("checkbox", { name: en ? "Review current content trends" : "查看目前內容趨勢" })).toBeChecked();
    await expect(plan.getByRole("checkbox", { name: en ? "Refresh the creative direction" : "更新創作方向" })).toBeChecked();
    await expect(instruction).toHaveValue(en ? "Keep it warm and practical." : "保持親切、實用。");
    const priorReceipt = page.getByRole("region", { name: en ? "Completed plan" : "已完成計劃" });
    await expect(priorReceipt).toBeVisible();
    await expect(priorReceipt).toContainText(en ? "Unavailable" : "不可用");
    await expect(page.getByText(en ? "Suggested directions:" : "建議方向：")).toBeVisible();

    await plan.getByRole("button", { name: en ? "Run 2 steps" : "執行 2 個步驟" }).click();
    await expect(plan.getByRole("heading", { name: en ? "Plan completed" : "計劃完成" })).toBeFocused();
    await expect(plan).toContainText(en ? "2 of 2 steps" : "2 / 2 步完成");
    await expect(page.getByText(en
      ? /connected trend check succeeded on this follow-up/
      : /這次跟進已成功查看連接的內容趨勢/)).toBeVisible();
    await expect(page.getByText(en ? "Applied your instruction: Keep it warm and practical." : "已套用你的指示：保持親切、實用。").last()).toBeVisible();
    await expect(plan.getByRole("button", { name: en ? "Review remaining work" : "檢視餘下步驟" })).toHaveCount(0);
    await expect(draft).toHaveValue("");
    expect(page.url()).toBe(thread);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
