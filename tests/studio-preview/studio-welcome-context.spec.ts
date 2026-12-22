import { expect, test } from "@playwright/test";

for (const en of [true, false]) {
  test((en ? "English" : "Chinese") + " shows brand context before typing", async ({ page, baseURL }) => {
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
    });
    await page.goto("/creator");
    if (en) await page.getByRole("button", { name: "切換語言", exact: true }).click();
    await expect(page.getByRole("button", { name: en ? "Set up your brand" : "設定你的品牌", exact: true })).toBeVisible();
    await expect(page.getByRole("textbox", { name: en ? "What would you like to ask?" : "想問甚麼？", exact: true })).toBeVisible();
  });
}
