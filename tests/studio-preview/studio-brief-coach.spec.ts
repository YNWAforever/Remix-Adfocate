import { test, expect } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const lang of ["zh", "en"]) {
    test(lang + " brief coach at " + width, async ({ page, baseURL }) => {
      const en = lang === "en";
      await page.setViewportSize({ width, height: width < 400 ? 740 : 860 });
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        return url.origin === baseURL && !url.pathname.startsWith("/api/")
          ? route.continue() : route.abort();
      });
      await page.goto("/creator");
      await expect(page).toHaveTitle("Adfocate · Creator Studio Preview");
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const field = (name: string) => page.getByRole("textbox", { name, exact: true });
      if (en) await button("切換語言").click();
      const start = field(en ? "What would you like to ask?" : "想問甚麼？");
      await start.fill("Weekend café");
      await start.press("Enter");
      const draft = field(en ? "Continue the conversation" : "繼續討論");
      await draft.fill(en ? "Write a caption" : "幫我寫文案");
      await draft.press("Enter");
      const thread = page.url();
      const open = button(en ? "Edit as brief" : "編輯成簡報");
      await expect(open).toBeVisible();
      await draft.fill("Unsent chat note");
      await open.click();
      const editor = page.getByRole("tabpanel", { name: en ? "Brief & output" : "簡報與成果" });
      const second = field(en ? "Section 2" : "段落 2");
      await button(en ? "Add my own idea" : "加入自己的構思").click();
      await expect(second).toBeFocused();
      const coach = page.getByRole("region", { name: en ? "Brief check" : "簡報檢查" });
      await expect(coach).toBeVisible();
      await expect(coach).toContainText(en ? "1 to review" : "1 項要檢視");
      await expect(coach).toContainText(en ? "Section 2 is still empty." : "段落 2 尚未填寫。");
      const review = coach.getByRole("button", { name: en ? "Review Section 2" : "檢視段落 2" });
      await coach.scrollIntoViewIfNeeded();
      await expect(review).toBeInViewport();
      expect(await coach.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

      await button(en ? "Preview brief" : "預覽簡報").click();
      const preview = page.getByRole("article", { name: en ? "Brief preview" : "簡報預覽" });
      await expect(preview).toBeVisible();
      await expect(preview).toContainText(en ? "This section is still empty." : "尚未填寫內容。");
      await expect(coach).toBeVisible();
      await coach.scrollIntoViewIfNeeded();
      await expect(review).toBeInViewport();
      await review.click();
      await expect(preview).not.toBeVisible();
      await expect(second).toBeFocused();
      await expect(second).toHaveValue("");
      await expect(draft).toHaveValue("Unsent chat note");
      expect(page.url()).toBe(thread);

      await second.fill("Hold the closing shot");
      await expect(coach.getByRole("status")).toHaveText(en
        ? "All sections have content. Ready to save as a private brief."
        : "所有段落已有內容，可以保存私人簡報。");
      await expect(coach).not.toContainText(en ? "to review" : "項要檢視");
      expect(await coach.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      expect(await editor.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expect(draft).toHaveValue("Unsent chat note");
      expect(page.url()).toBe(thread);
    });
  }
}
