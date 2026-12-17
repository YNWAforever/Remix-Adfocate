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
      await expect(draft).toHaveValue("Keep this note");
      await expect(page.locator(".cs-answer")).toHaveCount(updatedAnswerCount);
      expect(page.url()).toBe(thread);

      await draft.fill(en ? "Write a caption" : "幫我寫文案");
      await draft.press("Enter");
      await expect(page.locator(".cs-answer").last()).toContainText(en ? "Caption ideas" : "貼文開場");
      await expect(page.locator(".cs-answer").last()).not.toContainText(updatedTitle);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}
