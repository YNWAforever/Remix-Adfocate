import { expect, test } from "@playwright/test";

for (const variant of [
  { en: true, width: 1280 },
  { en: false, width: 375 },
]) {
  test(`${variant.en ? "English" : "Chinese"} searches saved briefs at ${variant.width}px`, async ({ page, baseURL }) => {
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
    });
    await page.setViewportSize({ width: variant.width, height: variant.width < 400 ? 740 : 860 });
    await page.goto("/creator");
    if (variant.en) await page.getByRole("button", { name: "切換語言", exact: true }).click();
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const field = (name: string) => page.getByRole("textbox", { name, exact: true });
    const startLabel = variant.en ? "What would you like to ask?" : "想問甚麼？";
    const chatLabel = variant.en ? "Continue the conversation" : "繼續討論";
    const newChat = variant.en ? "New chat" : "新對話";
    const firstTitle = variant.en ? "Weekend café" : "週末咖啡店";
    const secondTitle = variant.en ? "Tea notes" : "茶香筆記";

    async function saveBrief(title: string) {
      await field(startLabel).fill(title);
      await field(startLabel).press("Enter");
      await field(chatLabel).fill(variant.en ? "Write a caption" : "幫我寫文案");
      await field(chatLabel).press("Enter");
      await button(variant.en ? "Edit as brief" : "編輯成簡報").click();
      await button(variant.en ? "Save private brief" : "保存私人簡報").click();
      await expect(page.getByText(variant.en ? "Saved in this preview." : "已儲存到此預覽。")).toBeVisible();
      await button(variant.en ? "Collapse brief" : "收起簡報").click();
    }

    await saveBrief(firstTitle);
    await page.getByRole("link", { name: newChat, exact: true }).click();
    await saveBrief(secondTitle);
    await button(variant.en ? "My library" : "作品庫").click();
    const dialog = page.getByRole("dialog", { name: variant.en ? "My library" : "作品庫" });
    const search = dialog.getByRole("searchbox", { name: variant.en ? "Search saved briefs" : "搜尋已存簡報", exact: true });
    await expect(search).toBeVisible();
    await expect(dialog.getByRole("button", { name: new RegExp(firstTitle) })).toBeVisible();
    await expect(dialog.getByRole("button", { name: new RegExp(secondTitle) })).toBeVisible();

    await search.fill(variant.en ? "tea" : "茶香");
    await expect(dialog.getByRole("button", { name: new RegExp(secondTitle) })).toBeVisible();
    await expect(dialog.getByRole("button", { name: new RegExp(firstTitle) })).toHaveCount(0);
    await expect(search).toBeFocused();
    await search.fill(variant.en ? "missing" : "不存在");
    await expect(dialog.getByText(variant.en ? "No matching saved briefs" : "沒有符合的已存簡報", { exact: true })).toBeVisible();

    await search.fill("");
    await expect(dialog.getByRole("button", { name: new RegExp(firstTitle) })).toBeVisible();
    await expect(dialog.getByRole("button", { name: new RegExp(secondTitle) })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
