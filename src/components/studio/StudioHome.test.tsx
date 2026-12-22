import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@/lib/api";
import { formatCreatorDate } from "@/lib/creatorFormatting";
const LEVEL_LABELS: Record<string, string> = {
  "app.level.l0": "訪客",
  "app.level.l1": "KOC 新手",
  "app.level.l2": "KOC 見習",
  "app.level.l3": "KOC 成長",
  "app.level.l4": "KOC 進階",
  "app.level.l5": "KOC 專業",
  "app.level.l6": "KOC 大師",
};
const h=vi.hoisted(()=>({displayName:"阿明" as string,meError:null as Error|null,balanceError:null as Error|null,historyError:null as Error|null,enabled:true,pending:false,review:null as Record<string,unknown>|null,mutate:vi.fn(),navigate:vi.fn(),historyOptions:vi.fn(),lang:"zh",track:[] as Array<[string,unknown]>,
  balance:98765,
  gifts:[] as Array<Record<string,unknown>>,
  missions:[] as Array<Record<string,unknown>>,
  myMissions:[] as Array<Record<string,unknown>>,
  badges:[] as Array<Record<string,unknown>>,
}));
vi.mock("@tanstack/react-router",()=>({useBlocker:vi.fn(),useNavigate:()=>h.navigate,Link:({children,to,onClick}:{children:React.ReactNode;to:string;onClick?:()=>void})=><a href={to} onClick={event=>{event.preventDefault();onClick?.();}}>{children}</a>}));
vi.mock("@/lib/activationAnalytics",()=>({trackActivationEvent:(name:string,properties:unknown)=>{h.track.push([name,properties]);return true;}}));
vi.mock("@/lib/i18n",()=>({useI18n:()=>({lang:h.lang,t:(key:string)=>LEVEL_LABELS[key]??key})}));
vi.mock("@/lib/features",()=>({get STUDIO_THREADS(){return h.enabled;}}));
vi.mock("@/lib/queries/kocmax",()=>({
  useMe:()=>({data:{id:"owner",display_name:h.displayName,level:"L1",effective_level:"L1",xp:12345},isError:!!h.meError,error:h.meError,refetch:vi.fn()}),
  useBalance:()=>({data:{balance:h.balance},isError:!!h.balanceError,error:h.balanceError,refetch:vi.fn()}),
  useMissions:()=>({data:h.missions,refetch:vi.fn()}),
  useGifts:()=>({data:h.gifts,isError:false,refetch:vi.fn()}),
  useMyMissions:()=>({data:h.myMissions,isError:false,refetch:vi.fn()}),
}));
vi.mock("@/lib/studio/queries",()=>({useStudioThreads:(...args:unknown[])=>{h.historyOptions(...args);return {data:{threads:[{id:"private",title:"PRIVATE_HISTORY_TITLE",topic:"creation",created_at:"2026-11-01T00:00:00.000Z"}],nextPage:null},isError:!!h.historyError,error:h.historyError,refetch:vi.fn()};},useStudioBadges:()=>({data:{badges:h.badges}}),useStudioCommand:()=>({mutateAsync:h.mutate,isPending:h.pending})}));
vi.mock("@/lib/studio/review",()=>({useStudioReview:()=>h.review}));
import { StudioHome, StudioStarter } from "./StudioHome";
import { createSampleGrowthOverview } from "@/studio-review/growthCoach";
import { createReviewGrowthExperimentClient } from "@/studio-review/growthExperiment";
import { createReviewRevisionChecklistClient } from "@/studio-review/revisionChecklist";
beforeEach(()=>{h.displayName="阿明";h.meError=null;h.balanceError=null;h.historyError=null;h.enabled=true;h.pending=false;h.review=null;h.mutate.mockReset();h.navigate.mockReset();h.historyOptions.mockReset();h.lang="zh";h.track.length=0;h.balance=98765;h.gifts=[];h.missions=[];h.myMissions=[];h.badges=[];});
async function openExperimentForHandoff() {
  h.review={growthExperiment:createReviewGrowthExperimentClient()};
  render(<StudioStarter growth={createSampleGrowthOverview()}/>);
  const toggle=await screen.findByRole("button",{name:/下一個小實驗/});
  fireEvent.click(toggle);
  fireEvent.click(await screen.findByRole("button",{name:"確認實驗"}));
  await screen.findByText("追蹤中");
  return toggle;
}
it.each(["meError","balanceError","historyError"] as const)("hides cached home data and actions after %s 401",key=>{
  h[key]=new ApiError(401,"no_auth","PRIVATE_SERVER_TEXT");
  render(<StudioHome/>);
  expect(screen.getByRole("link",{name:"前往登入"})).toHaveAttribute("href","/creator/login");
  for(const text of ["PRIVATE_LEVEL","PRIVATE_HISTORY_TITLE","KOC 新手","12,345","98,765","PRIVATE_SERVER_TEXT"])expect(document.body).not.toHaveTextContent(text);
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"開始討論"})).not.toBeInTheDocument();
});
it("hides the entire home after a create command requires login without replay",async()=>{
  h.mutate.mockRejectedValue(new ApiError(401,"no_auth","PRIVATE_SERVER_TEXT"));
  render(<StudioHome/>);
  fireEvent.change(screen.getByRole("textbox",{name:"想問甚麼？"}),{target:{value:"PRIVATE_PROMPT"}});
  fireEvent.click(screen.getByRole("button",{name:"開始討論"}));
  await screen.findByRole("link",{name:"前往登入"});
  expect(document.body).not.toHaveTextContent("PRIVATE_HISTORY_TITLE");
  expect(document.body).not.toHaveTextContent("PRIVATE_LEVEL");
  expect(document.body).not.toHaveTextContent("KOC 新手");
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(h.mutate).toHaveBeenCalledTimes(1);expect(h.navigate).not.toHaveBeenCalled();
});
it.each([new ApiError(503,"unavailable","unavailable"),new Error("offline"),null])("does not reveal cached home after 401 is replaced by %s",error=>{
  h.historyError=new ApiError(401,"no_auth","no_auth");
  const view=render(<StudioHome/>);
  expect(screen.getByRole("link",{name:"前往登入"})).toBeVisible();
  h.historyError=error;
  view.rerender(<StudioHome/>);
  expect(screen.getByRole("link",{name:"前往登入"})).toBeVisible();
  expect(document.body).not.toHaveTextContent("PRIVATE_HISTORY_TITLE");
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});
it("contains a standalone starter after command 401",async()=>{
  h.mutate.mockRejectedValue(new ApiError(401,"no_auth","no_auth"));
  render(<StudioStarter/>);
  fireEvent.change(screen.getByRole("textbox",{name:"想問甚麼？"}),{target:{value:"private"}});
  fireEvent.click(screen.getByRole("button",{name:"開始討論"}));
  await screen.findByRole("link",{name:"前往登入"});
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(h.mutate).toHaveBeenCalledTimes(1);
});
it("retains transient creation input and reuses its id only on explicit retry",async()=>{
  h.mutate.mockRejectedValue(new ApiError(503,"unavailable","unavailable"));
  render(<StudioStarter/>);
  const input=screen.getByRole("textbox",{name:"想問甚麼？"});
  fireEvent.change(input,{target:{value:"Keep my idea"}});
  fireEvent.click(screen.getByRole("button",{name:"開始討論"}));
  await waitFor(()=>expect(h.mutate).toHaveBeenCalledTimes(1));
  expect(input).toHaveValue("Keep my idea");
  expect(screen.queryByRole("link",{name:"前往登入"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"開始討論"}));
  await waitFor(()=>expect(h.mutate).toHaveBeenCalledTimes(2));
  expect(h.mutate.mock.calls[1][0].requestId).toBe(h.mutate.mock.calls[0][0].requestId);
});
it("sends one mixed-intent draft to its selected brand, keeping the profile out of the message",async()=>{
  const onCreate=vi.fn();
  h.mutate.mockResolvedValue({result:{id:"new-chat"}});
  render(<StudioStarter onCreate={onCreate} brandId="brand-a"/>);
  const box=screen.getByRole("textbox",{name:"想問甚麼？"});
  fireEvent.change(box,{target:{value:"先檢討成效，再寫下一篇文案。記住：我喜歡短句。"}});
  fireEvent.keyDown(box,{key:"Enter",isComposing:true});
  fireEvent.keyDown(box,{key:"Enter",shiftKey:true});
  expect(h.mutate).not.toHaveBeenCalled();
  fireEvent.keyDown(box,{key:"Enter"});
  fireEvent.keyDown(box,{key:"Enter"});
  await waitFor(()=>expect(onCreate).toHaveBeenCalledWith({id:"new-chat"}));
  expect(h.mutate).toHaveBeenCalledOnce();
  expect(h.mutate.mock.calls[0][0].payload).toEqual({
    title:"先檢討成效，再寫下一篇文案", initialPrompt:"先檢討成效，再寫下一篇文案。記住：我喜歡短句。",
    topic:"performance",brandId:"brand-a",missionId:null,
  });
});
it("keeps the starter idea list short until the creator asks for more",()=>{
  render(<StudioStarter/>);
  expect(document.querySelectorAll(".cs-chip")).toHaveLength(4);
  expect(screen.queryByRole("combobox",{name:"主題"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"更多"}));
  expect(document.querySelectorAll(".cs-chip")).toHaveLength(10);
  expect(screen.getByRole("button",{name:"收起靈感"})).toBeVisible();
});
it("keeps threads disabled and ignores their stale error when the rollout flag is off",()=>{
  h.enabled=false;h.historyError=new ApiError(401,"no_auth","no_auth");
  render(<StudioHome/>);
  expect(screen.getByText("工作室對話尚未開放，你仍可完成所有原有任務。")).toBeVisible();
  expect(h.historyOptions).toHaveBeenCalledWith(0,false);
  expect(screen.queryByRole("link",{name:"前往登入"})).not.toBeInTheDocument();
});
it("shows the localized level name and links the tile to the passport",()=>{
  render(<StudioHome/>);
  expect(screen.getByRole("link",{name:/KOC 新手/})).toHaveAttribute("href","/creator/passport");
});
it("greets the creator by name",()=>{
  render(<StudioHome/>);
  expect(screen.getByRole("heading",{level:1,name:/阿明，今天想創作些甚麼？/})).toBeInTheDocument();
});
it("counts the verified badges next to the recent threads",()=>{
  h.badges=[{id:"b1"},{id:"b2"}];
  render(<StudioHome/>);
  expect(screen.getByText(/2 個已核實徽章/)).toBeInTheDocument();
});
it("spells out the experience left before the next level",()=>{
  render(<StudioHome/>);
  expect(screen.getByText(/還差 2,655 經驗值到/)).toBeInTheDocument();
});
it("shows how many points are left before the next reward",()=>{
  h.balance=98765;
  h.gifts=[{id:"g1",name:"咖啡券",points_cost:100000,stock_remaining:5,status:"available",gift_type:"voucher"}];
  render(<StudioHome/>);
  expect(screen.getByText("咖啡券")).toBeInTheDocument();
  expect(screen.getByText("還差 1,235 分")).toBeInTheDocument();
});
it("offers the claim action as soon as a reward is affordable",()=>{
  h.gifts=[{id:"g1",name:"咖啡券",points_cost:500,stock_remaining:5,status:"available",gift_type:"voucher"}];
  render(<StudioHome/>);
  expect(screen.getByRole("link",{name:/去兌換/})).toHaveAttribute("href","/creator/rewards");
});
it("shows the level gate and deadline on today's missions",()=>{
  h.missions=[{id:"m1",slug:"tasting",title:"試飲任務",points_reward:200,required_level:"L2",deadline:"2026-12-01T00:00:00.000Z"}];
  render(<StudioHome/>);
  expect(screen.getByText("L2")).toBeInTheDocument();
  expect(screen.getByText(formatCreatorDate("2026-12-01T00:00:00.000Z", "zh")!)).toBeInTheDocument();
});
it("surfaces one unfinished mission above the composer",()=>{
  h.myMissions=[{id:"s1",status:"joined",missions:{slug:"tasting",title:"試飲任務",points_reward:200},creator_studio_available:false}];
  render(<StudioHome/>);
  expect(screen.getByRole("heading",{name:"試飲任務"})).toBeInTheDocument();
  expect(screen.getByRole("link",{name:"繼續"})).toBeInTheDocument();
});
it("renders English skill titles when the interface is English",()=>{
  h.lang="en";
  render(<StudioStarter/>);
  fireEvent.click(screen.getByRole("button",{name:"More"}));
  expect(screen.getByText("Read the image")).toBeInTheDocument();
  expect(screen.queryByText("看懂圖片問題")).not.toBeInTheDocument();
});
it("marks the applied idea and restores the previous draft on undo",()=>{
  render(<StudioStarter/>);
  const box=screen.getByRole("textbox",{name:"想問甚麼？"});
  const idea=screen.getByRole("button",{name:/挑一個適合我的任務/});
  fireEvent.click(idea);
  expect(idea).toHaveAttribute("aria-pressed","true");
  expect(box).toHaveValue("這週哪些任務最適合我的時間和內容方向？");
  fireEvent.click(screen.getByRole("button",{name:"還原"}));
  expect(box).toHaveValue("");
  expect(screen.queryByRole("button",{name:"還原"})).not.toBeInTheDocument();
});
it("clears the applied marker once the creator edits the prompt",()=>{
  render(<StudioStarter/>);
  const box=screen.getByRole("textbox",{name:"想問甚麼？"});
  fireEvent.click(screen.getByRole("button",{name:/挑一個適合我的任務/}));
  expect(screen.getByRole("button",{name:"還原"})).toBeInTheDocument();
  fireEvent.change(box,{target:{value:"改寫一下"}});
  expect(screen.queryByRole("button",{name:"還原"})).not.toBeInTheDocument();
});
it("starts the chat with Ctrl+Enter from the question box",async()=>{
  render(<StudioStarter/>);
  const box=screen.getByRole("textbox",{name:"想問甚麼？"});
  fireEvent.change(box,{target:{value:"幫我寫下一篇文案"}});
  fireEvent.keyDown(box,{key:"Enter",code:"Enter",ctrlKey:true});
  await waitFor(()=>expect(h.mutate).toHaveBeenCalledTimes(1));
});
it("counts characters only as the prompt nears the limit",()=>{
  render(<StudioStarter/>);
  const box=screen.getByRole("textbox",{name:"想問甚麼？"});
  expect(screen.queryByText(/\/4000$/)).not.toBeInTheDocument();
  fireEvent.change(box,{target:{value:"a".repeat(3700)}});
  expect(screen.getByText("3700/4000")).toBeInTheDocument();
});
it("emits activation events for the template, continue and reward actions",()=>{
  h.myMissions=[{id:"s1",status:"joined",missions:{slug:"tasting",title:"試飲任務",points_reward:200},creator_studio_available:false}];
  h.gifts=[{id:"g1",name:"咖啡券",points_cost:500,stock_remaining:5,status:"available",gift_type:"voucher"}];
  render(<StudioHome/>);
  fireEvent.click(screen.getByRole("button",{name:/挑一個適合我的任務/}));
  fireEvent.click(screen.getByRole("link",{name:"繼續"}));
  fireEvent.click(screen.getByRole("link",{name:/去兌換/}));
  expect(h.track).toEqual([
    ["template_applied",{locale:"zh",templateId:"pick",topic:"missions"}],
    ["continue_clicked",{locale:"zh",target:"mission"}],
    ["reward_card_clicked",{locale:"zh",rewardKind:"claimable"}],
  ]);
});

