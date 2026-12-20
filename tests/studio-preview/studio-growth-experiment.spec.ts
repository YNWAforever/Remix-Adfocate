import { expect, test } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const en of [false, true]) {
    test(`${en ? "English" : "Chinese"} growth experiment chooses, edits, confirms, hands off to Studio and records an outcome at ${width}px`, async ({ page, baseURL }) => {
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
      const toggle = snapshot.getByRole("button", { name: new RegExp(en ? "Next small experiment" : "下一個小實驗") });
      await expect(toggle).toBeVisible();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      const editor = snapshot.getByRole("textbox", { name: en ? "Experiment action" : "實驗內容", exact: true });
      await expect(editor).toHaveValue(en ? /New drink opening · Reel/ : /New drink opening · Reel/);
      await snapshot.getByRole("radio", { name: en ? /Answer one real audience question/ : /回答一個真實受眾問題/ }).click();
      await expect(editor).toHaveValue(en ? /Open the comments on your strongest recent post/ : /打開最高互動近期貼文嘅留言/);
      const ownAction = en ? "Use my own café clip to answer one real viewer question this week." : "用我自己拍嘅咖啡片段，今週回答一條真實觀眾問題。";
      await editor.fill(ownAction);
      await expect(start).toHaveValue(ownDraft);
      await snapshot.getByRole("button", { name: en ? "Confirm experiment" : "確認實驗", exact: true }).click();
      await expect(snapshot).toContainText(en ? "Tracking" : "追蹤中");
      await expect(snapshot).toContainText(ownAction);
      await expect(start).toHaveValue(ownDraft);

      await snapshot.getByRole("button", { name: en ? "Ask Studio for help" : "請 Studio 幫我", exact: true }).click();
      const activeToggle = snapshot.getByRole("button", { name: new RegExp(en ? "Experiment in progress" : "進行中的實驗") });
      await expect(activeToggle).toHaveAttribute("aria-expanded", "false");
      const experimentPrompt = await start.inputValue();
      const newline = String.fromCharCode(10);
      expect(experimentPrompt).toMatch(en ? new RegExp("^Keep my unsent idea" + newline + "Help me carry out this growth experiment") : new RegExp("^保留我未送出的想法" + newline + "請幫我執行呢個成長實驗"));
      expect(experimentPrompt).toContain(ownAction);
      expect(experimentPrompt).toContain(en ? "What to compare:" : "比較方法：");
      await button(en ? "Undo" : "還原").click();
      await expect(start).toHaveValue(ownDraft);
      await activeToggle.click();
      await expect(activeToggle).toHaveAttribute("aria-expanded", "true");
      await expect(snapshot).toContainText(en ? "Tracking" : "追蹤中");
      await expect(snapshot).toContainText(ownAction);
      await snapshot.getByRole("button", { name: en ? "Ask Studio for help" : "請 Studio 幫我", exact: true }).click();
      await expect(activeToggle).toHaveAttribute("aria-expanded", "false");
      await expect(start).toHaveValue(experimentPrompt);

      const startUrl = page.url();
      await start.press("Enter");
      const answer = page.locator(".cs-answer").last();
      await expect(answer).toBeVisible({ timeout: 15000 });
      await expect(answer).toContainText(en ? "Next small step" : "下一個小步驟");
      await expect(answer).toContainText(ownAction);
      await expect(answer).toContainText(en ? "Then compare:" : "之後比較：");
      expect(page.url()).not.toBe(startUrl);
      expect(page.url()).toContain("?c=");

      await page.getByRole("link", { name: en ? "New chat" : "新對話", exact: true }).click();
      await expect(snapshot).toBeVisible();
      await expect(activeToggle).toBeVisible();
      await expect(activeToggle).toHaveAttribute("aria-expanded", "false");
      await activeToggle.click();
      await expect(snapshot).toContainText(en ? "Tracking" : "追蹤中");
      await expect(snapshot).toContainText(ownAction);
      await snapshot.getByRole("button", { name: en ? "Record result" : "記錄結果", exact: true }).click();
      const reflectionNote = en ? "More viewers asked about the pour-over." : "多咗觀眾問手沖咖啡。";
      const reflection = snapshot.getByRole("textbox", { name: en ? "What did you notice? (optional)" : "你留意到咩？（可選）", exact: true });
      await expect(reflection).toBeVisible();
      await reflection.fill(reflectionNote);
      await snapshot.getByRole("button", { name: en ? "Better" : "好咗", exact: true }).click();
      await expect(snapshot.getByRole("status")).toContainText(en ? "Result recorded · Better" : "已記錄結果 · 好咗");
      await expect(snapshot).toContainText(reflectionNote);
      await expect(snapshot.getByRole("textbox", { name: en ? "Experiment action" : "實驗內容", exact: true })).toBeVisible();
      const undoResult = snapshot.getByRole("button", { name: en ? "Undo result" : "復原結果", exact: true });
      await expect(undoResult).toBeVisible();
      await undoResult.click();
      await expect(snapshot.getByRole("status")).toContainText(en ? "Outcome undone. Tracking this experiment again." : "結果已復原，實驗繼續追蹤。");
      await expect(snapshot).toContainText(en ? "Tracking" : "追蹤中");
      await expect(snapshot).toContainText(ownAction);
      await expect(snapshot).not.toContainText(reflectionNote);
      await snapshot.getByRole("button", { name: en ? "Record result" : "記錄結果", exact: true }).click();
      await snapshot.getByRole("button", { name: en ? "Better" : "好咗", exact: true }).click();
      await expect(snapshot.getByRole("status")).toContainText(en ? "Result recorded · Better" : "已記錄結果 · 好咗");
      await expect(snapshot.getByRole("textbox", { name: en ? "Experiment action" : "實驗內容", exact: true })).toBeVisible();
      expect(errors).toEqual([]);
      expect(await snapshot.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}
