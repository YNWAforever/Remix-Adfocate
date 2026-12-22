import { test, expect } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const lang of ["zh", "en"]) {
    test(lang+" editing at "+width, async ({page,baseURL})=>{
      const en = lang === "en";
      await page.setViewportSize({width,height:width < 400 ? 740 : 860});
      await page.route("**/*", route=>{
        const url = new URL(route.request().url());
        return url.origin === baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
      });
      await page.goto("/creator");
      await expect(page).toHaveTitle("Adfocate · Creator Studio Preview");
      const button = (name:string)=>page.getByRole("button",{name,exact:true});
      const field = (name:string)=>page.getByRole("textbox",{name,exact:true});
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
      const editor = page.getByRole("tabpanel",{name:en ? "Brief & output" : "簡報與成果"});
      const first = field(en ? "Section 1" : "段落 1");
      const second = field(en ? "Section 2" : "段落 2");
      const collapse = button(en ? "Collapse brief" : "收起簡報");
      const resume = button(en ? "Resume unsaved brief" : "繼續編輯未保存的簡報");
      const save = button(en ? "Save private brief" : "保存私人簡報");
      await expect(first).toHaveValue(en ? /Caption ideas/ : /貼文開場/);
      await first.fill("Opening scene");
      await button(en ? "Add my own idea" : "加入自己的構思").click();
      await second.fill("Hold the closing shot");
      await expect(save).toBeInViewport();
      await expect(collapse).toBeInViewport();
      await expect(draft).toHaveValue("Unsent chat note");
      expect(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      if (width===1280) {
        await expect(open).toBeVisible();
        const chatBox = (await draft.boundingBox())!;
        const editorBox = (await editor.boundingBox())!;
        expect(chatBox.x + chatBox.width).toBeLessThanOrEqual(editorBox.x);
        await draft.fill(en ? "Make a shot list" : "整理拍攝清單");
        await draft.press("Enter");
        await expect(page.getByText(en ? "Shot list" : "拍攝清單",{exact:true}).last()).toBeVisible();
        await expect(first).toHaveValue("Opening scene");
        await expect(second).toHaveValue("Hold the closing shot");
        await draft.fill("Unsent chat note");
        await open.click();
        await button(en ? "Add to end of brief" : "加入簡報末段").click();
        await expect(field(en ? "Section 3" : "段落 3")).toHaveValue(en ? /Shot list/ : /拍攝清單/);
        await page.setViewportSize({width:375,height:812});
        await expect(open).toBeHidden();
        await expect(first).toHaveValue("Opening scene");
        await page.setViewportSize({width,height:860});
        await expect(open).toBeVisible();
      } else {
        await expect(open).toBeHidden();
        await draft.fill(en ? "Make a shot list" : "整理拍攝清單");
        await draft.press("Enter");
        await expect(editor).toBeHidden();
        await expect(page.getByText(en ? "Shot list" : "拍攝清單",{exact:true}).last()).toBeVisible();
        await draft.fill("Unsent chat note");
        await resume.click();
        await expect(first).toHaveValue("Opening scene");
        await expect(second).toHaveValue("Hold the closing shot");
      }
      await collapse.click();
      await expect(draft).toBeFocused();
      await expect(editor).toBeHidden();
      await expect(resume).toBeVisible();
      await resume.click();
      await expect(first).toHaveValue("Opening scene");
      await expect(second).toHaveValue("Hold the closing shot");
      await expect(draft).toHaveValue("Unsent chat note");
      await save.click();
      await expect(page.getByText(en ? "Saved in this preview." : "已儲存到此預覽。")).toBeVisible();
      await expect(save).toBeDisabled();
      await collapse.click();
      await expect(resume).toBeHidden();
      expect(page.url()).toBe(thread);
    });

    test(lang + " discard undo at " + width, async ({ page, baseURL }) => {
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
      await start.fill("Weekend café");
      await start.press("Enter");
      const draft = field(en ? "Continue the conversation" : "繼續討論");
      await draft.fill(en ? "Write a caption" : "幫我寫文案");
      await draft.press("Enter");
      const thread = page.url();
      await draft.fill("Unsent chat note");
      await button(en ? "Edit as brief" : "編輯成簡報").click();
      const first = field(en ? "Section 1" : "段落 1");
      await expect(first).toBeVisible();
      await first.fill("Edited draft");
      await button(en ? "Add my own idea" : "加入自己的構思").click();
      const second = field(en ? "Section 2" : "段落 2");
      await second.fill("Extra idea");
      await button(en ? "Preview brief" : "預覽簡報").click();
      const preview = page.getByRole("article", { name: en ? "Brief preview" : "簡報預覽" });
      await expect(preview).toContainText("Edited draft");
      await button(en ? "Discard unsaved changes" : "放棄未保存的修改").click();
      await button(en ? "Discard" : "放棄修改").click();
      const undo = button(en ? "Undo discard" : "復原放棄");
      await expect(undo).toBeFocused();
      await expect(preview).not.toContainText("Edited draft");
      await expect(preview).not.toContainText("Extra idea");
      await expect(undo).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await undo.click();
      await expect(first).toBeVisible();
      await expect(first).toHaveValue("Edited draft");
      await expect(second).toHaveValue("Extra idea");
      await expect(first).toBeFocused();
      await expect(undo).toHaveCount(0);
      await expect(button(en ? "Preview brief" : "預覽簡報")).toBeVisible();
      await expect(draft).toHaveValue("Unsent chat note");
      await expect(button(en ? "Save private brief" : "保存私人簡報")).toBeEnabled();
      expect(page.url()).toBe(thread);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });

    test(lang + " tools and undo at " + width, async ({ page, baseURL }) => {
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
      if (en) await button("切換語言").click();
      const opener = button(en ? "Add tools to chat" : "在對話中加入工具");
      const start = page.getByRole("textbox", { name: en ? "What would you like to ask?" : "想問甚麼？" });

      async function checkLayout() {
        const controls = page.locator(".cs-composer .cs-controls");
        await expect(opener.locator("svg")).toBeVisible();
        const layout = await controls.evaluate(el => {
          const rects = Array.from(el.children, child => child.getBoundingClientRect()).filter(r => r.width);
          const top = rects.map(r => r.top);
          return { overflow: el.scrollWidth - el.clientWidth, spread: Math.max(...top) - Math.min(...top) };
        });
        expect(layout.overflow).toBeLessThanOrEqual(1);
        expect(layout.spread).toBeLessThan(15);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }

      await start.fill("Weekend café");
      await opener.click();
      await button(en ? "Combine" : "多選").click();
      await button(en ? "Write the caption" : "寫下一篇文案").click();
      await button(en ? "Check before submitting" : "提交前檢查一次").click();
      await button(en ? "Add to draft (2)" : "加入草稿 (2)").click();
      await expect(start).toHaveValue(/^Weekend café\n[^\n]+\n[^\n]+$/);
      await checkLayout();
      await button(en ? "Undo" : "還原").click();
      await expect(start).toHaveValue("Weekend café");
      await start.press("Enter");

      const draft = page.getByRole("textbox", { name: en ? "Continue the conversation" : "繼續討論" });
      await expect(draft).toBeVisible();
      const thread = page.url();
      await checkLayout();
      const mix = button(en ? "Combine options" : "組合選項");
      const optionA = page.getByRole("button", { name: en ? /A Open with/ : /A 用第一杯/ });
      const optionB = page.getByRole("button", { name: en ? /B Tell the founder/ : /B 介紹主理人/ });
      await draft.fill("Keep this note");
      await mix.click();
      await optionB.click();
      await optionA.click();
      await expect(draft).toHaveValue(en ? /^Keep this note\nCombine these directions:\n- Tell.*\n- Open/ : /^Keep this note\n請結合以下方向：\n- 介紹.*\n- 用第一杯/);
      await expect(optionB).toHaveAttribute("aria-pressed", "true");
      await checkLayout();
      await button(en ? "Cancel mix" : "取消組合").click();
      await expect(draft).toHaveValue("Keep this note");
      await draft.fill("");
      await mix.click();
      await optionA.click();
      await optionB.click();
      await draft.press("Enter");
      await expect(page.getByText(en ? /Film the first pour/ : /近鏡拍下第一杯手沖/).last()).toBeVisible();
      await expect(page.getByText(en ? /Follow the founder/ : /跟着店主推開店門/).last()).toBeVisible();
      expect(page.url()).toEqual(thread);
      await draft.fill("a".repeat(3970));
      await checkLayout();
      await draft.fill("Keep this note");
      await draft.press("Control+/");
      await button(en ? "Write the caption" : "寫下一篇文案").click();
      await expect(draft).toHaveValue(/^Keep this note\n.+/);
      await button(en ? "Undo addition" : "復原加入").click();
      await expect(draft).toHaveValue("Keep this note");
      await expect(draft).toBeFocused();
      await draft.fill(en ? "Write a caption" : "幫我寫文案");
      await draft.press("Enter");
      const refine = button(en ? "Refine" : "調整回覆");
      await expect(refine).toBeVisible();
      await draft.fill("Keep my opening.");
      await refine.click();
      await button(en ? "Shorter" : "精簡一點").click();
      await button(en ? "End with a question" : "用問題收尾").click();
      const options = page.getByRole("group", { name: en ? "Refinement options" : "調整選項" });
      expect(await options.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await expect(draft).toHaveValue("Keep my opening.");
      await button(en ? "Add to draft" : "加入草稿").click();
      await expect(draft).toHaveValue(en ? /^Keep my opening\.\nRevise.*shorter.*question/ : /^Keep my opening\.\n請調整.*精簡.*問題/);
      await expect(draft).toBeFocused();
      await button(en ? "Undo addition" : "復原加入").click();
      await expect(draft).toHaveValue("Keep my opening.");
      // Send one explicit refinement, then compare without submitting the next draft.
      await refine.click();
      await button(en ? "Shorter" : "精簡一點").click();
      await button(en ? "End with a question" : "用問題收尾").click();
      await button(en ? "Add to draft" : "加入草稿").click();
      await draft.press("Enter");
      const compare = button(en ? "Compare" : "比較版本");
      await expect(compare).toBeVisible();
      await draft.fill("Unsent note");
      await compare.click();
      const dialog = page.getByRole("dialog", { name: en ? "Compare replies" : "比較回覆" });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("region", { name: en ? "Earlier reply text" : "較早版本內容" }))
        .toContainText(en ? "Caption ideas" : "貼文開場");
      await expect(dialog.getByRole("region", { name: en ? "Latest reply text" : "最新版內容" }))
        .toContainText(en ? "What would you like to see next?" : "下次你想看哪一部分？");
      await expect(button(en ? "Copy original" : "複製原版")).toBeInViewport();
      await expect(button(en ? "Copy latest" : "複製最新版")).toBeInViewport();
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();
      await expect(compare).toBeFocused();
      await expect(draft).toHaveValue("Unsent note");
      await compare.click();
      const original = button(en ? "Edit original as a brief" : "用原版編輯簡報");
      const latest = button(en ? "Edit latest as a brief" : "用最新版編輯簡報");
      await expect(original).toBeInViewport();
      await expect(latest).toBeInViewport();
      const useOriginal = width === 320 || width === 768;
      await (useOriginal ? original : latest).click();
      await expect(dialog).not.toBeVisible();
      await expect(page.getByRole("heading", { name: en ? "Your shooting brief" : "你的拍攝簡報" })).toBeFocused();
      const section = page.getByRole("textbox", { name: en ? "Section 1" : "段落 1", exact: true });
      await expect(section).toHaveValue(useOriginal
        ? (en ? /Caption ideas/ : /貼文開場/)
        : (en ? /What would you like to see next/ : /下次你想看哪一部分/));
      await expect(draft).toHaveValue("Unsent note");
      await expect(button(en ? "Save private brief" : "保存私人簡報")).toBeEnabled();
      const originalText = await section.inputValue();
      const second = page.getByRole("textbox", { name: en ? "Section 2" : "段落 2", exact: true });
      await button(en ? "Add my own idea" : "加入自己的構思").click();
      await expect(second).toBeFocused();
      await second.fill("Opening scene");
      await button(en ? "Move section 2 up" : "上移段落 2").click();
      await expect(section).toHaveValue("Opening scene");
      await expect(second).toHaveValue(originalText);
      await button(en ? "Remove section 1" : "移除段落 1").click();
      const undo = button(en ? "Undo removal" : "復原移除");
      await expect(undo).toBeFocused();
      await expect(section).toHaveValue(originalText);
      await undo.click();
      await expect(section).toBeFocused();
      await expect(section).toHaveValue("Opening scene");
      await expect(second).toHaveValue(originalText);
      await expect(draft).toHaveValue("Unsent note");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.getByRole("tab", { name: en ? "Chat" : "討論", exact: true }).click();
      await compare.click();
      await (useOriginal ? latest : original).click();
      const add = button(en ? "Add to end of brief" : "加入簡報末段");
      await expect(add).toBeInViewport();
      await page.keyboard.press("Escape");
      await expect(add).not.toBeVisible();
      await expect(dialog).toBeVisible();
      await (useOriginal ? latest : original).click();
      await add.click();
      await expect(dialog).not.toBeVisible();
      const third = page.getByRole("textbox", { name: en ? "Section 3" : "段落 3", exact: true });
      await expect(third).toBeFocused();
      await expect(third).toHaveValue(useOriginal
        ? (en ? /What would you like to see next/ : /下次你想看哪一部分/)
        : (en ? /Caption ideas/ : /貼文開場/));
      await expect(section).toHaveValue("Opening scene");
      await expect(second).toHaveValue(originalText);
      await expect(draft).toHaveValue("Unsent note");
      expect(page.url()).toEqual(thread);
      await button(en ? "Save private brief" : "保存私人簡報").click();
      await expect(page.getByText(en ? "Saved in this preview." : "已儲存到此預覽。")).toBeVisible();
      await expect(undo).not.toBeVisible();
      expect(page.url()).toEqual(thread);
    });

    test(lang + " brief preview at " + width, async ({ page, baseURL }) => {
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
      const first = field(en ? "Section 1" : "段落 1");
      await expect(first).toBeVisible();
      await first.fill("Opening scene\n\nSecond line");
      const previewButton = button(en ? "Preview brief" : "預覽簡報");
      await previewButton.click();
      const preview = page.getByRole("article", { name: en ? "Brief preview" : "簡報預覽" });
      await expect(preview).toBeVisible();
      await expect(preview.getByRole("heading", { name: en ? "Section 1" : "段落 1" })).toBeVisible();
      await expect(preview.locator(".cs-brief-preview-text").first()).toHaveText("Opening scene\n\nSecond line");
      await expect(first).toHaveCount(0);
      await expect(draft).toHaveValue("Unsent chat note");
      expect(page.url()).toBe(thread);
      const editButton = button(en ? "Edit brief" : "編輯簡報");
      await expect(editButton).toBeInViewport();
      await expect(editButton).toBeFocused();
      const save = button(en ? "Save private brief" : "保存私人簡報");
      expect(await editor.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      expect(await preview.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      const actions = await editor.locator(".cs-brief-actions").evaluate(el => ({
        overflow: el.scrollWidth - el.clientWidth,
        labelOverflow: el.querySelector(":scope > span")!.scrollWidth - el.querySelector(":scope > span")!.clientWidth,
        buttons: Array.from(el.querySelectorAll("button"), button => ({
          overflow: button.scrollWidth - button.clientWidth,
          height: button.getBoundingClientRect().height,
        })),
      }));
      expect(actions.overflow).toBeLessThanOrEqual(1);
      expect(actions.labelOverflow).toBeLessThanOrEqual(1);
      for (const action of actions.buttons) {
        expect(action.overflow).toBeLessThanOrEqual(1);
        expect(action.height).toBeLessThanOrEqual(48);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await editButton.click();
      await expect(first).toHaveValue("Opening scene\n\nSecond line");
      await expect(previewButton).toBeFocused();
      await previewButton.click();
      await expect(save).toBeEnabled();
      await save.click();
      await expect(page.getByText(en ? "Saved in this preview." : "已儲存到此預覽。")).toBeVisible();
      await expect(preview).toBeVisible();
      await expect(save).toBeDisabled();
      await expect(draft).toHaveValue("Unsent chat note");
      expect(page.url()).toBe(thread);
    });
  }
}

for (const width of [320,375,768,1280]) {
  for (const en of [true,false]) {
    test((en?"English":"Chinese")+" AI draft edits at "+width, async ({page,baseURL})=>{
      await page.setViewportSize({width,height:width<400?740:860});
      const liveCalls:string[]=[];
      await page.route("**/*",route=>{
        const url=new URL(route.request().url());
        if (url.pathname.includes("/api/")) liveCalls.push(url.pathname);
        return url.origin===baseURL && !url.pathname.startsWith("/api/") ? route.continue() : route.abort();
      });
      await page.goto("/creator");
      await expect(page).toHaveTitle("Adfocate · Creator Studio Preview");
      const button=(name:string)=>page.getByRole("button",{name,exact:true});
      const field=(name:string)=>page.getByRole("textbox",{name,exact:true});
      if(en) await button("切換語言").click();
      const start=field(en?"What would you like to ask?":"想問甚麼？");
      await start.fill("Weekend café");
      await start.press("Enter");
      const draft=field(en?"Continue the conversation":"繼續討論");
      await draft.fill("Unsent note");
      const url=page.url();
      await page.getByRole("tab",{name:en?"Brief & output":"簡報與成果"}).click();
      await button(en?"Add my own idea":"加入自己的構思").click();
      const section=field(en?"Section 1":"段落 1");
      const original=en?"A quiet morning at the café.":"咖啡店裡寧靜的早晨。";
      const before=original+"\n\n"+original+"\n\nClosing line.";
      await section.fill(before);
      const edit=button(en?"AI edit section 1":"AI 編輯段落 1");
      const modal=page.getByRole("dialog");
      const apply=button(en?"Accept edit":"接受修改");
      const suggest=button(en?"Suggest edit":"取得建議");
      const reject=button(en?"Reject":"拒絕");
      const suggested=field(en?"Suggested wording":"建議版本");
      const select=async()=>{
        await section.evaluate((el:HTMLTextAreaElement,value)=>{
          el.focus();
          const start=el.value.lastIndexOf(value);
          el.setSelectionRange(start,start+value.length);
        },original);
        await edit.click();
        await expect(modal.locator("blockquote")).toHaveText(original);
      };
      // No selection never sends a whole section silently.
      await section.press("Control+End");
      await edit.click();
      await expect(suggest).toBeDisabled();
      await button(en?"Use whole section":"使用整段").click();
      await expect(suggest).toBeEnabled();
      await page.keyboard.press("Escape");
      await expect(modal).toBeHidden();
      await expect(section).toHaveValue(before);
      await select();
      await suggest.click();
      await expect(suggested).not.toHaveValue(original);
      await reject.click();
      await expect(section).toHaveValue(before);
      await select();
      await button(en?"Tone":"調整語氣").click();
      await page.getByRole("combobox",{name:en?"Tone of voice":"語氣"}).selectOption("Professional");
      await suggest.click();
      await expect(suggested).toHaveValue(en?/key point/:/重點/);
      await suggested.fill("My previous draft suggestion.");
      await button(en?"Refine":"再調整").click();
      await button(en?"Back to suggestion":"返回建議").click();
      await expect(suggested).toHaveValue("My previous draft suggestion.");
      await button(en?"Refine":"再調整").click();
      await button(en?"Platform":"轉換平台").click();
      await page.getByRole("combobox",{name:en?"Adapt for":"目標平台"}).selectOption("TikTok");
      await suggest.click();
      await expect(suggested).toHaveValue(en?/Close-up/:/近鏡/);
      await button(en?"Previous":"上一版").click();
      await expect(suggested).toHaveValue("My previous draft suggestion.");
      await button(en?"Latest":"最新版").click();
      await expect(suggested).toHaveValue(en?/Close-up/:/近鏡/);
      await expect(section).toHaveValue(before);
      await reject.click();
      await select();
      await button(en?"Translate":"翻譯").click();
      await field(en?"Additional instructions (optional)":"補充指示（可選）").fill("Keep it simple");
      await suggest.click();
      await expect(suggested).toHaveValue(en?"咖啡店裡寧靜的早晨。":"A quiet morning at the café.");
      await expect(section).toHaveValue(before);
      await suggested.fill("The edited line.");
      await expect(apply).toBeInViewport();
      expect(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      await apply.click();
      await expect(section).toHaveValue(original+"\n\nThe edited line.\n\nClosing line.");
      await expect(section).toBeFocused();
      const undoEdit = button(en ? "Undo AI edit" : "復原 AI 修改");
      await expect(undoEdit).toBeVisible();
      await button(en ? "Collapse brief" : "收起簡報").click();
      await page.getByRole("tab",{name:en?"Brief & output":"簡報與成果"}).click();
      await undoEdit.click();
      await expect(section).toHaveValue(before);
      await expect(section).toBeFocused();
      await expect(undoEdit).toHaveCount(0);
      await select();
      await suggest.click();
      await suggested.fill("Another edit.");
      await apply.click();
      await expect(undoEdit).toBeVisible();
      await section.fill(before + "\nManual edit.");
      await expect(undoEdit).toHaveCount(0);
      await select();
      await suggest.click();
      await suggested.fill("Ready to save.");
      await apply.click();
      await expect(undoEdit).toBeVisible();
      await expect(draft).toHaveValue("Unsent note");
      await expect(button(en?"Save private brief":"保存私人簡報")).toBeEnabled();
      await expect(page.getByText(en?"Saved in this preview.":"已儲存到此預覽。")).toHaveCount(0);
      await button(en?"Save private brief":"保存私人簡報").click();
      await expect(page.getByText(en?"Saved in this preview.":"已儲存到此預覽。")).toBeVisible();
      await expect(undoEdit).toHaveCount(0);
      expect(page.url()).toBe(url);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      expect(liveCalls).toEqual([]);
    });
  }
}

for (const width of [320, 375, 768, 1280]) {
  for (const lang of ["zh", "en"]) {
    test(`reply recovery ${lang} at ${width}`, async ({ page, baseURL }) => {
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
      const draft = field(en ? "Continue the conversation" : "繼續討論");
      const prompt = en ? "Show a failed reply demo" : "示範中斷回覆";
      await draft.fill(prompt);
      await draft.press("Enter");
      const thread = page.url();
      const log = page.getByRole("region", { name: en ? "Messages" : "對話紀錄" });
      const failure = log.locator(".cs-reply-failure");
      await expect(failure).toBeVisible();
      await expect(failure).toContainText(en ? "No reply this time" : "今次未能完成");
      await expect(draft).toHaveValue(prompt);
      await failure.getByRole("button", { name: en ? "Edit draft" : "編輯草稿" }).click();
      await expect(draft).toBeFocused();
      await failure.getByRole("button", { name: en ? "Try again" : "重試" }).click();
      await expect(failure).toHaveCount(0);
      await expect(log.getByText(en ? /Connected again\./ : /已重新連線。/)).toBeVisible();
      expect(page.url()).toBe(thread);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}
