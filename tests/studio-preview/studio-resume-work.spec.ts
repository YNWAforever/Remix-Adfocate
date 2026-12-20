import { expect, test } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const en of [false, true]) {
    test(`${en ? "English" : "Chinese"} reopens the last edited pane of an older chat at ${width}px`, async ({ page, baseURL }) => {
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
      const tab = (name: string) => page.getByRole("tab", { name, exact: true });
      if (en) await button("切換語言").click();
      const start = field(en ? "What would you like to ask?" : "想問甚麼？");
      const composer = field(en ? "Continue the conversation" : "繼續討論");
      const newChat = page.getByRole("link", { name: en ? "New chat" : "新對話", exact: true });
      const olderTitle = en ? "Weekend café" : "週末咖啡店";
      const newerTitle = en ? "Coffee tasting launch" : "咖啡試飲活動";
      await start.fill(olderTitle);
      await start.press("Enter");
      await expect(composer).toBeVisible();
      const olderUrl = page.url();
      await newChat.click();
      await start.fill(newerTitle);
      await start.press("Enter");
      await expect(composer).toBeVisible();
      expect(page.url()).not.toBe(olderUrl);

      // Return to the older chat, then leave real work there.
      const historyLink = () => page.getByRole("link", { name: olderTitle, exact: true }).first();
      if (!(await historyLink().isVisible())) await button(en ? "Open menu" : "開啟選單").click();
      await historyLink().click();
      await expect(composer).toBeVisible();
      const unsent = en ? "Keep the window-seat detail for the opening." : "開場先保留窗邊座位的細節。";
      await composer.fill(unsent);
      await newChat.click();
      const resume = page.getByRole("region", { name: en ? "Last edited work" : "上次編輯的內容" });
      await expect(resume).toBeVisible();
      await expect(resume).toContainText(olderTitle);
      await expect(resume).not.toContainText(newerTitle);
      await resume.getByRole("link", { name: en ? "Continue chat" : "繼續對話", exact: true }).click();
      await expect(page).toHaveURL(olderUrl + "&resume=chat");
      await expect(composer).toHaveValue(unsent);
      await expect(tab(en ? "Chat" : "討論")).toHaveAttribute("aria-selected", "true");

      await tab(en ? "Brief & output" : "簡報與成果").click();
      await button(en ? "Add my own idea" : "加入自己的構思").click();
      const section = field(en ? "Section 1" : "段落 1");
      const briefDraft = en ? "Open on the window seat before the coffee." : "先拍窗邊座位，再拍咖啡。";
      await section.fill(briefDraft);
      await newChat.click();
      await expect(resume).toContainText(olderTitle);
      await expect(resume).toContainText(en ? "Unfinished brief" : "未完成的簡報");
      await resume.getByRole("link", { name: en ? "Resume brief" : "繼續編輯簡報", exact: true }).click();
      await expect(page).toHaveURL(olderUrl + "&resume=brief");
      await expect(tab(en ? "Brief & output" : "簡報與成果")).toHaveAttribute("aria-selected", "true");
      await expect(section).toHaveValue(briefDraft);
      await tab(en ? "Chat" : "討論").click();
      await expect(composer).toHaveValue(unsent);
      expect(errors).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}

for (const variant of [{ en: true, width: 1280 }, { en: false, width: 375 }]) {
  test(`${variant.en ? "English" : "Chinese"} keeps last-edited work inside its own brand at ${variant.width}px`, async ({ page, baseURL }) => {
    page.on("dialog", dialog => void dialog.accept());
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
    });
    await page.setViewportSize({ width: variant.width, height: variant.width < 400 ? 740 : 860 });
    await page.goto("/creator");
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const field = (name: string) => page.getByRole("textbox", { name, exact: true });
    if (variant.en) await button("切換語言").click();
    const start = field(variant.en ? "What would you like to ask?" : "想問甚麼？");
    const composer = field(variant.en ? "Continue the conversation" : "繼續討論");
    const newChat = page.getByRole("link", { name: variant.en ? "New chat" : "新對話", exact: true });
    const brand = page.getByRole("combobox", { name: variant.en ? "Current brand" : "目前品牌", exact: true });
    const resume = page.getByRole("region", { name: variant.en ? "Last edited work" : "上次編輯的內容" });
    const firstTitle = variant.en ? "Personal brand chat" : "個人品牌對話";
    const secondTitle = variant.en ? "Harbour Studio chat" : "海港工作室對話";
    const secondBrand = variant.en ? "Harbour Studio" : "海港工作室";
    const firstNote = variant.en ? "Only for my personal brand." : "只留在個人品牌。";
    const secondNote = variant.en ? "Only Harbour Studio should reopen this." : "只有海港工作室會看到這段。";

    await start.fill(firstTitle);
    await start.press("Enter");
    await composer.fill(firstNote);
    await newChat.click();
    await expect(resume).toContainText(firstTitle);
    await brand.selectOption("create");
    const dialog = page.getByRole("dialog", { name: variant.en ? "Add brand" : "新增品牌" });
    await dialog.getByRole("textbox", { name: variant.en ? "Brand name" : "品牌名稱", exact: true }).fill(secondBrand);
    await dialog.getByRole("button", { name: variant.en ? "Save" : "儲存", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const secondBrandId = await brand.inputValue();
    expect(secondBrandId).toMatch(/^[0-9a-f-]{36}$/);
    await expect(resume).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await start.fill(secondTitle);
    await start.press("Enter");
    await composer.fill(secondNote);
    await newChat.click();
    await expect(resume).toContainText(secondTitle);
    await expect(resume).not.toContainText(firstTitle);
    await brand.selectOption("");
    await expect(resume).toContainText(firstTitle);
    await expect(resume).not.toContainText(secondTitle);
    const resumed = resume.getByRole("link", { name: variant.en ? "Continue chat" : "繼續對話", exact: true });
    const firstHref = await resumed.getAttribute("href");
    expect(firstHref).not.toContain(secondBrandId);
    await resumed.click();
    await expect(composer).toHaveValue(firstNote);
    await brand.selectOption(secondBrandId);
    await expect(resume).toContainText(secondTitle);
    await resumed.click();
    await expect(composer).toHaveValue(secondNote);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const variant of [{ en: false, width: 320, keep: true }, { en: true, width: 1280, keep: false }]) {
  test(`${variant.en ? "English" : "Chinese"} compares an older tab draft with a newer saved brief at ${variant.width}px`, async ({ page, baseURL }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("dialog", dialog => void dialog.accept());
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
    });
    await page.setViewportSize({ width: variant.width, height: variant.width < 400 ? 740 : 860 });
    await page.goto("/creator");
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const field = (name: string) => page.getByRole("textbox", { name, exact: true });
    if (variant.en) await button("切換語言").click();
    const start = field(variant.en ? "What would you like to ask?" : "想問甚麼？");
    await start.fill(variant.en ? "Weekend café" : "週末咖啡店");
    await start.press("Enter");
    await page.getByRole("tab", { name: variant.en ? "Brief & output" : "簡報與成果", exact: true }).click();
    await button(variant.en ? "Add my own idea" : "加入自己的構思").click();
    const section = field(variant.en ? "Section 1" : "段落 1");
    const oldDraft = variant.en ? "My earlier unsaved direction" : "我較早前的未保存方向";
    const newerSaved = variant.en ? "My newer saved direction" : "我較新保存的方向";
    await section.fill(oldDraft);
    const cache = await page.evaluate(() => {
      const saved: Record<string, string> = {};
      for (let index = 0; index < sessionStorage.length; index++) {
        const key = sessionStorage.key(index)!;
        if (key.startsWith("studio.briefDraft.") || key.startsWith("studio.lastWork.")) saved[key] = sessionStorage.getItem(key)!;
      }
      return saved;
    });
    expect(Object.keys(cache)).toHaveLength(2);
    expect(Object.keys(cache).some(key => key.startsWith("studio.briefDraft."))).toBe(true);
    expect(Object.keys(cache).some(key => key.startsWith("studio.lastWork."))).toBe(true);
    const save = button(variant.en ? "Save private brief" : "保存私人簡報");
    const version = page.locator(".cs-brief-workspace .cs-brief-header > div > span").first();
    await save.click();
    await expect(version).toHaveText(/^v1 · /);
    await expect(save).toBeDisabled();
    await section.fill(newerSaved);
    await expect(save).toBeEnabled();
    await save.click();
    await expect(version).toHaveText(/^v2 · /);
    await expect(save).toBeDisabled();

    // Put back the older tab snapshot to represent a draft left before another save completed.
    await page.evaluate(saved => {
      for (const [key, value] of Object.entries(saved)) sessionStorage.setItem(key, value);
    }, cache);
    await page.getByRole("link", { name: variant.en ? "New chat" : "新對話", exact: true }).click();
    const resume = page.getByRole("region", { name: variant.en ? "Last edited work" : "上次編輯的內容" });
    await expect(resume).toBeVisible();
    await resume.getByRole("link", { name: variant.en ? "Resume brief" : "繼續編輯簡報", exact: true }).click();
    await expect(page).toHaveURL(/resume=brief/);
    const dialog = page.getByRole("dialog", { name: variant.en ? "A newer brief is saved" : "簡報已有較新的保存版本" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("region", { name: variant.en ? "Unsaved draft" : "未保存的草稿" })).toContainText(oldDraft);
    await expect(dialog.getByRole("region", { name: variant.en ? "Latest saved version" : "最新保存版本" })).toContainText(newerSaved);
    await expect(dialog.getByRole("button", { name: variant.en ? "Close" : "關閉", exact: true })).toHaveCount(0);
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const keepButton = dialog.getByRole("button", { name: variant.en ? "Keep my draft" : "保留我的草稿", exact: true });
    expect(await keepButton.evaluate(el => getComputedStyle(el).backgroundColor)).toBe("rgb(196, 0, 122)");
    if (variant.keep) {
      await keepButton.click();
      await expect(section).toHaveValue(oldDraft);
      await expect(section).toBeFocused();
      await expect(save).toBeEnabled();
      await save.click();
      await expect(page.getByText("已儲存到此預覽。", { exact: true })).toBeVisible();
    } else {
      await dialog.getByRole("button", { name: "Use latest saved", exact: true }).click();
      await expect(section).toHaveValue(newerSaved);
      await expect(section).toBeFocused();
      await expect(save).toBeDisabled();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}
