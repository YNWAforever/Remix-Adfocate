import { expect, test } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const en of [false, true]) {
    test(`${en ? "English" : "Chinese"} compares post medians and asks about the selected metric at ${width}px`, async ({ page, baseURL }) => {
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
      });
      await page.setViewportSize({ width, height: width < 400 ? 740 : 860 });
      await page.goto("/creator");
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      if (en) await button("切換語言").click();
      const start = page.getByRole("textbox", { name: en ? "What would you like to ask?" : "想問甚麼？" });
      const draft = en ? "My mission draft" : "保留我嘅任務草稿";
      await start.fill(draft);
      const home = page.url();
      const title = en ? "Compare posts" : "比較貼文";
      const compare = button(title);
      const panel = page.getByRole("region", { name: title });
      await compare.press("Enter");
      await expect(panel).toContainText(en ? "32 more interactions per post" : "每篇多 32 次互動");
      await button(en ? "Likes" : "讚好").click();
      await expect(panel).toContainText(en ? "26 more likes per post" : "每篇多 26 個讚好");
      await button(en ? "Comments" : "留言").click();
      await expect(panel).toContainText(en ? "7 more comments per post" : "每篇多 7 個留言");
      expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await expect(start).toHaveValue(draft);
      const ask = button(en ? "Ask what to try next" : "請 Studio 建議下一步");
      await ask.click();
      await expect(start).toBeFocused();
      await expect(start).toHaveValue(en ? /^My mission draft\nCompare comments/ : /^保留我嘅任務草稿\n比較.*留言中位數/);
      expect(page.url()).toBe(home);
      await button(en ? "Undo" : "還原").click();
      await expect(start).toHaveValue(draft);
      await compare.click();
      await expect(button(en ? "Comments" : "留言")).toHaveAttribute("aria-pressed", "true");
      await ask.click();
      await start.press("Enter");
      const answer = page.locator(".cs-answer").last();
      await expect(answer).toContainText(en ? "7 more comments per post" : "每篇多 7 個留言");
      await expect(answer).toContainText(en ? "one specific question" : "一個具體問題");
      expect(page.url()).toContain("?c=");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });

    test(`${en ? "English" : "Chinese"} growth snapshot turns stored results into editable questions at ${width}px`, async ({ page, baseURL }) => {
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("dialog", dialog => void dialog.accept());
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
      });
      await page.setViewportSize({ width, height: width < 400 ? 740 : 860 });
      await page.goto("/creator");
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const field = (name: string) => page.getByRole("textbox", { name, exact: true });
      if (en) await button("切換語言").click();
      const start = field(en ? "What would you like to ask?" : "想問甚麼？");
      const snapshot = page.getByRole("region", { name: en ? "Your growth snapshot" : "你的成長快照" });
      await expect(snapshot).toBeVisible();
      await expect(snapshot).toContainText(en ? "Sample data" : "示例資料");
      await expect(snapshot.getByRole("button", { name: new RegExp(en ? "Recent performance" : "最近內容表現") })).toContainText("186");
      await expect(snapshot.getByRole("button", { name: new RegExp(en ? "Brand feedback" : "品牌任務評語") })).toContainText(en ? "2 requested changes" : "2 項修改");
      await expect(snapshot.getByRole("button", { name: new RegExp(en ? "Sponsor readiness" : "品牌合作準備") })).toContainText(en ? "3 of 4" : "3/4");
      await expect(snapshot.getByRole("button", { name: new RegExp(en ? "Trends & keywords" : "趨勢與關鍵字") })).toContainText(en ? "3 matching Hong Kong signals" : "3 個相符訊號");
      expect(await snapshot.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

      // A question adds to an existing unsent draft and can be undone.
      const ownDraft = en ? "My own note" : "我自己的筆記";
      await start.fill(ownDraft);
      await snapshot.getByRole("button", { name: new RegExp(en ? "Recent performance" : "最近內容表現") }).click();
      await expect(start).toHaveValue(en ? "My own note\nWhat's working in my recent content?" : "我自己的筆記\n我最近邊啲內容表現最好？");
      await expect(start).toBeFocused();
      await button(en ? "Undo" : "還原").click();
      await expect(start).toHaveValue(ownDraft);

      for (const step of ["performance", "feedback", "sponsor", "signals"] as const) {
        const current = page.getByRole("region", { name: en ? "Your growth snapshot" : "你的成長快照" });
        if (!(await current.isVisible())) await page.getByRole("link", { name: en ? "New chat" : "新對話", exact: true }).click();
        const row = en
          ? ({ performance: "Recent performance", feedback: "Brand feedback", sponsor: "Sponsor readiness", signals: "Trends & keywords" } as const)[step]
          : ({ performance: "最近內容表現", feedback: "品牌任務評語", sponsor: "品牌合作準備", signals: "趨勢與關鍵字" } as const)[step];
        await current.getByRole("button", { name: new RegExp(row) }).click();
        await expect(start).toBeFocused();
        const prompt = await start.inputValue();
        expect(prompt).not.toBe("");
        await start.press("Enter");
        const answer = page.locator(".cs-answer").last();
        await expect(answer).toBeVisible({ timeout: 15000 });
        if (step === "performance") {
          await expect(answer).toContainText(en ? "186 public interactions" : "186 次公開互動");
          await expect(answer).toContainText(en ? "83 public interactions" : "83 次公開互動");
          await expect(answer).toContainText(en ? "does not include views, shares or saves" : "未提供觀看次數、分享或珍藏");
          await expect(answer).toContainText(en ? "Snapshot freshness" : "快照新鮮度");
          await expect(answer).toContainText(en ? "about 24 hours old" : "約 24 小時前");
          await expect(answer).toContainText(en ? "Check again after your next post or in a few days." : "發佈下一篇內容或者過幾日後再同步");
        } else if (step === "feedback") {
          await expect(answer).toContainText(en ? "Changes requested before resubmission" : "再次提交前要處理的修改");
          await expect(answer).toContainText(en ? "Identify the paid partnership clearly." : "清楚標明付費合作關係。");
          await expect(answer).toContainText(en ? "Show the full product before the final call to action." : "在最後行動邀請前展示完整產品。");
          await expect(answer).toContainText(en ? "reply by 2026-12-22" : "回覆期限 2026-12-22");
          await expect(answer).toContainText(en ? "Add on-screen captions" : "加上字幕");
          await expect(answer).toContainText(en ? "Reviewed 3 submissions" : "已審核 3 次提交");
          const feedbackText = await answer.innerText();
          expect(feedbackText.match(en ? /Next step/g : /下一步/g) ?? []).toHaveLength(1);
          expect(feedbackText).not.toContain(en ? "Turn the latest note into a short checklist" : "將最近呢段評語變成下一次提交前嘅檢查清單");
        } else if (step === "sponsor") {
          await expect(answer).toContainText(en ? "3 of 4 sponsorship readiness steps" : "已完成 3/4 項品牌合作準備");
          await expect(answer).toContainText(en ? "does not decide mission eligibility" : "唔保證品牌");
        } else {
          await expect(answer).toContainText(en ? "880 searches" : "880 次搜尋");
          await expect(answer).toContainText(en ? "128 mentions" : "128 次提及");
          await expect(answer).toContainText(en ? "Mention counts are not search volume" : "提及次數唔等於搜尋量");
          await expect(answer).toContainText(en ? "not live market data" : "唔係即時市場數據");
        }
      }
      expect(errors).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}
