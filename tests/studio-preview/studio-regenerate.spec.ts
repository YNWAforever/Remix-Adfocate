import { test, expect } from "@playwright/test";

for (const width of [320, 375, 768, 1280]) {
  for (const en of [true,false]) {
    test((en ? "English" : "Chinese")+" regenerate at "+width, async ({page,baseURL})=>{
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
      const refine = button(en ? "Refine" : "調整回覆");
      await expect(refine).toBeVisible();
      await draft.fill("Unsent note");
      await refine.click();
      const regenerate = button(en ? "Regenerate" : "重新生成");
      await expect(regenerate).toBeDisabled();
      const instruction = field(en ? "Custom instructions" : "改寫指示");
      await instruction.fill(en ? "Use bullet points" : "用三個重點列出，語氣口語一點");
      await instruction.press("Enter");
      await expect(regenerate).toBeEnabled();
      await expect(draft).toHaveValue("Unsent note");
      await button(en ? "End with a question" : "用問題收尾").click();
      const panel = page.getByRole("group",{name:en ? "Refinement options" : "調整選項"});
      expect(await panel.evaluate(el=>el.scrollWidth <= el.clientWidth+1)).toBe(true);
      await regenerate.evaluate(el => el.scrollIntoView({block:"end"}));
      await expect.poll(()=>regenerate.evaluate(el=>{
        const rect=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(rect.x + rect.width/2, rect.y + rect.height/2));
      }),{timeout:3000}).toBe(true);
      await regenerate.click();
      const compare = button(en ? "Compare" : "比較版本");
      await expect(compare).toBeVisible();
      await expect(draft).toHaveValue("Unsent note");
      await expect(page.getByText(/studio-edit:1:/)).toHaveCount(0);
      await compare.click();
      const previous = page.getByRole("region",{name:en ? "Earlier reply text" : "較早版本內容"});
      const latest = page.getByRole("region",{name:en ? "Latest reply text" : "最新版內容"});
      await expect(previous).toContainText(en ? "Caption ideas" : "貼文開場");
      await expect(latest).toContainText(en ? "What would you like to see next?" : "下次你想看哪一部分？");
      await expect(latest.getByRole("listitem")).toHaveCount(3);
      await page.keyboard.press("Escape");
      await refine.click();
      await expect(instruction).toHaveValue("");
      await instruction.fill(en ? "Make it shorter" : "精簡文字");
      await regenerate.click();
      await expect(regenerate).not.toBeVisible();
      await compare.click();
      await expect(page.getByRole("combobox",{name:en ? "Compare with" : "選擇比較版本"})).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(draft).toHaveValue("Unsent note");
      expect(page.url()).toBe(thread);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    });
  }
}
