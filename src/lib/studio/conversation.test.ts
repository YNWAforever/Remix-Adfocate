import { expect, it } from "vitest";
import { brandContext, defaultBrand, MAX_MEMORIES, parseBrandProfile, recordSuggestionReview } from "./brand";
import { inferTopic, memoryCandidate, splitChoices } from "./conversation";

const replyChoices = (answer: string) => splitChoices(answer).options;

it("labels a mixed goal without limiting which skills can answer it", () => {
  expect(inferTopic("檢討上一個任務的成效，再幫我改寫文案")).toBe("performance");
  expect(inferTopic("What can I redeem with my points?")).toBe("rewards");
  expect(inferTopic("想找一個新任務")).toBe("missions");
  expect(inferTopic("Draft a caption")).toBe("creation");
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
