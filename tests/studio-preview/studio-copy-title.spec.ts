import { expect, test } from "@playwright/test";

for (const en of [true, false]) {
  test((en ? "English" : "Chinese") + " renames the thread from the latest turn", async ({ page, baseURL }) => {
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
    });
    await page.goto("/creator");
    if (en) await page.getByRole("button", { name: "切換語言", exact: true }).click();
    const ask = page.getByRole("textbox", { name: en ? "What would you like to ask?" : "想問甚麼？", exact: true });
    await ask.fill(en ? "Weekend café" : "週末咖啡店");
    await ask.press("Enter");
    await page.getByRole("button", { name: en ? /A Open with the first pour-over/ : /A 用第一杯手沖咖啡/ }).click();
    await page.getByRole("button", { name: en ? "Send" : "送出", exact: true }).click();
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toHaveText(en ? "Weekend café" : "週末咖啡店");
    await page.getByRole("button", { name: en ? "Describe this thread" : "依對話重新命名", exact: true }).click();
    await expect(heading).toHaveText(en ? "Open with the first pour-over of the day" : "用第一杯手沖咖啡的香氣做開場");
  });
}
