import { expect, test } from "@playwright/test";

for (const en of [true, false]) {
  test((en ? "English" : "Chinese") + " renames a chat manually while keeping the draft", async ({ page, baseURL }) => {
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
    });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/creator");
    if (en) await page.getByRole("button", { name: "切換語言", exact: true }).click();
    const ask = page.getByRole("textbox", { name: en ? "What would you like to ask?" : "想問甚麼？", exact: true });
    await ask.fill(en ? "Weekend café" : "週末咖啡店");
    await ask.press("Enter");
    await page.getByRole("button", { name: en ? /A Open with the first pour-over/ : /A 用第一杯手沖咖啡/ }).click();
    await page.getByRole("button", { name: en ? "Send" : "送出", exact: true }).click();
    const heading = page.getByRole("heading", { level: 1 });
    const original = en ? "Weekend café" : "週末咖啡店";
    const renamed = en ? "Weekend café launch" : "週末咖啡店開張短片";
    await expect(heading).toHaveText(original);
    const draft = page.getByRole("textbox", { name: en ? "Continue the conversation" : "繼續討論", exact: true });
    await draft.fill(en ? "Keep this draft" : "保留這份草稿");
    const trigger = page.getByRole("button", { name: (en ? "Rename chat: " : "重新命名對話：") + original, exact: true });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: en ? "Rename chat" : "重新命名對話", exact: true });
    const input = dialog.getByRole("textbox", { name: en ? "Chat title" : "對話標題", exact: true });
    await expect(input).toHaveValue(original);
    await expect(input).toBeFocused();
    await input.fill("   ");
    await dialog.getByRole("button", { name: en ? "Save title" : "儲存標題", exact: true }).click();
    await expect(dialog.getByRole("alert")).toHaveText(en ? "Enter a title for this chat." : "請輸入對話標題。");
    await input.fill(renamed);
    await input.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(heading).toHaveText(renamed);
    const renamedTrigger = page.getByRole("button", { name: (en ? "Rename chat: " : "重新命名對話：") + renamed, exact: true });
    await expect(renamedTrigger).toBeFocused();
    await expect(draft).toHaveValue(en ? "Keep this draft" : "保留這份草稿");

    await page.setViewportSize({ width: 320, height: 812 });
    await renamedTrigger.click();
    await expect(input).toHaveValue(renamed);
    await expect(input).toBeFocused();
    await input.fill(en ? "Do not save this title" : "不要儲存這個標題");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(renamedTrigger).toBeFocused();
    await expect(heading).toHaveText(renamed);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
