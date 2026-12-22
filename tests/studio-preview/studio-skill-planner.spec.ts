import { test, expect } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const lang of ["zh", "en"]) {
    test(lang + " skill plan preview and run at " + width, async ({ page, baseURL }) => {
      const en = lang === "en";
      await page.setViewportSize({ width, height: width < 400 ? 740 : 860 });
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        return url.origin === baseURL && !url.pathname.startsWith("/api/")
          ? route.continue() : route.abort();
      });
      await page.goto("/creator");
      await expect(page).toHaveTitle("Adfocate · Creator Studio Preview");
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const field = (name: string) => page.getByRole("textbox", { name, exact: true });
      if (en) await button("切換語言").click();
      const start = field(en ? "What would you like to ask?" : "想問甚麼？");
      await start.fill("Weekend café");
      await start.press("Enter");
      const draft = field(en ? "Continue the conversation" : "繼續討論");
      await expect(draft).toBeVisible();
      const thread = page.url();
      const request = en
        ? "Check my open missions, review current content trends, and draft a caption for the best fit."
        : "檢查我的公開任務，查看內容趨勢，再幫我寫三個文案方向。";
      await draft.fill(request);
      await draft.press("Enter");

      const plan = page.locator(".cs-skill-plan:not(.cs-plan-saved)");
      await expect(plan).toBeVisible();
      const previewHeading = plan.getByRole("heading", { name: en ? "Proposed plan" : "建議計劃" });
      await expect(previewHeading).toBeVisible();
      await expect(previewHeading).toBeFocused();
      await expect(plan).toContainText(en ? "3 steps" : "3 個步驟");
      await expect(draft).toHaveValue(request);
      await expect(button(en ? "Send" : "送出")).toBeDisabled();
      const missions = plan.getByRole("checkbox", { name: en ? "Check your open missions" : "查看你的公開任務" });
      const trends = plan.getByRole("checkbox", { name: en ? "Review current content trends" : "查看目前內容趨勢" });
      const creative = plan.getByRole("checkbox", { name: en ? "Draft caption directions" : "草擬文案方向" });
      await expect(missions).toBeChecked();
      await expect(trends).toBeChecked();
      await expect(creative).toBeChecked();
      await trends.click();
      await expect(trends).not.toBeChecked();

      await plan.getByRole("button", { name: en ? "Add instruction" : "加入指示" }).click();
      const instruction = plan.getByRole("textbox", { name: en ? /Additional instruction/ : /補充指示/ });
      await expect(instruction).toBeFocused();
      await instruction.fill(en ? "Keep the tone warm and practical." : "保持親切、實用。");
      const run = plan.getByRole("button", { name: en ? "Run 2 steps" : "執行 2 個步驟" });
      await run.scrollIntoViewIfNeeded();
      await expect(run).toBeInViewport();
      expect(await plan.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await run.click();

      const completedHeading = plan.getByRole("heading", { name: en ? "Plan completed" : "計劃完成" });
      await expect(completedHeading).toBeVisible();
      await expect(completedHeading).toBeFocused();
      await expect(plan).toContainText(en ? "2 of 2 steps" : "2 / 2 步完成");
      await plan.getByText(en ? "Show details" : "查看詳情", { exact: true }).click();
      await expect(plan.getByText(en ? "Completed" : "已完成", { exact: true })).toHaveCount(2);
      await expect(plan.getByText(en ? "Skipped" : "已略過", { exact: true })).toHaveCount(1);
      const answer = en
        ? /Mission check complete: two example missions are ready for review\.[\s\S]*Applied your instruction: Keep the tone warm and practical\.[\s\S]*Suggested directions:/
        : /任務檢查完成：有兩個示例任務可供查看。[\s\S]*已套用你的指示：保持親切、實用。[\s\S]*建議方向：/;
      await expect(page.getByText(answer)).toBeVisible();
      await expect(draft).toHaveValue("");
      expect(page.url()).toBe(thread);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await plan.getByRole("button", { name: en ? "Dismiss" : "知道了" }).click();
      await expect(plan).not.toBeVisible();
      await expect(page.getByRole("region", { name: en ? "Completed plan" : "已完成計劃" })).toBeVisible();
      await expect(draft).toBeFocused();
    });
  }
}
