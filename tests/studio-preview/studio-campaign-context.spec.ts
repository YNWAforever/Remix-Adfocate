import { test, expect } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const lang of ["zh", "en"]) {
    test(`${lang} campaign context at ${width}`, async ({ page, baseURL }) => {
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

      const setup = button(en ? "Set campaign context" : "設定活動背景");
      await expect(setup).toBeVisible();
      await setup.click();
      const dialog = page.getByRole("dialog", { name: en ? "Campaign context" : "活動背景" });
      await expect(dialog).toBeVisible();
      const title = en ? "Weekend brunch launch" : "週末早午餐推廣";
      const audience = en ? "Hong Kong office workers who enjoy pour-over" : "喜歡手沖的香港上班族";
      const objective = en ? "Bring nearby office workers in this weekend" : "吸引附近上班族週末到店";
      const nameField = dialog.getByRole("textbox", { name: en ? "Campaign name" : "活動名稱", exact: true });
      await expect(nameField).toBeFocused();
      await nameField.fill(title);
      await dialog.getByRole("textbox", { name: en ? "Goal" : "目標", exact: true }).fill(objective);
      await dialog.getByRole("textbox", { name: en ? "Audience" : "受眾", exact: true }).fill(audience);
      await dialog.getByRole("textbox", { name: en ? "Channels" : "平台", exact: true }).fill("Instagram, Reels");
      await dialog.getByRole("textbox", { name: en ? "Deliverables" : "交付內容", exact: true }).fill(en ? "Caption, 30-second reel" : "文案, 30 秒短片");
      await dialog.getByRole("textbox", { name: en ? "Key facts (one per line)" : "重要資料（每行一項）", exact: true })
        .fill(en ? "Opens at 10:00\nWeekend menu only" : "十點開門\n只限週末");
      await dialog.getByLabel(en ? "Deadline" : "截止日期", { exact: true }).fill("2026-12-20");
      const dialogLayout = await dialog.locator(".cs-campaign-fields").evaluate(el => ({
        overflow: el.scrollWidth - el.clientWidth,
        footerOverflow: (el.closest("form")!.querySelector("footer")!.scrollWidth - el.closest("form")!.querySelector("footer")!.clientWidth),
      }));
      expect(dialogLayout.overflow).toBeLessThanOrEqual(1);
      expect(dialogLayout.footerOverflow).toBeLessThanOrEqual(1);
      await dialog.getByRole("button", { name: en ? "Save campaign" : "儲存活動背景", exact: true }).click();
      await expect(dialog).toHaveCount(0);

      const active = button(en ? `Campaign context: ${title}` : `活動背景：${title}`);
      await expect(active).toBeVisible();
      await expect(active).toBeFocused();
      await expect(active).toContainText("Instagram · Reels");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      const start = field(en ? "What would you like to ask?" : "想問甚麼？");
      await start.fill("Weekend café");
      await start.press("Enter");
      const thread = page.url();
      const draft = field(en ? "Continue the conversation" : "繼續討論");
      await expect(draft).toBeVisible();
      await draft.fill(en ? "Write a caption" : "幫我寫文案");
      await draft.press("Enter");
      const note = en ? `Campaign context · ${title} · ${audience}` : `活動背景 · ${title} · ${audience}`;
      await expect(page.locator(".cs-answer").last()).toContainText(note);
      await expect(active).toBeVisible();

      await page.getByRole("tab", { name: en ? "Brief & output" : "簡報與成果", exact: true }).click();
      await button(en ? "Create a shooting outline" : "建立拍攝範本").click();
      const briefDirection = field(en ? "Section 1" : "段落 1");
      const caption = field(en ? "Section 3" : "段落 3");
      const reel = field(en ? "Section 4" : "段落 4");
      await expect(briefDirection).toHaveValue(new RegExp(title));
      await expect(briefDirection).toHaveValue(new RegExp(objective));
      await expect(briefDirection).toHaveValue(new RegExp(audience));
      await expect(briefDirection).toHaveValue(/2026-12-20/);
      await expect(caption).toHaveValue(new RegExp(en ? "^Caption" : "^文案"));
      await expect(reel).toHaveValue(new RegExp(en ? "^30-second reel" : "^30 秒短片"));
      await expect(field(en ? "Section 5" : "段落 5")).toHaveValue(new RegExp(en ? "Opens at 10:00" : "十點開門"));
      await expect(field(en ? "Section 6" : "段落 6")).toHaveValue(new RegExp(en ? "^Shot list" : "^拍攝清單"));
      await caption.fill(en ? "My caption draft" : "我的文案草稿");
      await expect(reel).toHaveValue(new RegExp(en ? "^30-second reel" : "^30 秒短片"));
      await button(en ? "Save private brief" : "保存私人簡報").click();
      await expect(page.getByText(en ? "Saved in this preview." : "已儲存到此預覽。")).toBeVisible();
      await button(en ? "Collapse brief" : "收起簡報").click();
      await expect(draft).toBeVisible();

      await draft.fill(en
        ? "Change the deadline to 2027-01-05 and focus only on Instagram."
        : "截止日期改為 2027-01-05，平台改為 Instagram。");
      await draft.press("Enter");
      const updateSuggestion = page.getByRole("region", { name: en ? "Campaign context suggestion" : "活動背景建議" });
      await expect(updateSuggestion).toBeVisible();
      await expect(updateSuggestion).toContainText("2027-01-05");
      await expect(updateSuggestion).toContainText("Instagram");
      await expect(active).toBeVisible();
      await expect(active).toContainText("Instagram · Reels");
      await draft.fill("Keep my unsent draft");
      await updateSuggestion.getByRole("button", { name: en ? "Review & edit" : "檢視及編輯", exact: true }).click();
      const updateDialog = page.getByRole("dialog", { name: en ? "Campaign context" : "活動背景" });
      await expect(updateDialog.getByRole("textbox", { name: en ? "Campaign name" : "活動名稱", exact: true }))
        .toHaveValue(title);
      await expect(updateDialog.getByRole("textbox", { name: en ? "Channels" : "平台", exact: true }))
        .toHaveValue("Instagram");
      await expect(updateDialog.getByLabel(en ? "Deadline" : "截止日期", { exact: true })).toHaveValue("2027-01-05");
      await updateDialog.getByRole("button", { name: en ? "Save campaign" : "儲存活動背景", exact: true }).click();
      await expect(updateDialog).toHaveCount(0);
      await expect(updateSuggestion).toHaveCount(0);
      const undo = button(en ? "Undo last save" : "復原上次儲存");
      const campaignRow = page.locator(".cs-campaign-slot-row");
      await expect(campaignRow).toContainText(en ? "Undo last save" : "復原上次儲存");
      expect(await campaignRow.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await expect(active).not.toContainText("Reels");
      await undo.click();
      await expect(nameField).toBeFocused();
      const channels = dialog.getByRole("textbox", { name: en ? "Channels" : "平台", exact: true });
      const deadline = dialog.getByLabel(en ? "Deadline" : "截止日期", { exact: true });
      const save = dialog.getByRole("button", { name: en ? "Save campaign" : "儲存活動背景", exact: true });
      const cancel = dialog.getByRole("button", { name: en ? "Cancel" : "取消", exact: true });
      await expect(channels).toHaveValue("Instagram, Reels");
      await expect(deadline).toHaveValue("2026-12-20");
      await cancel.click();
      await expect(active).not.toContainText("Reels");
      await active.click();
      await expect(deadline).toHaveValue("2027-01-05");
      await cancel.click();
      await undo.click();
      await save.click();
      await expect(active).toContainText("Instagram · Reels");
      await expect(active).toBeFocused();
      await expect(undo).toHaveCount(0);
      await expect(updateSuggestion).toHaveCount(0);
      await expect(draft).toHaveValue("Keep my unsent draft");
      expect(page.url()).toBe(thread);

      await draft.fill(en ? "Remove the deadline and drop Instagram and Reels." : "取消截止日期，移除 Instagram 和 Reels。");
      await draft.press("Enter");
      await expect(updateSuggestion).toContainText(en ? "Remove deadline" : "移除截止日期");
      await expect(updateSuggestion).toContainText(en ? "Remove all channels" : "移除所有平台");
      await updateSuggestion.getByRole("button", { name: en ? "Review & edit" : "檢視及編輯", exact: true }).click();
      await expect(channels).toHaveValue("");
      await expect(deadline).toHaveValue("");
      await cancel.click();
      await updateSuggestion.getByRole("button", { name: en ? "Not now" : "先不用", exact: true }).click();
      await expect(updateSuggestion).toContainText(en ? "Suggestion hidden" : "建議已隱藏");
      await updateSuggestion.getByRole("button", { name: en ? "Restore suggestion" : "復原建議", exact: true }).click();
      await expect(updateSuggestion).toContainText(en ? "Remove deadline" : "移除截止日期");
      await updateSuggestion.getByRole("button", { name: en ? "Not now" : "先不用", exact: true }).click();
      await expect(updateSuggestion).toContainText(en ? "Suggestion hidden" : "建議已隱藏");
      await expect(active).toContainText("Instagram · Reels");

      const answerCount = await page.locator(".cs-answer").count();
      await draft.fill("Unsent chat note");
      await active.click();
      const edit = page.getByRole("dialog", { name: en ? "Campaign context" : "活動背景" });
      const updatedTitle = en ? "Weekend brunch and tasting" : "週末早午餐及試飲";
      await edit.getByRole("textbox", { name: en ? "Campaign name" : "活動名稱", exact: true }).fill(updatedTitle);
      await edit.getByRole("button", { name: en ? "Save campaign" : "儲存活動背景", exact: true }).click();
      await expect(edit).toHaveCount(0);
      const updated = button(en ? `Campaign context: ${updatedTitle}` : `活動背景：${updatedTitle}`);
      await expect(updated).toBeVisible();
      await expect(updated).toBeFocused();
      await expect(draft).toHaveValue("Unsent chat note");
      await expect(page.locator(".cs-answer")).toHaveCount(answerCount);
      expect(page.url()).toBe(thread);

      await draft.fill(en ? "Write a caption" : "幫我寫文案");
      await draft.press("Enter");
      const updatedNote = en ? `Campaign context · ${updatedTitle} · ${audience}` : `活動背景 · ${updatedTitle} · ${audience}`;
      await expect(page.locator(".cs-answer").last()).toContainText(updatedNote);

      const updatedAnswerCount = await page.locator(".cs-answer").count();
      await draft.fill("Keep this note");
      await updated.click();
      const remove = page.getByRole("dialog", { name: en ? "Campaign context" : "活動背景" });
      await remove.getByRole("button", { name: en ? "Remove" : "移除", exact: true }).click();
      await expect(remove.getByRole("alert")).toContainText(en ? "Remove this campaign context?" : "移除這個活動背景？");
      await remove.getByRole("button", { name: en ? "Remove campaign" : "移除活動背景", exact: true }).click();
      await expect(remove).toHaveCount(0);
      await expect(setup).toBeVisible();
      await expect(setup).toBeFocused();
      await button(en ? "Undo removal" : "復原移除").click();
      await expect(nameField).toHaveValue(updatedTitle);
      await cancel.click();
      await expect(setup).toBeVisible();
      await expect(draft).toHaveValue("Keep this note");
      await expect(page.locator(".cs-answer")).toHaveCount(updatedAnswerCount);
      expect(page.url()).toBe(thread);

      await draft.fill(en ? "Write a caption" : "幫我寫文案");
      await draft.press("Enter");
      await expect(page.locator(".cs-answer").last()).toContainText(en ? "Caption ideas" : "貼文開場");
      await expect(page.locator(".cs-answer").last()).not.toContainText(updatedTitle);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      await draft.fill(en
        ? "Launch weekday tea set for nearby university students on Instagram and TikTok, deadline 2026-12-24. Include a caption and shot list."
        : "幫我推廣平日茶餐，對象是附近大學生，平台 Instagram，截止 2026-12-24，需要文案和拍攝清單。");
      await draft.press("Enter");
      const suggestion = page.getByRole("region", { name: en ? "Campaign context suggestion" : "活動背景建議" });
      const suggestedTitle = en ? "Weekday tea set" : "平日茶餐";
      const suggestedAudience = en ? "nearby university students" : "附近大學生";
      await expect(suggestion).toBeVisible();
      await expect(suggestion).toContainText(suggestedTitle);
      await expect(suggestion).toContainText(suggestedAudience);
      await expect(suggestion).toBeInViewport();
      await expect(setup).toBeVisible();
      await expect(page.getByRole("button", { name: en ? `Campaign context: ${suggestedTitle}` : `活動背景：${suggestedTitle}`, exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      await suggestion.getByRole("button", { name: en ? "Review & edit" : "檢視及編輯", exact: true }).click();
      const suggestedDialog = page.getByRole("dialog", { name: en ? "Campaign context" : "活動背景" });
      const suggestedName = suggestedDialog.getByRole("textbox", { name: en ? "Campaign name" : "活動名稱", exact: true });
      await expect(suggestedName).toHaveValue(suggestedTitle);
      await expect(suggestedDialog.getByRole("textbox", { name: en ? "Goal" : "目標", exact: true }))
        .toHaveValue(en ? "Launch weekday tea set" : "推廣平日茶餐");
      await expect(suggestedDialog.getByRole("textbox", { name: en ? "Audience" : "受眾", exact: true }))
        .toHaveValue(suggestedAudience);
      await expect(suggestedDialog.getByRole("textbox", { name: en ? "Channels" : "平台", exact: true }))
        .toHaveValue(en ? "Instagram, TikTok" : "Instagram");
      await expect(suggestedDialog.getByRole("textbox", { name: en ? "Deliverables" : "交付內容", exact: true }))
        .toHaveValue(en ? "Caption, Shot list" : "文案, 拍攝清單");
      await expect(suggestedDialog.getByLabel(en ? "Deadline" : "截止日期", { exact: true })).toHaveValue("2026-12-24");
      const suggestedUpdatedTitle = en ? "Weekday tea set and tasting" : "平日茶餐及試飲";
      await suggestedName.fill(suggestedUpdatedTitle);
      await suggestedDialog.getByRole("button", { name: en ? "Save campaign" : "儲存活動背景", exact: true }).click();
      await expect(suggestedDialog).toHaveCount(0);
      const suggestedActive = button(en ? `Campaign context: ${suggestedUpdatedTitle}` : `活動背景：${suggestedUpdatedTitle}`);
      await expect(suggestedActive).toBeVisible();
      await expect(suggestedActive).toBeFocused();
      await undo.click();
      const keep = dialog.getByRole("button", { name: en ? "Keep" : "保留", exact: true });
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(suggestedActive).toBeVisible();
      await expect(suggestion).toHaveCount(0);
      expect(page.url()).toBe(thread);

      await draft.fill(en ? "Write a caption" : "幫我寫文案");
      await draft.press("Enter");
      await expect(page.locator(".cs-answer").last()).toContainText(
        en ? `Campaign context · ${suggestedUpdatedTitle} · ${suggestedAudience}`
          : `活動背景 · ${suggestedUpdatedTitle} · ${suggestedAudience}`,
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}
