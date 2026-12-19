import { expect, test } from "@playwright/test";

for (const variant of [
  { en: true, width: 1280 },
  { en: false, width: 375 },
]) {
  test(`${variant.en ? "English" : "Chinese"} adds a saved brief to the current chat at ${variant.width}px`, async ({ page, baseURL }) => {
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
    });
    await page.setViewportSize({ width: variant.width, height: variant.width < 400 ? 740 : 860 });
    await page.goto("/creator");
    if (variant.en) await page.getByRole("button", { name: "切換語言", exact: true }).click();
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const field = (name: string) => page.getByRole("textbox", { name, exact: true });

    const start = field(variant.en ? "What would you like to ask?" : "想問甚麼？");
    await start.fill("Weekend café");
    await start.press("Enter");
    const draft = field(variant.en ? "Continue the conversation" : "繼續討論");
    await draft.fill(variant.en ? "Write a caption" : "幫我寫文案");
    await draft.press("Enter");
    await button(variant.en ? "Edit as brief" : "編輯成簡報").click();
    await field(variant.en ? "Section 1" : "段落 1").fill("Opening scene");
    await button(variant.en ? "Save private brief" : "保存私人簡報").click();
    await expect(page.getByText(variant.en ? "Saved in this preview." : "已儲存到此預覽。")).toBeVisible();
    await button(variant.en ? "Collapse brief" : "收起簡報").click();

    const currentDraft = variant.en ? "Keep my current note" : "保留目前的草稿";
    await draft.fill(currentDraft);
    const thread = page.url();
    await button(variant.en ? "My library" : "作品庫").click();
    const dialog = page.getByRole("dialog", { name: variant.en ? "My library" : "作品庫" });
    await dialog.getByRole("button", { name: /Weekend café/ }).click();
    await expect(dialog.getByRole("link", { name: variant.en ? "Start a new chat from this brief" : "以此簡報開始新對話" })).toBeVisible();
    await dialog.getByRole("button", { name: variant.en ? "Add to this chat draft" : "加入目前對話草稿" }).click();

    await expect(dialog).toHaveCount(0);
    const expected = variant.en
      ? /Keep my current note[\s\S]*Reuse this brief[\s\S]*Opening scene/
      : /保留目前的草稿[\s\S]*重用這份簡報[\s\S]*Opening scene/;
    await expect(draft).toHaveValue(expected);
    await expect(draft).toBeFocused();
    expect(page.url()).toBe(thread);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
