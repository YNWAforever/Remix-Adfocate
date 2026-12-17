import { expect, test } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const lang of ["zh", "en"]) {
    test(`${lang} campaign plan brief handoff at ${width}`, async ({ page, baseURL }) => {
      const en = lang === "en";
      await page.setViewportSize({ width, height: width < 400 ? 740 : 860 });
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
      });
      await page.goto("/creator");
      await expect(page).toHaveTitle("Adfocate · Creator Studio Preview");
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const field = (name: string) => page.getByRole("textbox", { name, exact: true });
      if (en) await button("切換語言").click();

      const start = field(en ? "What would you like to ask?" : "想問甚麼？");
      await start.fill(en ? "Weekend café" : "週末咖啡店");
      await start.press("Enter");
      await expect(field(en ? "Continue the conversation" : "繼續討論")).toBeVisible();
      const thread = page.url();

      await button(en ? "Set campaign context" : "設定活動背景").click();
      const dialog = page.getByRole("dialog", { name: en ? "Campaign context" : "活動背景" });
      await dialog.getByRole("textbox", { name: en ? "Campaign name" : "活動名稱", exact: true })
        .fill(en ? "Weekend brunch launch" : "週末早午餐推廣");
      await dialog.getByRole("textbox", { name: en ? "Goal" : "目標", exact: true })
        .fill(en ? "Bring nearby students in this weekend" : "吸引附近學生週末到店");
      await dialog.getByRole("textbox", { name: en ? "Audience" : "受眾", exact: true })
        .fill(en ? "Nearby university students" : "附近大學生");
      await dialog.getByRole("textbox", { name: en ? "Channels" : "平台", exact: true }).fill("Instagram, Reels");
      await dialog.getByRole("textbox", { name: en ? "Deliverables" : "交付內容", exact: true })
        .fill(en ? "Caption, Shot list" : "文案, 拍攝清單");
      await dialog.getByRole("textbox", { name: en ? "Key facts (one per line)" : "重要資料（每行一項）", exact: true })
        .fill(en ? "Opens at 10:00" : "十點開門");
      await dialog.getByLabel(en ? "Deadline" : "截止日期", { exact: true }).fill("2026-12-20");
      await dialog.getByRole("button", { name: en ? "Save campaign" : "儲存活動背景", exact: true }).click();
      await expect(dialog).toHaveCount(0);

      const proposal = page.getByRole("region", { name: en ? "Campaign plan suggestion" : "活動計劃建議" });
      await expect(proposal).toBeVisible();
      await proposal.getByRole("button", { name: en ? "Review plan" : "檢視計劃", exact: true }).click();
      await button(en ? "Confirm plan" : "確認計劃").click();
      const plan = page.getByRole("region", { name: en ? "Campaign plan" : "活動計劃" });
      await plan.getByRole("button", { name: en ? "View plan" : "查看步驟", exact: true }).click();
      await plan.getByRole("checkbox", { name: en ? "Draft the caption" : "撰寫文案", exact: true }).check();
      await expect(plan).toContainText(en ? "1 of 4 done" : "1 / 4 已完成");

      await page.getByRole("tab", { name: en ? "Brief & output" : "簡報與成果", exact: true }).click();
      await button(en ? "Create a shooting outline" : "建立拍攝範本").click();
      const progress = field(en ? "Section 4" : "段落 4");
      const snapshot = en
        ? "Campaign plan\n✓ Done: Draft the caption\n→ Next: Create the shot list\n○ To do: Adapt the deliverables for Reels\n○ To do: Check the key facts and deadline before sharing"
        : "活動計劃\n✓ 已完成：撰寫文案\n→ 下一步：建立拍攝清單\n○ 未完成：調整交付內容以配合 Reels\n○ 未完成：分享前核對重要資料與截止日期";
      await expect(progress).toHaveValue(snapshot);
      await expect(field(en ? "Section 5" : "段落 5")).toHaveValue(en ? /^Shot list\n/ : /^拍攝清單\n/);
      const customPlan = en ? "My campaign plan\nKeep this next step" : "我的活動計劃\n保留這個下一步";
      await progress.fill(customPlan);
      await expect(progress).toHaveValue(customPlan);
      expect(page.url()).toBe(thread);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}
