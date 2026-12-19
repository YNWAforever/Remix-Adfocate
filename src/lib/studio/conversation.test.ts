import { expect, it } from "vitest";
import { brandContext, defaultBrand, MAX_MEMORIES, parseBrandProfile, recordSuggestionReview } from "./brand";
import { conversationSubject, followUps, inferTopic, memoryCandidate, nextSkillHint, refreshedThreadTitle, splitChoices } from "./conversation";
import { creativeTasks } from "./creativeTasks";

const replyChoices = (answer: string) => splitChoices(answer).options;

it("labels a mixed goal without limiting which skills can answer it", () => {
  expect(inferTopic("檢討上一個任務的成效，再幫我改寫文案")).toBe("performance");
  expect(inferTopic("What can I redeem with my points?")).toBe("rewards");
  expect(inferTopic("想找一個新任務")).toBe("missions");
  expect(inferTopic("Draft a caption")).toBe("creation");
});

it("recognizes bilingual carousel requests and suggests other useful formats without repeating the current one", () => {
  expect(creativeTasks("Plan a carousel for the launch")).toEqual(["carousel"]);
  expect(creativeTasks("幫我規劃 IG 輪播內容")).toEqual(["carousel"]);
  expect(creativeTasks("Write a caption and plan a carousel")).toEqual(["caption", "carousel"]);
  const en = (_zh: string, text: string) => text;
  const suggestions = followUps([{ role: "user", content: "Plan a carousel" }], "creation", en);
  expect(suggestions).toEqual(["Try another angle", "Turn it into an IG caption", "Make a 30-second script"]);
  expect(suggestions).not.toContain("Plan a carousel");
  expect(nextSkillHint([{ role: "assistant", content: "**Carousel outline**\n\n- Slide 1" }], en))
    .toEqual({ label: "Next", text: "Turn this carousel into an IG caption" });
});

it("extracts distinct, ordered options without turning ordinary lists or long drafts into buttons", () => {
  expect(replyChoices("試試哪個角度？\nA. 第一杯\nB. 店主\nC. 老顧客")).toEqual(["第一杯","店主","老顧客"]);
  expect(replyChoices("**A.** Short\n**B.** Sweet")).toEqual(["Short","Sweet"]);
  expect(splitChoices("Pick one\nA. Short\nB. Sweet").text).toBe("Pick one");
  expect(replyChoices("1. prep\n2. shoot")).toEqual([]);
  expect(replyChoices("A. Same\nB. Same")).toEqual([]);
  expect(replyChoices("A. First\nC. Third")).toEqual([]);
  expect(replyChoices("A. First\nB. " + "a".repeat(170))).toEqual([]);
});

it("suggests a preference from the creator's own words and excludes one-off requests", () => {
  expect(memoryCandidate("記住：用廣東話口語。幫我寫文案")).toBe("用廣東話口語");
  expect(memoryCandidate("Draft a caption.\nI prefer a warm voice!")).toBe("I prefer a warm voice");
  expect(memoryCandidate("今次寫得短啲")).toBeUndefined();
});

it("bounds profile data and withholds paused memories from assistant context", () => {
  const draft = { ...defaultBrand.profile, name: "  茶店 ", memories: ["短句", "短句"], secret: "no" };
  const profile = parseBrandProfile(draft)!;
  expect(brandContext(profile)).toEqual({name:"茶店", preferences:["短句"]});
  expect(brandContext({ ...profile, memoryEnabled: false })).toEqual({name:"茶店"});
  expect(parseBrandProfile({ ...draft, memories: ["a".repeat(241)] })).toBeNull();
  expect(parseBrandProfile({ ...draft, memories: Array(21).fill("a") })).toBeNull();
  expect(parseBrandProfile({ ...draft, name: 1 })).toBeNull();
});

it("keeps suggestion history in the profile without adding it to the assistant's brand context", () => {
  const id = crypto.randomUUID();
  const draft = { ...defaultBrand.profile, name: "茶店", memories: ["短句"], reviewedMessageIds: [id, id] };
  const profile = parseBrandProfile(draft)!;
  expect(profile).toMatchObject({ reviewedMessageIds: [id] });
  expect(brandContext(profile)).toEqual({ name: "茶店", preferences: ["短句"] });
  expect(brandContext({ ...profile, memoryEnabled: false })).toEqual({ name: "茶店" });
  expect(parseBrandProfile({ ...draft, reviewedMessageIds: ["原始訊息"] })).toBeNull();
  expect(parseBrandProfile({ ...draft, reviewedMessageIds: [null] })).toBeNull();
  expect(parseBrandProfile({ ...draft, reviewedMessageIds: id })).toBeNull();
  expect(parseBrandProfile({ ...draft, reviewedMessageIds: Array(MAX_MEMORIES + 1).fill(id) })).toBeNull();
});

it("keeps the newest suggestion review when the brand history is full", () => {
  const previous = Array.from({ length: MAX_MEMORIES }, () => crypto.randomUUID());
  const newest = crypto.randomUUID();
  const updated = recordSuggestionReview({ ...defaultBrand.profile, reviewedMessageIds: previous }, newest);
  const saved = parseBrandProfile(updated);
  expect(saved?.reviewedMessageIds).toEqual([newest, ...previous.slice(0, -1)]);
  expect(brandContext(saved!)).toEqual({});
});