it("never greets a creator by their sign-in email",()=>{
  h.displayName="creator.qa1@adfocate.test";
  render(<StudioHome/>);
  expect(screen.getByRole("heading",{level:1,name:"今天，想創作些甚麼？"})).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent("creator.qa1@adfocate.test");
});
it("shows a quiet notice instead of an error when studio chat is switched off on the server",()=>{
  h.historyError=new ApiError(404,"studio_disabled","工作室尚未開放");
  render(<StudioHome/>);
  expect(screen.getByText("工作室對話尚未開放，你仍可照常完成任務。")).toBeVisible();
  expect(screen.queryByText("暫時讀取不到資料，已保存的內容不受影響。")).not.toBeInTheDocument();
});

it("combines starters with typed context, removes one and sends only the reviewed draft",async()=>{
  const onCreate=vi.fn();
  h.mutate.mockResolvedValue({result:{id:"combined"}});
  render(<StudioStarter brandId="brand-a" onCreate={onCreate}/>);
  const box=screen.getByRole("textbox",{name:"想問甚麼？"});
  fireEvent.change(box,{target:{value:"主題是週末咖啡店"}});
  const script=screen.getByRole("button",{name:/寫短片腳本/});
  const ideas=screen.getByRole("button",{name:/想貼文點子/});
  fireEvent.click(script);
  fireEvent.click(ideas);
  expect(script).toHaveAttribute("aria-pressed","true");
  expect(ideas).toHaveAttribute("aria-pressed","true");
  expect((box as HTMLTextAreaElement).value).toMatch(/^主題是週末咖啡店\n.*腳本.*\n.*貼文點子/);
  fireEvent.click(script);
  expect(script).toHaveAttribute("aria-pressed","false");
  expect((box as HTMLTextAreaElement).value).not.toContain("腳本");
  expect(h.mutate).not.toHaveBeenCalled();
  fireEvent.click(script);
  const initialPrompt=(box as HTMLTextAreaElement).value;
  fireEvent.click(screen.getByRole("button",{name:"開始討論"}));
  await waitFor(()=>expect(onCreate).toHaveBeenCalledOnce());
  expect(h.mutate).toHaveBeenCalledOnce();
  expect(h.mutate.mock.calls[0][0].payload).toMatchObject({brandId:"brand-a",title:"主題是週末咖啡店",initialPrompt});
});

