import { test, expect } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const lang of ["zh", "en"]) {
    test(lang + " memory hub at " + width, async ({ page, baseURL }) => {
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
      await draft.fill(en ? "Write a caption" : "幫我寫文案");
      await draft.press("Enter");
      await expect(button(en ? "Edit as brief" : "編輯成簡報")).toBeVisible();
      await draft.fill(en ? "Remember that I prefer short Cantonese captions." : "記住：我喜歡簡短、親切的廣東話文案。");
      await draft.press("Enter");
      const remember = button(en ? "Remember this" : "記住這個偏好");
      await expect(remember).toBeVisible();
      const thread = page.url();
      await draft.fill("Unsent chat note");

      await remember.click();
      const suggestion = field(en ? "Memory text" : "記憶內容");
      await expect(suggestion).toBeFocused();
      await expect(suggestion).toBeInViewport();
      await expect(suggestion).toHaveValue(en ? "I prefer short Cantonese captions" : "我喜歡簡短、親切的廣東話文案");
      await suggestion.fill("Use short, friendly Cantonese captions.");
      await button(en ? "Save memory" : "儲存記憶").click();
      await expect(page.getByText(en ? "Saved to brand memory." : "已加入品牌記憶。")).toBeVisible();
      await expect(button(en ? "Brand memory · 4" : "品牌記憶 · 4")).toBeVisible();
      await button(en ? "View memory" : "查看記憶").click();

      let dialog = page.getByRole("dialog", { name: en ? "Brand memory" : "品牌記憶" });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText("Use short, friendly Cantonese captions.");
      await expect(dialog).toContainText(en ? "4 active · 1 paused" : "4 則使用中 · 1 則已暫停");
      const addedCard = () => dialog.locator("article").filter({ hasText: "Use short, friendly Cantonese captions." });
      await addedCard().getByRole("button", { name: en ? "Pause" : "暫停" }).click();
      await expect(dialog).toContainText(en ? "3 active · 2 paused" : "3 則使用中 · 2 則已暫停");
      await addedCard().getByRole("button", { name: en ? "Resume" : "恢復" }).click();
      await expect(dialog).toContainText(en ? "4 active · 1 paused" : "4 則使用中 · 1 則已暫停");

      await addedCard().getByRole("button", { name: en ? "Edit" : "編輯" }).click();
      const editor = dialog.getByRole("textbox", { name: en ? "Memory text" : "記憶內容" });
      await editor.fill("Use short, warm Cantonese captions.");
      await dialog.getByRole("button", { name: en ? "Save memory" : "儲存記憶" }).click();
      await expect(dialog).toContainText("Use short, warm Cantonese captions.");

      await dialog.getByRole("button", { name: en ? "Add memory" : "新增記憶" }).click();
      await dialog.getByRole("textbox", { name: en ? "Memory text" : "記憶內容" }).fill("End each post with one clear question.");
      await dialog.getByRole("combobox", { name: en ? "Category" : "分類" }).selectOption("workflow");
      await dialog.getByRole("button", { name: en ? "Save memory" : "儲存記憶" }).click();
      await expect(dialog).toContainText("End each post with one clear question.");
      const manualCard = () => dialog.locator("article").filter({ hasText: "End each post with one clear question." });
      await manualCard().getByRole("button", { name: en ? "Remove" : "移除" }).click();
      await dialog.getByRole("button", { name: en ? "Remove memory" : "移除記憶" }).click();
      await expect(dialog).not.toContainText("End each post with one clear question.");

      const toggle = dialog.getByRole("checkbox", { name: en ? "Use in chats" : "在對話中使用" });
      await toggle.click();
      await expect(toggle).not.toBeChecked();
      await expect(dialog).toContainText(en ? "Memory is off." : "記憶已暫停。");
      const bounds = await dialog.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return { left: rect.left, right: rect.right, width: innerWidth, overflow: el.scrollWidth - el.clientWidth };
      });
      expect(bounds.left).toBeGreaterThanOrEqual(-1);
      expect(bounds.right).toBeLessThanOrEqual(bounds.width + 1);
      expect(bounds.overflow).toBeLessThanOrEqual(1);
      await dialog.getByRole("button", { name: en ? "Close" : "關閉" }).click();
      await expect(dialog).not.toBeVisible();
      await expect(button(en ? "Memory paused" : "記憶已暫停")).toBeVisible();
      await expect(draft).toHaveValue("Unsent chat note");
      expect(page.url()).toBe(thread);

      await button(en ? "Memory paused" : "記憶已暫停").click();
      dialog = page.getByRole("dialog", { name: en ? "Brand memory" : "品牌記憶" });
      await expect(dialog).toBeVisible();
      const reopenedToggle = dialog.getByRole("checkbox", { name: en ? "Use in chats" : "在對話中使用" });
      await reopenedToggle.click();
      await expect(reopenedToggle).toBeChecked();
      await expect(dialog).not.toContainText("Memory is off.");
      await dialog.getByRole("button", { name: en ? "Close" : "關閉" }).click();
      await expect(button(en ? "Brand memory · 4" : "品牌記憶 · 4")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expect(draft).toHaveValue("Unsent chat note");
      expect(page.url()).toBe(thread);
      await draft.fill(en ? "Write another caption" : "再寫一篇文案");
      await draft.press("Enter");
      await expect(page.getByText(en
        ? "Sample memory used · Use short, warm Cantonese captions."
        : "示例使用的品牌記憶 · Use short, warm Cantonese captions.", { exact: true })).toBeVisible();
      expect(page.url()).toBe(thread);
    });
  }
}