it("keeps follow-ups relevant across short replies and blends goals without routing bullet points to rewards", () => {
  const en = (_zh: string, text: string) => text;
  const suggestions = (content: string, prior = "") => followUps([
    {role:"user",content:prior}, {role:"assistant",content:"Check your points"}, {role:"user",content},
  ], "creation", en);
  expect(suggestions("Yes, please", "Review engagement")).toContain("What should I change?");
  expect(suggestions("Write a caption", "Review engagement")).not.toContain("What should I change?");
  expect(suggestions("Check my points and find a mission")).toEqual(expect.arrayContaining(["Check point history","Compare effort and requirements"]));
  expect(suggestions("分析成效再寫文案")).toEqual(expect.arrayContaining(["What should I change?", "Try another angle"]));
  expect(suggestions("Turn the key points into a caption")).not.toContain("Check point history");
  expect(inferTopic("Three bullet points for my caption")).toBe("creation");
  expect(inferTopic("Check my points")).toBe("rewards");
});

it("offers only a lasting preference, not the adjacent task, opt-outs or a question", () => {
  expect(memoryCandidate("Draft a post. I prefer short sentences. Write three captions.")).toBe("I prefer short sentences");
  expect(memoryCandidate("Remember that I like 1.5 second cuts. Plan the shots.")).toBe("I like 1.5 second cuts");
  expect(memoryCandidate("I like the second option for this post only.")).toBeUndefined();
  expect(memoryCandidate("My audience is changing?")).toBeUndefined();
  expect(memoryCandidate("I prefer terse copy. Don't remember this.")).toBeUndefined();
  expect(memoryCandidate("請記住：我喜歡短句。今次唔好記住。")).toBeUndefined();
  expect(memoryCandidate("我喜歡第二個選項")).toBeUndefined();
});

it("keeps preference sentences out of titles and preserves decimals", () => {
  expect(conversationSubject("Plan a café launch. I prefer short sentences.")).toBe("Plan a café launch");
  expect(conversationSubject("I prefer short sentences. Plan a 1.5 minute reel.")).toBe("Plan a 1.5 minute reel");
  expect(conversationSubject("記住：用短句。幫我寫開場")).toBe("幫我寫開場");
  expect(conversationSubject("I prefer short sentences.")).toBeUndefined();
});

it("builds a refreshed thread title from the latest substantive turn", () => {
  expect(refreshedThreadTitle([
    { role: "user", content: "Plan my café launch." },
    { role: "assistant", content: "Sure." },
    { role: "user", content: "A" },
    { role: "user", content: "Write a 30-second reel script for the launch." },
  ], "Plan my café launch.")).toBe("Write a 30-second reel script for the launch");
  expect(refreshedThreadTitle([
    { role: "user", content: "Tell me the weather." },
    { role: "assistant", content: "Sunny." },
  ], "Keep me")).toBe("Tell me the weather");
  expect(refreshedThreadTitle([{ role: "user", content: "A" }], "Keep me")).toBe("Keep me");
});

it("offers the next missing creative step across short replies and resets when goals change", () => {
  const suggestions = (...turns:string[]) => followUps(turns.map(content=>({role:"user" as const,content})), "creation", (_,en)=>en);
  expect(suggestions("Write an Instagram caption", "yes")).toEqual(["Try another angle","Make a 30-second script","Make a shot list"]);
  expect(suggestions("寫文案同短片腳本")).toEqual(["Try another angle","Make a shot list","Suggest three hooks"]);
  expect(suggestions("Plan the shots and draft a script")).toContain("Turn it into an IG caption");
  expect(suggestions("Write a caption","找任務")).toContain("Compare effort and requirements");
  expect(suggestions("寫腳本","查積分")).toContain("Check point history");
});

it("proposes the natural next asset from the last answer", () => {
  const en = (_zh: string, text: string) => text;
  const zh = (chinese: string) => chinese;
  const last = (content: string) => nextSkillHint([{role:"user",content:"Any format"}, {role:"assistant",content}], en);
  expect(last("**Caption ideas**\n\nCaption one")).toEqual({label:"Next", text:"Turn this into a 30-second script"});
  expect(last("A 30-second reel script with a hook")?.text).toBe("Build the shot list");
  expect(last("**Shot list**\n\n1. Establishing shot")?.text).toBe("Suggest three hooks");
  expect(last("Three hooks:\n1. Open with a question")?.text).toBe("Turn this into an IG caption");
  expect(nextSkillHint([{role:"assistant",content:"Plain reply"}], en)).toBeNull();
  expect(nextSkillHint([{role:"user",content:"Write a caption"}], en)).toBeNull();
  expect(nextSkillHint([{role:"assistant",content:"Caption ideas"}], zh)).toEqual({label:"下一步", text:"把文案變成 30 秒腳本"});
  expect(nextSkillHint([{role:"assistant",content:"**你的品牌 · 30 秒短片**\n\n- 近鏡"}], zh)).toEqual({label:"下一步", text:"整理拍攝清單"});
});
