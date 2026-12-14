import { test, expect } from "@playwright/test";

for (const width of [320,375,768,1280]) {
  for (const en of [true,false]) {
    test((en ? "English" : "Chinese")+" partial rewrite at "+width, async ({page,baseURL})=>{
      await page.setViewportSize({width,height:width < 400 ? 740 : 850});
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
      const action = button(en ? "Rewrite part" : "局部改寫").last();
      await expect(action).toBeVisible();
      await draft.fill("Unsent note");
      const selected = en ? "Which tiny detail makes you come back?" : "有沒有一個小細節，令你想試多一次？";
      const next = en ? "What stands out?" : "哪個細節最突出？";
      const text = page.getByText(selected,{exact:true});
      await text.evaluate(el=>{
        const range = document.createRange();
        range.selectNodeContents(el);
        const selection = window.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
      });
      await action.click();
      const modal = page.getByRole("dialog");
      const source = field(en ? "Highlight the text to rewrite" : "選取要改寫的文字");
      const before = await source.inputValue();
      await expect(modal.locator("blockquote")).toHaveText(selected);
      const confirm = button(en ? "Rewrite as new version" : "改寫成新版本");
      await expect(confirm).toBeDisabled();
      if (width < 400) {
        await button(en ? "Cancel" : "取消").click();
        await expect(draft).toHaveValue("Unsent note");
        await draft.focus();
        await action.click();
        const box = (await source.boundingBox())!;
        const firstLine = box.y + 22;
        await page.mouse.move(box.x + 18, firstLine);
        await page.mouse.down();
        await page.mouse.move(box.x + 112, firstLine, {steps: 12});
        await page.mouse.up();
        await expect(modal.locator("blockquote")).toBeVisible();
        expect((await source.boundingBox())!.y).toBeCloseTo(box.y, 0);
        expect(await source.evaluate((el:HTMLTextAreaElement)=>el.value.slice(el.selectionStart,el.selectionEnd))).not.toContain("\n");
        await source.focus();
        await source.evaluate((el:HTMLTextAreaElement, value)=>{
          const at = el.value.indexOf(value);
          el.setSelectionRange(at,at+value.length);
        },selected);
        await expect(modal.locator("blockquote")).toHaveText(selected);
      }
      await button(en ? "Shorter" : "精簡一點").click();
      await expect(confirm).toBeEnabled();
      expect(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      await confirm.click();
      await expect(modal).not.toBeVisible();
      await expect(draft).toHaveValue("Unsent note");
      await expect(page.getByText(next,{exact:true})).toBeVisible();
      await expect(page.getByText(selected,{exact:true})).toBeVisible();
      await expect(page.getByText(/studio-edit:1:/)).toHaveCount(0);
      await button(en ? "Compare" : "比較版本").click();
      await expect(modal.getByRole("region",{name:en ? "Earlier reply text" : "較早版本內容"})).toContainText(selected);
      await expect(modal.getByRole("region",{name:en ? "Latest reply text" : "最新版內容"})).toContainText(next);
      await page.keyboard.press("Escape");
      await action.click();
      await expect(source).toHaveValue(before.replace(selected,next));
      await page.keyboard.press("Escape");
      await expect(draft).toHaveValue("Unsent note");
      expect(page.url()).toEqual(thread);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    });
  }
}
