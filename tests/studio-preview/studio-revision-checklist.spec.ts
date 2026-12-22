import { expect, test } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const en of [false, true]) {
    test(`${en ? "English" : "Chinese"} revision checklist checks a requested change, hands it to Studio and keeps progress at ${width}px`, async ({ page, baseURL }) => {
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
      if (en) await button("切換語言").click();
      const ownDraft = en ? "Keep my unsent idea" : "保留我未送出的想法";
      const start = page.getByRole("textbox", { name: en ? "What would you like to ask?" : "想問甚麼？", exact: true });
      await start.fill(ownDraft);
      const snapshot = page.getByRole("region", { name: en ? "Your growth snapshot" : "你的成長快照" });
      const toggle = snapshot.getByRole("button", { name: new RegExp(en ? "Before you resubmit" : "重新提交前核對") });
      await expect(toggle).toBeVisible();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(toggle).toContainText(en ? "0 of 2 changes checked" : "已核對 0/2 項修改");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(snapshot).toContainText("New drink opening · Reel");
      await expect(snapshot).toContainText(en ? "Round 2" : "第 2 輪");
      await expect(snapshot).toContainText(en ? "reply by 2026-12-22" : "回覆期限 2026-12-22");
      const firstText = en ? "Identify the paid partnership clearly." : "清楚標明付費合作關係。";
      const secondText = en ? "Show the full product before the final call to action." : "在最後行動邀請前展示完整產品。";
      const first = snapshot.getByRole("checkbox", { name: firstText, exact: true });
      const second = snapshot.getByRole("checkbox", { name: secondText, exact: true });
      await expect(first).not.toBeChecked();
      await expect(second).not.toBeChecked();
      await first.click();
      await expect(first).toBeChecked();
      await expect(toggle).toContainText(en ? "1 of 2 changes checked" : "已核對 1/2 項修改");

      const secondItem = snapshot.getByRole("listitem").filter({ hasText: secondText });
      await secondItem.getByRole("button", { name: en ? "Ask Studio for help" : "請 Studio 幫我", exact: true }).click();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      const checklistPrompt = await start.inputValue();
      expect(checklistPrompt).toMatch(en ? /^Keep my unsent idea\nHelp me address one reviewer-requested change/ : /^保留我未送出的想法\n請幫我處理一項品牌審核指出嘅修改/);
      expect(checklistPrompt).toContain(secondText);
      expect(checklistPrompt).toContain(en ? "do not invent promotions, prices, qualifications or results" : "唔好自行加入優惠、價格、資歷或效果承諾");
      await button(en ? "Undo" : "還原").click();
      await expect(start).toHaveValue(ownDraft);
      await toggle.click();
      await expect(first).toBeChecked();
      await expect(toggle).toContainText(en ? "1 of 2 changes checked" : "已核對 1/2 項修改");
      await secondItem.getByRole("button", { name: en ? "Ask Studio for help" : "請 Studio 幫我", exact: true }).click();
      await expect(start).toHaveValue(checklistPrompt);

      const startUrl = page.url();
      await start.press("Enter");
      const answer = page.locator(".cs-answer").last();
      await expect(answer).toBeVisible({ timeout: 15000 });
      await expect(answer).toContainText(en ? "Requested change · New drink opening · Reel" : "審核修改 · New drink opening · Reel");
      await expect(answer).toContainText(secondText);
      await expect(answer).toContainText(en ? "resubmit in Missions yourself" : "自行去任務頁重新提交");
      expect(page.url()).not.toBe(startUrl);
      expect(page.url()).toContain("?c=");

      const threadUrl = page.url();
      const threadChecklist = page.locator("form.cs-composer .cs-chk-thread");
      await expect(threadChecklist).toBeVisible();
      const threadToggle = threadChecklist.getByRole("button", { name: new RegExp(en ? "Before you resubmit" : "重新提交前核對") });
      await expect(threadToggle).toHaveAttribute("aria-expanded", "false");
      await expect(threadToggle).toContainText(en ? "1 of 2 changes checked" : "已核對 1/2 項修改");
      const threadDraft = page.getByRole("textbox", { name: en ? "Continue the conversation" : "繼續討論", exact: true });
      const followUpDraft = en ? "Keep this follow-up note" : "保留這段跟進筆記";
      await threadDraft.fill(followUpDraft);
      await threadToggle.click();
      await expect(threadChecklist.getByRole("checkbox", { name: firstText, exact: true })).toBeChecked();
      const threadSecond = threadChecklist.getByRole("checkbox", { name: secondText, exact: true });
      await expect(threadSecond).not.toBeChecked();
      await threadSecond.click();
      await expect(threadToggle).toContainText(en ? "All 2 changes checked" : "已核對全部 2 項修改");
      const threadSecondItem = threadChecklist.getByRole("listitem").filter({ hasText: secondText });
      await threadSecondItem.getByRole("button", { name: en ? "Ask Studio for help" : "請 Studio 幫我", exact: true }).click();
      await expect(threadToggle).toHaveAttribute("aria-expanded", "false");
      const threadPrompt = await threadDraft.inputValue();
      expect(threadPrompt).toContain(followUpDraft + String.fromCharCode(10) + (en ? "Help me address one reviewer-requested change" : "請幫我處理一項品牌審核指出嘅修改"));
      expect(threadPrompt).toContain(secondText);
      await button(en ? "Undo addition" : "復原加入").click();
      await expect(threadDraft).toHaveValue(followUpDraft);
      await threadToggle.click();
      await expect(threadToggle).toContainText(en ? "All 2 changes checked" : "已核對全部 2 項修改");
      expect(page.url()).toBe(threadUrl);
      expect(errors).toEqual([]);
      expect(await threadChecklist.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}