it("keeps individual growth selections and undoes them one by one across the More toggle",()=>{
  render(<StudioStarter/>);
  const box=screen.getByRole("textbox",{name:"想問甚麼？"});
  fireEvent.change(box,{target:{value:"我的草稿"}});
  fireEvent.click(screen.getByRole("button",{name:"更多"}));
  fireEvent.click(screen.getByRole("button",{name:/檢討貼文表現/}));
  const before=(box as HTMLTextAreaElement).value;
  fireEvent.click(screen.getByRole("button",{name:/安排成長下一步/}));
  fireEvent.click(screen.getByRole("button",{name:"收起靈感"}));
  fireEvent.click(screen.getByRole("button",{name:"更多"}));
  for (const name of [/檢討貼文表現/,/安排成長下一步/]) {
    expect(screen.getByRole("button",{name})).toHaveAttribute("aria-pressed","true");
  }
  fireEvent.click(screen.getByRole("button",{name:"還原"}));
  expect(box).toHaveValue(before);
  fireEvent.click(screen.getByRole("button",{name:"還原"}));
  expect(box).toHaveValue("我的草稿");
  expect(h.mutate).not.toHaveBeenCalled();
});

it("rejects overflowing additions without truncating, sending or tracking a selection",()=>{
  render(<StudioStarter/>);
  const box=screen.getByRole("textbox",{name:"想問甚麼？"});
  const full="字".repeat(3999);
  fireEvent.change(box,{target:{value:full}});
  const chip=screen.getByRole("button",{name:/挑一個適合我的任務/});
  fireEvent.click(chip);
  expect(screen.getByRole("alert")).toHaveTextContent(/縮短草稿/);
  expect(box).toHaveValue(full);
  expect(chip).toHaveAttribute("aria-pressed","false");
  expect(h.track).toEqual([]);
  fireEvent.change(box,{target:{value:"短文"}});
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(chip);
  fireEvent.click(chip);
  expect(box).toHaveValue("短文");
  expect(h.track).toHaveLength(1);
});

