import { expect, test } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const lang of ["zh", "en"]) {
    test(`${lang} campaign plan reply at ${width}`, async ({ page, baseURL }) => {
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
      const draft = field(en ? "Continue the conversation" : "繼續討論");
      await expect(draft).toBeVisible();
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
      await expect(plan).toContainText(en ? "0 of 4 done" : "0 / 4 已完成");
      await plan.getByRole("button", { name: en ? "View plan" : "查看步驟", exact: true }).click();
      await plan.getByRole("checkbox", { name: en ? "Draft the caption" : "撰寫文案", exact: true }).check();
      const nextSuggestion = plan.getByRole("group", { name: en ? "Next-step suggestion" : "下一步建議" });
      await expect(nextSuggestion).toContainText(en ? "Create the shot list" : "建立拍攝清單");
      await nextSuggestion.getByRole("button", { name: en ? "Review request" : "檢視要求", exact: true }).click();
      const requestField = plan.getByRole("textbox", { name: en ? "Message for this step" : "下一步訊息", exact: true });
      await expect(requestField).toBeFocused();
      const editedRequest = en
        ? "Please ask for my opening hours, then help me create a shot list for the campaign."
        : "請先問我營業時間，再幫我整理一份拍攝清單。";
      await requestField.fill(editedRequest);
      await plan.getByRole("button", { name: en ? "Add to chat" : "加入對話", exact: true }).click();
      await expect(draft).toHaveValue(editedRequest);
      const draftLink = page.locator(".cs-plan-draft-link");
      await expect(draftLink).toContainText(en ? "Next step: Create the shot list" : "下一步：建立拍攝清單");
      const rewrittenRequest = en ? "Please keep it simple and help me build the shot list." : "請用簡單易明的方式幫我整理拍攝清單。";
      await draft.fill(rewrittenRequest);
      await expect(draftLink).toContainText(en ? "Next step: Create the shot list" : "下一步：建立拍攝清單");
      await draft.press("Enter");
      await expect(draftLink).toHaveCount(0);

      const replyPrompt = page.getByRole("region", { name: en ? "Plan step reply" : "計劃步驟回覆" });
      await expect(replyPrompt).toBeVisible({ timeout: 15000 });
      await expect(replyPrompt).toContainText(en ? "Finished “Create the shot list”?" : "完成「建立拍攝清單」？");
      await expect(page.locator(".cs-answer").last()).toContainText(en ? "Shot list" : "拍攝清單");
      await expect(plan).toContainText(en ? "1 of 4 done" : "1 / 4 已完成");
      await expect(draft).toHaveValue("");
      // The rewritten text no longer has a generated marker. The sent link must
      // still name the chosen unfinished step when this chat is opened again.
      await page.getByRole("link", { name: en ? "New chat" : "新對話", exact: true }).click();
      await expect(start).toBeVisible();
      await page.goBack();
      await expect(replyPrompt).toContainText(en ? "Finished “Create the shot list”?" : "完成「建立拍攝清單」？");
      await expect(plan).toContainText(en ? "1 of 4 done" : "1 / 4 已完成");
      expect(page.url()).toBe(thread);
      await replyPrompt.getByRole("button", { name: en ? "Mark step done" : "標記為完成", exact: true }).click();
      await expect(replyPrompt).toHaveCount(0);
      await expect(plan).toContainText(en ? "2 of 4 done" : "2 / 4 已完成");
      await expect(plan.getByRole("group", { name: en ? "Next-step suggestion" : "下一步建議" }))
        .toContainText(en ? "Adapt the deliverables for Reels" : "調整交付內容以配合 Reels");
      await plan.getByRole("button", { name: en ? "Undo completion" : "復原完成", exact: true }).click();
      await expect(plan).toContainText(en ? "1 of 4 done" : "1 / 4 已完成");
      await expect(replyPrompt).toBeVisible();
      await expect(plan.getByRole("button", { name: en ? "Undo completion" : "復原完成" })).toHaveCount(0);
      expect(page.url()).toBe(thread);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}
