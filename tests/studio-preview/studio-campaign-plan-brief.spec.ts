import { expect, test } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const lang of ["zh", "en"]) {
    test(`${lang} campaign plan brief handoff at ${width}`, async ({ page, baseURL }) => {
      const en = lang === "en";
      await page.setViewportSize({ width, height: width < 400 ? 740 : 860 });
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
      });
      await page.goto("/creator");
      await expect(page).toHaveTitle("Adfocate · Creator Studio Preview");
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const field = (name: string) => page.getByRole("textbox", { name, exact: true });
      if (en) await button("切換語言").click();

      const start = field(en ? "What would you like to ask?" : "想問甚麼？");
      await start.fill(en ? "Weekend café" : "週末咖啡店");
      await start.press("Enter");
      await expect(field(en ? "Continue the conversation" : "繼續討論")).toBeVisible();
      const thread = page.url();

      await button(en ? "Set campaign context" : "設定活動背景").click();
      const dialog = page.getByRole("dialog", { name: en ? "Campaign context" : "活動背景" });
      await dialog.getByRole("textbox", { name: en ? "Campaign name" : "活動名稱", exact: true })
        .fill(en ? "Weekend brunch launch" : "週末早午餐推廣");
      await dialog.getByRole("textbox", { name: en ? "Goal" : "目標", exact: true })
        .fill(en ? "Bring nearby students in this weekend" : "吸引附近學生週末到店");
      await dialog.getByRole("textbox", { name: en ? "Audience" : "受眾", exact: true })
        .fill(en ? "Nearby university students" : "附近大學生");
      await dialog.getByRole("textbox", { name: en ? "Channels" : "平台", exact: true }).fill("Instagram, Reels");
      await dialog.getByRole("textbox", { name: en ? "Deliverables" : "交付內容", exact: true })
        .fill(en ? "Caption, Shot list" : "文案, 拍攝清單");
      await dialog.getByRole("textbox", { name: en ? "Key facts (one per line)" : "重要資料（每行一項）", exact: true })
        .fill(en ? "Opens at 10:00" : "十點開門");
      await dialog.getByLabel(en ? "Deadline" : "截止日期", { exact: true }).fill("2026-12-20");
      await dialog.getByRole("button", { name: en ? "Save campaign" : "儲存活動背景", exact: true }).click();
      await expect(dialog).toHaveCount(0);

      const proposal = page.getByRole("region", { name: en ? "Campaign plan suggestion" : "活動計劃建議" });
      await expect(proposal).toBeVisible();
      await proposal.getByRole("button", { name: en ? "Review plan" : "檢視計劃", exact: true }).click();
      await button(en ? "Confirm plan" : "確認計劃").click();
      const plan = page.getByRole("region", { name: en ? "Campaign plan" : "活動計劃" });
      const draft = field(en ? "Continue the conversation" : "繼續討論");
      const note = en ? "Keep my note" : "保留我的草稿";
      await draft.fill(note);
      const first = plan.getByRole("group", { name: en ? "Next-step suggestion" : "下一步建議" });
      await expect(first).toContainText(en ? "Draft the caption" : "撰寫文案");
      await expect(first).toBeInViewport();
      await expect(plan.getByRole("checkbox")).toHaveCount(0);
      const choose = button(en ? "Choose a campaign angle" : "選擇活動角度");
      await choose.click();
      const picker = page.getByRole("dialog", { name: en ? "Campaign angle" : "活動角度" });
      await expect(picker).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(choose).toBeFocused();
      await choose.click();
      await picker.getByRole("button", { name: en ? /Opens at 10:00/ : /十點開門/ }).click();
      const angleField = field(en ? "Campaign angle" : "活動角度");
      await expect(angleField).toBeFocused();
      await expect(angleField).toHaveValue(en ? /Opens at 10:00/ : /十點開門/);
      const angle = en ? "Show the first cup at opening time" : "從開店時的第一杯咖啡說起";
      await angleField.fill(angle);
      expect(await picker.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await button(en ? "Use this angle" : "使用這個角度").click();
      await expect(picker).toHaveCount(0);
      const edit = button(en ? "Edit campaign angle" : "修改活動角度");
      await expect(edit).toBeFocused();
      await expect(edit).toContainText(angle);
      await expect(draft).toHaveValue(note);
      const chooseHook = button(en ? "Choose an opening hook" : "選擇開場句");
      await chooseHook.click();
      const hookPicker = page.getByRole("dialog", { name: en ? "Opening hook" : "開場句" });
      await expect(hookPicker).toBeVisible();
      await hookPicker.getByRole("button", { name: en ? /Opens at 10:00/ : /十點開門/ }).click();
      const hookField = field(en ? "Opening hook" : "開場句");
      await expect(hookField).toBeFocused();
      await expect(hookField).toHaveValue(en ? /Opens at 10:00/ : /十點開門/);
      const hook = en ? "Open with the first cup at 10:00" : "從早上十點的第一杯咖啡說起";
      await hookField.fill(hook);
      expect(await hookPicker.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await button(en ? "Use this hook" : "使用這句開場").click();
      await expect(hookPicker).toHaveCount(0);
      const summary = button(en ? "Edit creative direction" : "編輯創作方向");
      await expect(summary).toBeFocused();
      await expect(summary).toContainText(hook);
      await expect(summary).toHaveAttribute("aria-expanded", "false");
      await expect(button(en ? "Edit opening hook" : "修改開場句")).toHaveCount(0);
      await expect(draft).toHaveValue(note);
      page.once("dialog", dialog => { void dialog.accept(); });
      await page.getByRole("link", { name: en ? "New chat" : "新對話", exact: true }).click();
      await expect(field(en ? "What would you like to ask?" : "想問甚麼？")).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(thread);
      await expect(summary).toContainText(hook);
      await expect(summary).toHaveAttribute("aria-expanded", "false");
      await expect(draft).toHaveValue(note);
      const defaultStep = en ? "Draft the caption" : "撰寫文案";
      const chosenStep = en ? "Create the shot list" : "建立拍攝清單";
      await button(en ? `Choose another step, currently ${defaultStep}` : `選擇其他步驟，目前是${defaultStep}`).click();
      const stepPicker = page.getByRole("dialog", { name: en ? "Which step would you like to work on?" : "想先做哪一步？" });
      await expect(stepPicker).toBeVisible();
      await expect(stepPicker.getByRole("button", { name: defaultStep, exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(stepPicker.getByRole("button", { name: chosenStep, exact: true })).toHaveAttribute("aria-pressed", "false");
      await stepPicker.getByRole("button", { name: chosenStep, exact: true }).click();
      await expect(stepPicker).toHaveCount(0);
      await expect(first.getByRole("button", { name: en ? "Review request" : "檢視要求", exact: true })).toBeFocused();
      await expect(first).toContainText(en ? "Your pick" : "已選步驟");
      await expect(first).toContainText(chosenStep);
      await first.getByRole("button", { name: en ? "Review request" : "檢視要求" }).click();
      const request = field(en ? "Message for this step" : "下一步訊息");
      await expect(request).toBeFocused();
      await expect(request).toBeInViewport();
      const text = await request.inputValue();
      expect(text).toContain(chosenStep);
      expect(text).not.toContain(defaultStep);
      expect(text).toContain(angle);
      expect(text).toContain(hook);
      const add = button(en ? "Add to chat" : "加入對話");
      await expect(add).toBeInViewport({ ratio: 0.95 });
      await add.click();
      await expect(draft).toHaveValue(note + "\n" + text);
      await expect(draft).toBeFocused();
      await expect(draft).toBeInViewport();
      await expect(plan).toContainText(en ? "0 of 4 done" : "0 / 4 已完成");
      await button(en ? "Undo addition" : "復原加入").click();
      await expect(draft).toHaveValue(note);
      await expect(page.locator(".cs-plan-draft-link")).toHaveCount(0);
      await expect(first).toBeVisible();
      await expect(summary).toContainText(hook);
      expect(page.url()).toBe(thread);
      await first.getByRole("button", { name: en ? "Review request" : "檢視要求" }).click();
      await expect(request).toHaveValue(text);
      await add.click();
      await expect(draft).toHaveValue(note + "\n" + text);
      await draft.press("Enter");
      const replyPrompt = page.getByRole("region", { name: en ? "Plan step reply" : "計劃步驟回覆" });
      await expect(replyPrompt).toBeVisible({ timeout: 15000 });
      const reply = page.locator(".cs-answer").last();
      await expect(reply).toContainText(chosenStep);
      await expect(reply).toContainText(`${en ? "Campaign angle: " : "活動角度："}${angle}`);
      await expect(reply).toContainText(`${en ? "Opening hook: " : "開場句："}${hook}`);
      await expect(reply).toContainText(en ? "One required detail is still missing" : "還缺一個必要細節");
      await replyPrompt.getByRole("button", { name: en ? "Mark step done" : "標記為完成", exact: true }).click();
      await expect(plan).toContainText(en ? "1 of 4 done" : "1 / 4 已完成");
      await expect(first).toContainText(en ? "Next up" : "下一步");
      await expect(first).toContainText(defaultStep);
      await button(en ? "Undo completion" : "復原完成").click();
      await expect(plan).toContainText(en ? "0 of 4 done" : "0 / 4 已完成");
      await expect(replyPrompt).toBeVisible();
      await expect(plan.getByRole("checkbox", { name: chosenStep, exact: true })).not.toBeChecked();
      await replyPrompt.getByRole("button", { name: en ? "Mark step done" : "標記為完成", exact: true }).click();
      await expect(plan).toContainText(en ? "1 of 4 done" : "1 / 4 已完成");
      await expect(first).toContainText(en ? "Next up" : "下一步");
      await expect(first).toContainText(defaultStep);

      await draft.fill(en ? "Write an Instagram caption" : "幫我寫一段 IG 文案");
      await draft.press("Enter");
      const ordinaryReply = page.locator(".cs-answer").last();
      await expect(ordinaryReply).toContainText(`${en ? "Confirmed direction · " : "已確認方向 · "}${angle}`);
      await expect(ordinaryReply.getByRole("listitem").first()).toHaveText(hook);
      await expect(ordinaryReply).toContainText(`${en ? "Opening hook · " : "開場句 · "}${hook}`);

      const answers = page.locator(".cs-answer");
      const beforeCarousel = await answers.count();
      await draft.fill(en ? "Plan a carousel for Instagram" : "幫我規劃 IG 輪播內容");
      await draft.press("Enter");
      await expect(answers).toHaveCount(beforeCarousel + 1, { timeout: 15000 });
      const carouselReply = answers.last();
      await expect(carouselReply).toContainText(`${en ? "Confirmed direction · " : "已確認方向 · "}${angle}`);
      await expect(carouselReply.getByRole("listitem").first()).toContainText(en ? `Slide 1 · Cover: ${hook}` : `投影片 1 · 封面： ${hook}`);
      await expect(carouselReply).toContainText(en ? "Final slide · Invitation:" : "最後一張 · 邀請：");
      await button(en ? "Hide plan" : "收起步驟").click();
      const refineReply = carouselReply.getByRole("button", { name: en ? "Refine" : "調整回覆", exact: true });
      await refineReply.evaluate(el => el.scrollIntoView({ block: "center" }));
      await refineReply.evaluate((el: HTMLButtonElement) => el.click());
      await button(en ? "Stronger opening" : "加強開場").evaluate((el: HTMLButtonElement) => el.click());
      const regenerate = button(en ? "Regenerate" : "重新生成");
      await regenerate.evaluate(el => el.scrollIntoView({ block: "center" }));
      await regenerate.evaluate((el: HTMLButtonElement) => el.click());
      await expect(button(en ? "Compare" : "比較版本")).toBeVisible();
      const revisedReply = answers.last();
      await expect(revisedReply).toContainText(en ? "Carousel outline" : "輪播大綱");
      await expect(revisedReply.getByRole("listitem").first())
        .toContainText(en ? `Slide 1 · Cover: ${hook}.` : `投影片 1 · 封面： ${hook}。`);
      await expect(revisedReply).toContainText(en ? "Final slide · Invitation:" : "最後一張 · 邀請：");
      await expect(revisedReply).toContainText(`${hook}${en ? "." : "。"}`);
      await expect(revisedReply).toContainText(`${en ? "Confirmed direction · " : "已確認方向 · "}${angle}`);
      await expect(revisedReply).not.toContainText(en ? "One close-up" : "只看這個細節");

      await page.getByRole("tab", { name: en ? "Brief & output" : "簡報與成果", exact: true }).click();
      await button(en ? "Create a shooting outline" : "建立拍攝範本").click();
      const direction = field(en ? "Section 1" : "段落 1");
      await expect(direction).toHaveValue(new RegExp(angle));
      expect(await direction.inputValue()).toContain(hook);
      const progress = field(en ? "Section 4" : "段落 4");
      const snapshot = en
        ? "Campaign plan\n→ Next: Draft the caption\n✓ Done: Create the shot list\n○ To do: Adapt the deliverables for Reels\n○ To do: Check the key facts and deadline before sharing"
        : "活動計劃\n→ 下一步：撰寫文案\n✓ 已完成：建立拍攝清單\n○ 未完成：調整交付內容以配合 Reels\n○ 未完成：分享前核對重要資料與截止日期";
      await expect(progress).toHaveValue(snapshot);
      await expect(field(en ? "Section 5" : "段落 5")).toHaveValue(en ? /^Shot list\n/ : /^拍攝清單\n/);
      const customPlan = en ? "My campaign plan\nKeep this next step" : "我的活動計劃\n保留這個下一步";
      await progress.fill(customPlan);
      await expect(progress).toHaveValue(customPlan);
      expect(page.url()).toBe(thread);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}