it("inserts a confirmed experiment into unsent text once and restores the draft with Undo", async () => {
  const toggle = await openExperimentForHandoff();
  const box = screen.getByRole("textbox",{name:"想問甚麼？"});
  fireEvent.change(box,{target:{value:"我的草稿"}});
  fireEvent.click(screen.getByRole("button",{name:"請 Studio 幫我"}));
  const added = (box as HTMLTextAreaElement).value;
  expect(added).toMatch(/^我的草稿\n請幫我執行呢個成長實驗/);
  expect(added).toContain("實驗：");
  expect(added).toContain("比較方法：");
  expect(screen.getByRole("button",{name:"還原"})).toBeInTheDocument();
  const activeToggle = screen.getByRole("button",{name:/進行中的實驗/});
  expect(activeToggle).toHaveAttribute("aria-expanded","false");
  fireEvent.click(activeToggle);
  expect(activeToggle).toHaveAttribute("aria-expanded","true");
  fireEvent.click(screen.getByRole("button",{name:"請 Studio 幫我"}));
  expect(box).toHaveValue(added);
  expect(activeToggle).toHaveAttribute("aria-expanded","false");
  fireEvent.click(screen.getByRole("button",{name:"還原"}));
  expect(box).toHaveValue("我的草稿");
  expect(h.mutate).not.toHaveBeenCalled();
  expect(toggle).toBeInTheDocument();
});
it("keeps the experiment card open when the composer is full", async () => {
  await openExperimentForHandoff();
  const box = screen.getByRole("textbox",{name:"想問甚麼？"});
  const full = "字".repeat(3999);
  fireEvent.change(box,{target:{value:full}});
  fireEvent.click(screen.getByRole("button",{name:"請 Studio 幫我"}));
  expect(box).toHaveValue(full);
  expect(screen.getByRole("alert")).toHaveTextContent(/縮短草稿/);
  const activeToggle = screen.getByRole("button",{name:/進行中的實驗/});
  expect(activeToggle).toHaveAttribute("aria-expanded","true");
  expect(screen.getByText("追蹤中")).toBeVisible();
});
it("does not hand off while a create command is pending", async () => {
  h.pending = true;
  await openExperimentForHandoff();
  const box = screen.getByRole("textbox",{name:"想問甚麼？"});
  expect(box).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"請 Studio 幫我"}));
  expect(box).toHaveValue("");
  const activeToggle = screen.getByRole("button",{name:/進行中的實驗/});
  expect(activeToggle).toHaveAttribute("aria-expanded","true");
  expect(screen.getByText("追蹤中")).toBeVisible();
});
it("hands an edited sponsor introduction to Studio without losing the draft and restores it with Undo", async () => {
  h.review = { sponsorKit: true };
  render(<StudioStarter growth={createSampleGrowthOverview()}/>);
  const toggle = await screen.findByRole("button", { name: /品牌合作簡介/ });
  const box = screen.getByRole("textbox", { name: "想問甚麼？" });
  fireEvent.change(box, { target: { value: "保留我的草稿" } });
  fireEvent.click(toggle);
  const editor = screen.getByRole("textbox", { name: "品牌合作簡介文字" });
  fireEvent.change(editor, { target: { value: "我係咖啡創作者，只引用已核實資料。" } });
  fireEvent.click(screen.getByRole("button", { name: "請 Studio 幫我寫合作邀請" }));
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  const added = (box as HTMLTextAreaElement).value;
  expect(added).toContain("保留我的草稿" + String.fromCharCode(10) + "請幫我寫一段簡短、真實嘅品牌合作邀請訊息");
  expect(added).toContain("我係咖啡創作者，只引用已核實資料。");
  expect(added).toContain("尚未齊備嘅證明：已驗證社群帳號。");
  expect(screen.getByRole("button", { name: "還原" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "還原" }));
  expect(box).toHaveValue("保留我的草稿");
  expect(h.mutate).not.toHaveBeenCalled();
});
it("keeps the chosen comparison open at the length limit and appends it only once with Undo", () => {
  render(<StudioStarter growth={createSampleGrowthOverview()}/>);
  const box = screen.getByRole("textbox", { name: "想問甚麼？" });
  const long = "字".repeat(3999);
  fireEvent.change(box, { target: { value: long } });
  const compare = screen.getByRole("button", { name: "比較貼文" });
  fireEvent.click(compare);
  fireEvent.click(screen.getByRole("button", { name: "留言" }));
  const ask = screen.getByRole("button", { name: "請 Studio 建議下一步" });
  fireEvent.click(ask);
  expect(box).toHaveValue(long);
  expect(compare).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("alert")).toHaveTextContent("縮短草稿");
  fireEvent.change(box, { target: { value: "保留這個想法" } });
  fireEvent.click(ask);
  const added = (box as HTMLTextAreaElement).value;
  expect(added).toMatch(/^保留這個想法\n比較我最近 3 篇貼文同之前 3 篇嘅留言中位數/);
  fireEvent.click(compare);
  expect(screen.getByRole("button", { name: "留言" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "請 Studio 建議下一步" }));
  expect(box).toHaveValue(added);
  fireEvent.click(screen.getByRole("button", { name: "還原" }));
  expect(box).toHaveValue("保留這個想法");
  expect(h.mutate).not.toHaveBeenCalled();
});

