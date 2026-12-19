import { expect, test } from "@playwright/test";

for (const variant of [
  { en: true, width: 1280 },
  { en: false, width: 375 },
]) {
  test(`${variant.en ? "English" : "Chinese"} searches all chats at ${variant.width}px`, async ({ page, baseURL }) => {
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
    });
    await page.setViewportSize({ width: variant.width, height: variant.width < 400 ? 740 : 860 });
    await page.goto("/creator");
    if (variant.en) await page.getByRole("button", { name: "切換語言", exact: true }).click();

    const startLabel = variant.en ? "What would you like to ask?" : "想問甚麼？";
    const chatLabel = variant.en ? "Continue the conversation" : "繼續討論";
    const newChat = variant.en ? "New chat" : "新對話";
    const firstTitle = variant.en ? "Weekend café" : "週末咖啡店";
    const secondTitle = variant.en ? "Coffee tasting launch" : "咖啡試飲活動";
    const firstPrompt = firstTitle;
    const secondPrompt = secondTitle;

    const start = page.getByRole("textbox", { name: startLabel, exact: true });
    await start.fill(firstPrompt);
    await start.press("Enter");
    await expect(page.getByRole("textbox", { name: chatLabel, exact: true })).toBeVisible();

    await page.getByRole("link", { name: newChat, exact: true }).click();
    const secondStart = page.getByRole("textbox", { name: startLabel, exact: true });
    await secondStart.fill(secondPrompt);
    await secondStart.press("Enter");
    await expect(page.getByRole("textbox", { name: chatLabel, exact: true })).toBeVisible();

    if (!variant.en) await page.getByRole("button", { name: "開啟選單", exact: true }).click();
    const historyScope = variant.width < 400 ? page.getByRole("dialog") : page.locator(".cs-rail");
    const search = page.getByRole("searchbox", { name: variant.en ? "Search chats" : "搜尋對話", exact: true });
    await expect(search).toBeVisible();
    await search.fill(variant.en ? "tasting" : "試飲");
    await expect(page.getByRole("link", { name: secondTitle, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: firstTitle, exact: true })).toHaveCount(0);
    await expect(search).toHaveValue(variant.en ? "tasting" : "試飲");

    await search.fill(variant.en ? "no matching chat" : "沒有這個對話");
    await expect(historyScope.getByText(variant.en ? "No matches" : "沒有符合的對話", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: secondTitle, exact: true })).toHaveCount(0);

    await search.fill("");
    await expect(page.getByRole("link", { name: firstTitle, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: secondTitle, exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
