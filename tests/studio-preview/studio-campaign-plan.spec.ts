import { expect, test } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const lang of ["zh", "en"]) {
    test(`${lang} campaign plan card at ${width}`, async ({ page, baseURL }) => {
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
      await draft.fill(en ? "Keep my campaign note" : "保留我的活動訊息");
      const planSuggestion = page.getByRole("region", { name: en ? "Campaign plan suggestion" : "活動計劃建議" });
      await expect(planSuggestion).toHaveCount(0);

      const setup = button(en ? "Set campaign context" : "設定活動背景");
      await setup.click();
      const contextDialog = page.getByRole("dialog", { name: en ? "Campaign context" : "活動背景" });
      const title = en ? "Weekend brunch launch" : "週末早午餐推廣";
      await contextDialog.getByRole("textbox", { name: en ? "Campaign name" : "活動名稱", exact: true }).fill(title);
      await contextDialog.getByRole("textbox", { name: en ? "Goal" : "目標", exact: true })
        .fill(en ? "Bring nearby students in this weekend" : "吸引附近學生週末到店");
      await contextDialog.getByRole("textbox", { name: en ? "Audience" : "受眾", exact: true })
        .fill(en ? "Nearby university students" : "附近大學生");
      await contextDialog.getByRole("textbox", { name: en ? "Channels" : "平台", exact: true }).fill("Instagram, Reels");
      await contextDialog.getByRole("textbox", { name: en ? "Deliverables" : "交付內容", exact: true })
        .fill(en ? "Caption, Shot list" : "文案, 拍攝清單");
      await contextDialog.getByRole("textbox", { name: en ? "Key facts (one per line)" : "重要資料（每行一項）", exact: true })
        .fill(en ? "Opens at 10:00" : "十點開門");
      await contextDialog.getByLabel(en ? "Deadline" : "截止日期", { exact: true }).fill("2026-12-20");
      await contextDialog.getByRole("button", { name: en ? "Save campaign" : "儲存活動背景", exact: true }).click();
      await expect(contextDialog).toHaveCount(0);

      await expect(planSuggestion).toBeVisible();
      await expect(planSuggestion).toContainText(en ? "Weekend brunch launch · 4 suggested steps" : "週末早午餐推廣 · 4 個建議步驟");
      await expect(planSuggestion).toBeInViewport();
      await planSuggestion.getByRole("button", { name: en ? "Review plan" : "檢視計劃", exact: true }).click();
      const editor = page.getByRole("region", { name: en ? "Edit campaign plan" : "編輯活動計劃" });
      await expect(editor).toBeVisible();
      const step = (index: number) => editor.getByRole("textbox", { name: en ? `Step ${index}` : `步驟 ${index}`, exact: true });
      await expect(step(1)).toBeFocused();
      await expect(step(1)).toHaveValue(en ? "Draft the caption" : "撰寫文案");
      await expect(step(2)).toHaveValue(en ? "Create the shot list" : "建立拍攝清單");
      const warmCaption = en ? "Write a warm caption" : "寫一段親切文案";
      const friendCheck = en ? "Ask a friend to review" : "請朋友幫忙檢查";
      await step(1).fill(warmCaption);
      await editor.getByRole("button", { name: en ? "Move step 2 up" : "上移步驟 2", exact: true }).click();
      await expect(step(1)).toHaveValue(en ? "Create the shot list" : "建立拍攝清單");
      await expect(step(2)).toHaveValue(warmCaption);
      await expect(step(1)).toBeFocused();
      await editor.getByRole("button", { name: en ? "Remove step 1" : "移除步驟 1", exact: true }).click();
      await expect(step(1)).toHaveValue(warmCaption);
      await expect(step(1)).toBeFocused();
      await editor.getByRole("button", { name: en ? "Add step" : "加入步驟", exact: true }).click();
      await expect(step(4)).toHaveValue("");
      await expect(step(4)).toBeFocused();
      await step(4).fill(friendCheck);
      expect(await editor.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await editor.getByRole("button", { name: en ? "Confirm plan" : "確認計劃", exact: true }).click();
      await expect(editor).toHaveCount(0);

      const plan = page.getByRole("region", { name: en ? "Campaign plan" : "活動計劃" });
      await expect(plan).toBeVisible();
      await expect(plan).toContainText(en ? "Weekend brunch launch · 0 of 4 done" : "週末早午餐推廣 · 0 / 4 已完成");
      await expect(plan.getByRole("heading", { name: en ? "Campaign plan" : "活動計劃" })).toBeFocused();
      await expect(draft).toHaveValue(en ? "Keep my campaign note" : "保留我的活動訊息");
      expect(page.url()).toBe(thread);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await plan.getByRole("button", { name: en ? "View plan" : "查看步驟", exact: true }).click();
      const completed = plan.getByRole("checkbox", { name: warmCaption, exact: true });
      await completed.check();
      await expect(plan).toContainText(en ? "1 of 4 done" : "1 / 4 已完成");
      await expect(completed).toBeChecked();
      const nextSuggestion = plan.getByRole("group", { name: en ? "Next-step suggestion" : "下一步建議" });
      const nextStepText = en ? "Adapt the deliverables for Reels" : "調整交付內容以配合 Reels";
      await expect(nextSuggestion).toContainText(nextStepText);
      await expect(nextSuggestion).toContainText(en ? "Deadline 2026-12-20" : "截止日期 2026-12-20");
      await nextSuggestion.getByRole("button", { name: en ? "Review request" : "檢視要求", exact: true }).click();
      const requestField = plan.getByRole("textbox", { name: en ? "Message for this step" : "下一步訊息", exact: true });
      await expect(requestField).toHaveValue(new RegExp(nextStepText));
      await expect(requestField).toBeFocused();
      const editedRequest = en
        ? "Please ask for my opening hours before drafting the shot list."
        : "請先問我營業時間，再幫我整理拍攝清單。";
      const originalNote = en ? "Keep my campaign note" : "保留我的活動訊息";
      await requestField.fill(editedRequest);
      await plan.getByRole("button", { name: en ? "Add to chat" : "加入對話", exact: true }).click();
      await expect(draft).toHaveValue(`${originalNote}\n${editedRequest}`);
      await expect(draft).toBeFocused();
      await expect(nextSuggestion).toHaveCount(0);
      await button(en ? "Undo addition" : "復原加入").click();
      await expect(draft).toHaveValue(originalNote);
      await expect(draft).toBeFocused();
      expect(page.url()).toBe(thread);

      const active = button(en ? `Campaign context: ${title}` : `活動背景：${title}`);
      await active.click();
      const updateDialog = page.getByRole("dialog", { name: en ? "Campaign context" : "活動背景" });
      const updatedTitle = en ? "Weekend brunch and tasting" : "週末早午餐及試飲";
      await updateDialog.getByRole("textbox", { name: en ? "Campaign name" : "活動名稱", exact: true }).fill(updatedTitle);
      await updateDialog.getByRole("button", { name: en ? "Save campaign" : "儲存活動背景", exact: true }).click();
      await expect(updateDialog).toHaveCount(0);
      await expect(plan).toContainText(en ? "Campaign context changed. This plan still uses the earlier details." : "活動背景已更新，這個計劃仍使用先前的資料。");
      await expect(plan).toContainText(en ? "1 of 4 done" : "1 / 4 已完成");
      await expect(completed).toBeChecked();
      await plan.getByRole("button", { name: en ? "Review updated plan" : "檢視新計劃", exact: true }).click();
      await expect(step(1)).toHaveValue(en ? "Draft the caption" : "撰寫文案");
      await editor.getByRole("button", { name: en ? "Cancel" : "取消", exact: true }).click();
      await expect(plan).toBeVisible();
      await expect(plan).toContainText(en ? "Campaign context changed" : "活動背景已更新");
      await expect(plan).toContainText(en ? "1 of 4 done" : "1 / 4 已完成");
      await expect(completed).toBeChecked();
      await expect(draft).toHaveValue(en ? "Keep my campaign note" : "保留我的活動訊息");
      expect(page.url()).toBe(thread);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}