it("checks one requested review change and hands it to Studio without losing the draft", async () => {
  h.review = { revisionChecklist: createReviewRevisionChecklistClient() };
  render(<StudioStarter growth={createSampleGrowthOverview()}/>);
  const toggle = await screen.findByRole("button", { name: /重新提交前核對/ });
  const box = screen.getByRole("textbox", { name: "想問甚麼？" });
  fireEvent.change(box, { target: { value: "我的草稿" } });
  fireEvent.click(toggle);
  const first = screen.getByRole("checkbox", { name: "清楚標明付費合作關係。" });
  fireEvent.click(first);
  await waitFor(() => expect(toggle).toHaveTextContent("已核對 1/2 項修改"));
  fireEvent.click(within(screen.getAllByRole("listitem")[0]).getByRole("button", { name: "請 Studio 幫我" }));
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  const added = (box as HTMLTextAreaElement).value;
  expect(added).toMatch(/^我的草稿\n請幫我處理一項品牌審核指出嘅修改/);
  expect(added).toContain("修改項目（必須）：清楚標明付費合作關係。");
  fireEvent.click(screen.getByRole("button", { name: "還原" }));
  expect(box).toHaveValue("我的草稿");
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("checkbox", { name: "清楚標明付費合作關係。" })).toBeChecked();
  expect(h.mutate).not.toHaveBeenCalled();
});
it("keeps edits, mission and language context when starting a mixed request",async()=>{
  h.lang="en";
  h.missions=[{id:"mission-a",title:"Coffee week"}];
  h.mutate.mockResolvedValue({result:{id:"first"}});
  render(<StudioStarter/>);
  const box=screen.getByRole("textbox",{name:"What would you like to ask?"});
  fireEvent.change(screen.getByRole("combobox",{name:"Mission (optional)"}),{target:{value:"mission-a"}});
  fireEvent.click(screen.getByRole("button",{name:/Script a reel/}));
  expect((box as HTMLTextAreaElement).value).toMatch(/script/i);
  fireEvent.change(box,{target:{value:"Keep the hook. Use plain English."}});
  fireEvent.click(screen.getByRole("button",{name:/Brainstorm posts/}));
  const prompt=(box as HTMLTextAreaElement).value;
  expect(prompt).toMatch(/^Keep the hook. Use plain English.\n.*post ideas/);
  fireEvent.keyDown(box,{key:"Enter"});
  await waitFor(()=>expect(h.mutate).toHaveBeenCalledOnce());
  expect(h.mutate.mock.calls[0][0].payload).toMatchObject({missionId:"mission-a",title:"Coffee week",initialPrompt:prompt});
});
