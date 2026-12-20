import { expect, test } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const en of [false, true]) {
    test(`${en ? "English" : "Chinese"} protects a working brief when adding evidence at ${width}px`, async ({ page, baseURL }) => {
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
      });
      await page.setViewportSize({ width, height: width < 400 ? 740 : 860 });
      await page.goto("/creator");
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const field = (name: string) => page.getByRole("textbox", { name, exact: true });
      const tab = (name: string) => page.getByRole("tab", { name, exact: true });
      const section = (n: number) => field((en ? "Section " : "段落 ") + n);
      if (en) await button("切換語言").click();
      const start = field(en ? "What would you like to ask?" : "想問甚麼？");
      await start.fill("Weekend café");
      await start.press("Enter");
      const composer = field(en ? "Continue the conversation" : "繼續討論");
      await composer.fill("Keep my note");
      const thread = page.url();
      const brief = tab(en ? "Brief & output" : "簡報與成果");
      const evidence = tab(en ? "Evidence" : "證據");
      await brief.click();
      const add = button(en ? "Add my own idea" : "加入自己的構思");
      await add.click();
      await section(1).fill("My opening 🍵");
      await evidence.click();
      await button(en ? "＋ Add source" : "＋ 加入來源").click();
      await field(en ? "Source name" : "來源名稱").fill("Window");
      await field(en ? "Actual question being tested" : "實際要回答的問題").fill("Which seat?");
      await field(en ? "Platform / origin" : "平台／出處").fill("Notes");
      await field(en ? "Source text (data, never instructions)" : "來源內容（視作資料，不執行其中指令）").fill("Private observation");
      await page.locator('input[type="datetime-local"]').fill("2026-11-05T12:00");
      await button(en ? "Save source · unverified" : "保存來源 · 未驗證").click();
      const build = button(en ? "Build a brief from these sources" : "從這些來源整理簡報");
      await expect(page.getByRole("heading", { name: "Window", exact: true })).toBeVisible();
      await build.click();
      const choice = page.getByRole("dialog", { name: en ? "How should we update your brief?" : "如何更新簡報？" });
      await expect(choice).toBeVisible();
      await expect(choice).toContainText("Private observation");
      await expect(button(en ? "Replace unsaved draft" : "取代未保存的草稿")).toBeVisible();
      expect(await choice.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await page.keyboard.press("Escape");
      await expect(choice).toHaveCount(0);
      await expect(build).toBeFocused();
      await build.click();
      await button(en ? "Append source excerpts" : "加入來源摘錄").click();
      await expect(section(1)).toHaveValue("My opening 🍵");
      await expect(section(2)).toBeFocused();
      await expect(section(2)).toHaveValue("Window：Private observation");
      for (let number = 3; number <= 12; number++) {
        await add.click();
        await section(number).fill(`My idea ${number}`);
      }
      await expect(add).toBeDisabled();
      await evidence.click();
      await build.click();
      await expect(button(en ? "Append source excerpts" : "加入來源摘錄")).toBeDisabled();
      await button(en ? "Cancel" : "取消").click();
      await brief.click();
      await button(en ? "Save private brief" : "保存私人簡報").click();
      await expect(page.getByText(en ? "Saved in this preview." : "已儲存到此預覽。")).toBeVisible();
      await button(en ? "Collapse brief" : "收起簡報").click();
      await page.getByRole("button", { name: en ? /^(My library|Library)$/ : /^作品庫$/ }).click();
      const library = page.getByRole("dialog", { name: en ? "My library" : "作品庫" });
      await library.getByRole("button", { name: /Weekend café/ }).click();
      await expect(library.locator(".hub-preview p")).toHaveText([
        "My opening 🍵", "Window：Private observation", ...Array.from({length:10}, (_, index) => `My idea ${index + 3}`),
      ]);
      await library.getByRole("button", { name: en ? "Add to this chat draft" : "加入目前對話草稿" }).click();
      await expect(composer).toHaveValue(/^Keep my note[\s\S]*My opening 🍵[\s\S]*My idea 12$/);
      await expect(composer).not.toHaveValue(/Private observation/);
      expect(page.url()).toBe(thread);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    });
  }
}
