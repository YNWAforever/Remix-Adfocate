import { expect, test } from "@playwright/test";

for (const width of [320, 375]) {
  for (const en of [true, false]) {
    test(`${en ? "English" : "Chinese"} chat notes at ${width}px`, async ({ page, baseURL }) => {
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
      });
      await page.setViewportSize({ width, height: 820 });
      await page.goto("/creator");
      if (en) await page.getByRole("button", { name: "切換語言", exact: true }).click();
      const start = page.getByRole("textbox", { name: en ? "What would you like to ask?" : "想問甚麼？", exact: true });
      await start.fill(en ? "Give me three post ideas and a reel script for my café" : "請給我三個貼文點子，並寫短片腳本。");
      await start.press("Enter");
      const thread = page.url();
      const passage = page.locator(".cs-markdown strong").first();
      await expect(passage).toBeVisible();
      const passageText = ((await passage.textContent()) ?? "").trim();
      expect(passageText).not.toBe("");
      await passage.evaluate(element => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const selection = window.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
      });
      await page.getByRole("button", { name: en ? "Keep as note" : "保留為筆記", exact: true }).last().click();
      await expect(page.getByText(en ? "Added to Chat notes." : "已加入對話筆記。", { exact: true })).toBeVisible();
      await page.getByRole("tab", { name: en ? "Notes" : "筆記", exact: true }).click();
      const note = page.getByRole("textbox", { name: en ? "Note 1" : "筆記 1", exact: true });
      await expect(note).toBeVisible();
      await expect(note).toHaveValue(passageText);
      const edited = en ? "Keep the warm opening for Friday." : "週五保留親切的開場。";
      await note.fill(edited);
      await page.getByRole("button", { name: en ? "Add to message" : "加入對話", exact: true }).click();
      await expect(page.getByRole("tab", { name: en ? "Chat" : "討論", exact: true })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("textbox", { name: en ? "Continue the conversation" : "繼續討論", exact: true })).toHaveValue(edited);

      await page.getByRole("tab", { name: en ? "Notes" : "筆記", exact: true }).click();
      await page.getByRole("button", { name: en ? "Remove" : "移除", exact: true }).click();
      await expect(page.getByText(en ? "One note removed." : "已移除一則筆記。", { exact: true })).toBeVisible();
      await expect(note).toHaveCount(0);
      await page.getByRole("button", { name: en ? "Undo" : "復原", exact: true }).click();
      await expect(page.getByRole("textbox", { name: en ? "Note 1" : "筆記 1", exact: true })).toHaveValue(edited);
      expect(page.url()).toBe(thread);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}
