import { expect, test } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const en of [false, true]) {
    test(`${en ? "English" : "Chinese"} Sponsor Kit edits, copies, downloads, resets and drafts outreach at ${width}px`, async ({ page, context, baseURL }) => {
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("dialog", dialog => void dialog.accept());
      await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL });
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
      });
      await page.setViewportSize({ width, height: width < 400 ? 740 : 860 });
      await page.goto("/creator");
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      if (en) await button("切換語言").click();
      const start = page.getByRole("textbox", { name: en ? "What would you like to ask?" : "想問甚麼？", exact: true });
      await start.fill(en ? "Keep my unsent idea" : "保留我未送出的想法");
      const unsentDraft = await start.inputValue();
      const snapshot = page.getByRole("region", { name: en ? "Your growth snapshot" : "你的成長快照" });
      const toggle = snapshot.getByRole("button", { name: new RegExp(en ? "Sponsor kit.*Draft · 3/4 evidence items ready" : "品牌合作簡介.*草稿 · 已齊備 3/4 項證明") });
      await expect(toggle).toBeVisible();
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      const editor = snapshot.getByRole("textbox", { name: en ? "Sponsor introduction" : "品牌合作簡介文字", exact: true });
      const suggested = await editor.inputValue();
      expect(suggested).toContain(en ? "I create content about 咖啡, 生活." : "我主要創作咖啡、生活內容。");
      expect(suggested).not.toContain("islandcoffee.hk");
      await expect(snapshot.getByRole("note")).toContainText(en ? "Draft only" : "只係草稿");
      const evidence = snapshot.getByRole("list", { name: en ? "Evidence list" : "證明清單" });
      await expect(evidence.getByRole("listitem")).toHaveCount(4);
      await expect(evidence.getByText(en ? "To add" : "待補", { exact: true })).toHaveCount(1);
      const own = en ? "I create coffee stories in Hong Kong and only cite verified results." : "我係香港咖啡創作者，只會引用已核實嘅資料。";
      await editor.fill(own);
      await expect(snapshot.getByText(en ? "Edited" : "已修改", { exact: true })).toBeVisible();
      await snapshot.getByRole("button", { name: en ? "Copy introduction" : "複製簡介", exact: true }).click();
      await expect(snapshot.getByRole("status")).toContainText(en ? "Introduction copied" : "已複製簡介");
      const download = snapshot.getByRole("link", { name: en ? "Download text" : "下載文字", exact: true });
      await expect(download).toHaveAttribute("download", "creator-sponsor-introduction.txt");
      expect(decodeURIComponent((await download.getAttribute("href")) ?? "")).toContain(own);
      await expect(start).toHaveValue(en ? "Keep my unsent idea" : "保留我未送出的想法");
      await snapshot.getByRole("button", { name: en ? "Reset" : "還原建議", exact: true }).click();
      await expect(editor).toHaveValue(suggested);
      await expect(snapshot.getByRole("status")).toHaveCount(0);
      await editor.fill(own);
      await snapshot.getByRole("button", { name: en ? "Draft outreach in Studio" : "請 Studio 幫我寫合作邀請", exact: true }).click();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      const outreachPrompt = await start.inputValue();
      expect(outreachPrompt).toContain(unsentDraft + String.fromCharCode(10) + (en ? "Help me draft a short, honest sponsor outreach message" : "請幫我寫一段簡短、真實嘅品牌合作邀請訊息"));
      expect(outreachPrompt).toContain(own);
      expect(outreachPrompt).toContain(en ? "Unresolved evidence gaps: Verified social account." : "尚未齊備嘅證明：已驗證社群帳號。");
      await button(en ? "Undo" : "還原").click();
      await expect(start).toHaveValue(unsentDraft);
      await toggle.click();
      await expect(editor).toHaveValue(own);
      expect(await snapshot.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await snapshot.getByRole("button", { name: en ? "Draft outreach in Studio" : "請 Studio 幫我寫合作邀請", exact: true }).click();
      await expect(start).toHaveValue(outreachPrompt);
      await start.press("Enter");
      const answer = page.locator(".cs-answer").last();
      await expect(answer).toBeVisible({ timeout: 15000 });
      await expect(answer).toContainText(en ? "Sponsor outreach draft · working copy" : "品牌合作邀請 · 工作草稿");
      await expect(answer).toContainText(en ? "[brand name]" : "[品牌名稱]");
      await expect(answer).toContainText(en ? "Resolve the outstanding evidence first: Verified social account." : "先處理尚未齊備嘅證明：已驗證社群帳號。");
      await expect(answer).toContainText("186");
      await expect(answer).not.toContainText("islandcoffee.hk");
      expect(page.url()).toContain("?c=");
      expect(errors).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}