import { expect, test } from "@playwright/test";

for (const en of [true, false]) {
  test((en ? "English" : "Chinese") + " copies rendered reply text without Markdown markers", async ({ page, baseURL }) => {
    await page.addInitScript(() => {
      const holder = window as typeof window & { __studioCopied?: string[] };
      holder.__studioCopied = [];
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: async (text: string) => { holder.__studioCopied!.push(text); } },
      });
    });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
    });
    await page.goto("/creator");
    if (en) await page.getByRole("button", { name: "切換語言", exact: true }).click();
    const ask = page.getByRole("textbox", { name: en ? "What would you like to ask?" : "想問甚麼？", exact: true });
    await ask.fill(en ? "Give me three post ideas and a reel script for my café" : "請給我三個貼文點子，並寫短片腳本。");
    await ask.press("Enter");
    const copyButton = page.getByRole("button", { name: en ? "Copy" : "複製", exact: true });
    await expect(copyButton).toBeVisible();
    await copyButton.click();
    await expect(page.getByText(en ? "Copied" : "已複製", { exact: true })).toBeVisible();
    const copied = await page.evaluate(() =>
      (window as typeof window & { __studioCopied?: string[] }).__studioCopied ?? []);
    expect(copied).toHaveLength(1);
    const text = copied[0];
    expect(text).toContain(en ? "Three post ideas" : "三個貼文點子");
    expect(text).toContain(en ? "30-second reel script" : "30 秒短片腳本");
    expect(text).toContain("1. ");
    expect(text).toContain("• ");
    expect(text).not.toContain("**");
    expect(text).not.toMatch(/^#|^- /m);
  });
}
