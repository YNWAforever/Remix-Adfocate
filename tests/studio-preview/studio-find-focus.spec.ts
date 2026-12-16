import { expect, test } from "@playwright/test";

for (const en of [true, false]) {
  test((en ? "English" : "Chinese") + " returns focus to Find in chat after Escape and Close", async ({ page, baseURL }) => {
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
    });
    await page.setViewportSize({ width: 320, height: 812 });
    await page.goto("/creator");
    if (en) await page.getByRole("button", { name: "切換語言", exact: true }).click();
    const ask = page.getByRole("textbox", { name: en ? "What would you like to ask?" : "想問甚麼？", exact: true });
    await ask.fill(en ? "Give me three post ideas and a reel script for my café" : "請給我三個貼文點子，並寫短片腳本。");
    await ask.press("Enter");
    await expect(page.getByRole("button", { name: en ? "Copy" : "複製", exact: true })).toBeVisible();
    const draft = page.getByRole("textbox", { name: en ? "Continue the conversation" : "繼續討論", exact: true });
    await draft.fill(en ? "Keep this note" : "保留這段話");
    const trigger = page.getByRole("button", { name: en ? "Find in chat" : "搜尋這段對話", exact: true });
    const dialog = page.getByRole("dialog", { name: en ? "Find in chat" : "搜尋這段對話", exact: true });
    await trigger.click();
    await expect(dialog.getByRole("searchbox", { name: en ? "Search messages" : "搜尋訊息", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(draft).toHaveValue(en ? "Keep this note" : "保留這段話");

    await trigger.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: en ? "Close" : "關閉", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(draft).toHaveValue(en ? "Keep this note" : "保留這段話");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
