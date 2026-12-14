import { expect, test } from "@playwright/test";

for (const en of [true, false]) {
  test((en ? "English" : "Chinese") + " suggests the natural next skill in the same thread", async ({ page, baseURL }) => {
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
    });
    await page.goto("/creator");
    if (en) await page.getByRole("button", { name: "切換語言", exact: true }).click();
    const ask = page.getByRole("textbox", { name: en ? "What would you like to ask?" : "想問甚麼？", exact: true });
    await ask.fill(en ? "Write an Instagram caption for a café" : "幫我寫咖啡店的 IG 文案");
    await ask.press("Enter");
    // The first reply offers three starting angles.
    await page.getByRole("button", { name: en ? "A Open with the first pour-over of the day" : "A 用第一杯手沖咖啡的香氣做開場", exact: true }).click();
    await page.getByRole("button", { name: en ? "Send" : "送出", exact: true }).click();
    // Picking a starter returns a script. That answer should propose the shot list.
    await expect(page.getByText(en ? /30-second reel/ : /30 秒短片/)).toBeVisible();
    const thread = page.url();
    const suggestion = page.getByRole("button", { name: en ? "Build the shot list" : "整理拍攝清單", exact: true });
    await expect(suggestion).toBeVisible();
    await expect(suggestion).toHaveClass(/cs-next-skill/);
    // The chip stages a follow-up. It must not send or leave the thread.
    await suggestion.click();
    const composer = page.getByRole("textbox", { name: en ? "Continue the conversation" : "繼續討論", exact: true });
    await expect(composer).toHaveValue(en ? "Build the shot list" : "整理拍攝清單");
    expect(page.url()).toBe(thread);
    // The creator's chat reply is still present and the message was not sent.
    await expect(page.getByText(en ? /30-second reel/ : /30 秒短片/)).toBeVisible();
  });
}
