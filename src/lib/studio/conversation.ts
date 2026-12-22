import type { StudioMessage, StudioTopic } from "./types";
import { creativeTasks, type CreativeTask } from "./creativeTasks";
import { MEMORY_LENGTH } from "./brand";

// These signals guide the UI only. Keep the original request intact for the assistant.
function topicSignals(text: string): StudioTopic[] {
  const topics: StudioTopic[] = [];
  const account = text.replace(/\b(?:bullet|key|talking|main|pain|selling|data)\s+points?\b/gi, "");
  if (/積分|獎賞|兌換|收益|錢包|\b(?:points|point history|rewards?|redeem|earnings?|wallet)\b/i.test(account)) topics.push("rewards");
  if (/成效|表現|觸及|互動率|檢討|分析|analytics|performance|engagement|review my post/i.test(text)) topics.push("performance");
  if (/任務|退修|接單|交稿|\b(?:missions?|deliverables?|submissions?)\b/i.test(text)) topics.push("missions");
  if (/文案|腳本|短片|開場|拍攝清單|輪播|改寫|\b(?:captions?|scripts?|reels?|hooks?|shot list|carousels?|rewrite)\b/i.test(text)) topics.push("creation");
  return topics;
}

export function inferTopic(text: string): StudioTopic {
  return topicSignals(text)[0] ?? "creation";
}

// A short reply like "yes" or an option label shouldn't reset the conversation.
// Only inspect the creator's turns. A new explicit goal supersedes the previous one.
export function followUps(messages: readonly Pick<StudioMessage, "role" | "content">[], fallback: StudioTopic, tx: Localize) {
  let topics: StudioTopic[] = [];
  let requested: CreativeTask[] = [];
  for (const turn of messages.slice(-8).reverse()) {
    if (turn.role !== "user") continue;
    topics = topicSignals(turn.content);
    requested = creativeTasks(turn.content);
    if (requested.length && !topics.includes("creation")) topics.push("creation");
    if (topics.length) break;
  }
  if (!topics.length) topics = [fallback];
  const groups = topics.map(topic => {
    if (topic !== "creation" || !requested.length) return nextSteps(topic, tx);
    const [angle, caption, script] = nextSteps(topic, tx);
    const steps: [CreativeTask, string][] = [
      ["caption", caption], ["script", script],
      ["shot list", tx("整理拍攝清單", "Make a shot list")],
      ["hooks", tx("建議三個開場白", "Suggest three hooks")],
      ["carousel", tx("規劃輪播內容", "Plan a carousel")],
    ];
    return [angle, ...steps.filter(([task]) => !requested.includes(task)).map(([, label]) => label)];
  });
  // Give each goal a turn before offering a second suggestion for the same goal.
  return [...new Set([...groups.map(group => group[0]), ...groups[0].slice(1)])].slice(0, 3);
}

export function splitChoices(answer: string) {
  const options: string[] = [];
  const body: string[] = [];
  const unchanged = { text: answer, options: [] as string[] };
  for (const line of answer.split("\n")) {
    const match = line.trim().match(/^(?:[-*]\s+)?(?:\*\*)?([ABC])[.、．:：)]\s*(.+)$/);
    if (!match) { body.push(line); continue; }
    if (match[1] !== "ABC"[options.length]) return unchanged;
    const option = match[2].replaceAll("**", "").trim();
    if (!option || option.length > 160) return unchanged;
    options.push(option);
  }
  return options.length >= 2 && new Set(options).size === options.length
    ? { text: body.join("\n").trim(), options } : unchanged;
}

// English sentence breaks need whitespace so prices and names like example.com survive.
const sentenceBreak = /[\n。！!]|[.](?=\s|$)|(?<=[?？])/;

export function conversationSubject(text: string) {
  return text.split(sentenceBreak).map(part => part.trim()).find(part => part && !memoryCandidate(part));
}

// A refreshed title should describe where the conversation has moved, not
// just the first message. Short replies and one-token option picks are skipped.
export function refreshedThreadTitle(
  messages: readonly Pick<StudioMessage, "role" | "content">[],
  current: string,
) {
  for (const turn of [...messages].slice(-12).reverse()) {
    if (turn.role !== "user") continue;
    const candidate = conversationSubject(turn.content);
    if (!candidate || [...candidate].length < 6) continue;
    if (/^(?:yes|no|ok|okay|好|好的|係|是|A|B|C)$/i.test(candidate.trim())) continue;
    return [...candidate].slice(0, 72).join("");
  }
  return current;
}

// Only propose a creator's own words. Nothing is retained until reviewed.
export function memoryCandidate(text: string) {
  if (/唔好記|不要記|不用記|別記|毋須記|(?:do not|don['’]t|never)\s+(?:save|remember|store)|forget (?:this|that)/i.test(text)) return;
  const line = text.split(sentenceBreak).map(s => s.trim()).find(s =>
    !/[?？]|今次|這次|這篇|呢篇|(?:this|just) (?:once|time|post|draft|campaign)|\bfor now\b/i.test(s) &&
    !/^(?:我(?:哋)?(?:鍾意|喜歡)(?:第.{1,3}個|[ABC](?:選項)?$)|I (?:like|prefer) (?:the )?(?:option\b|first\b|second\b|third\b|[ABC]$))/i.test(s) &&
    /^(?:請|麻煩|幫我)?(?:以後|下次|之後都|記住|記低|我(?:哋)?(?:鍾意|喜歡|偏好|通常|習慣|想每次|的受眾|嘅受眾)|(?:please )?remember\b|i (?:prefer|always|usually|like)\b|my (?:audience|brand|tone)\b|from now on\b)/i.test(s));
  const candidate = line?.replace(/^(?:(?:請|麻煩|幫我)?(?:記住|記低)|(?:please )?remember(?: that)?\b)[,，:：\s]*/i, "").trim();
  return candidate && candidate.length <= MEMORY_LENGTH ? candidate : undefined;
}

type Localize = (zh: string, en: string) => string;

export function nextSteps(topic: StudioTopic, tx: Localize) {
  switch (topic) {
    case "rewards": return [
      tx("看看積分紀錄", "Check point history"),
      tx("哪些任務能幫我達標？", "Which missions would get me there?"),
    ];
    case "missions": return [
      tx("比較時間和要求", "Compare effort and requirements"),
      tx("整理拍攝清單", "Make a shot list"),
      tx("幫我寫第一版", "Draft a first version"),
    ];
    case "performance": return [
      tx("下次可以怎樣改？", "What should I change?"),
      tx("改寫下一篇文案", "Rewrite my next caption"),
    ];
    default: return [
      tx("換個角度", "Try another angle"),
      tx("改成 IG 文案", "Turn it into an IG caption"),
      tx("寫成 30 秒腳本", "Make a 30-second script"),
    ];
  }
}

// A single primary next action derived from the last answer's creative format.
// The chat shows it as a system suggestion so a creator who just received a
// caption is nudged toward the natural next asset: a script, a shot list or a
// hook. The creator still chooses to send it.
export type SkillHint = { label: string; text: string };
const skillPipeline: Record<CreativeTask, { zh: string; en: string }> = {
  caption: { zh: "把文案變成 30 秒腳本", en: "Turn this into a 30-second script" },
  script: { zh: "整理拍攝清單", en: "Build the shot list" },
  "shot list": { zh: "建議三個開場白", en: "Suggest three hooks" },
  hooks: { zh: "改成 IG 文案", en: "Turn this into an IG caption" },
  carousel: { zh: "把輪播內容寫成 IG 文案", en: "Turn this carousel into an IG caption" },
};

// A lenient detector for an assistant answer's primary format. Unlike
// `creativeTasks`, this is not rejected when the answer mentions other
// formats in passing; the first, most concrete format wins.
function answerFormat(content: string): CreativeTask | undefined {
  if (/輪播|\b(?:carousels?|slide deck)\b/i.test(content)) return "carousel";
  if (/拍攝清單|鏡頭清單|\b(?:shot lists?|plan the shots)\b/i.test(content)) return "shot list";
  if (/腳本|分鏡稿|短片|\b(?:scripts?|screenplays?|reel script|30-second)\b/i.test(content)) return "script";
  if (/開場白|開場句|\b(?:hooks?)\b/i.test(content)) return "hooks";
  if (/文案|貼文開場|\b(?:captions?|post copy|opening lines)\b/i.test(content)) return "caption";
  return undefined;
}

export function nextSkillHint(
  messages: readonly Pick<StudioMessage, "role" | "content">[],
  tx: Localize,
): SkillHint | null {
  const answer = [...messages].reverse().find(turn => turn.role === "assistant");
  if (!answer) return null;
  const primary = answerFormat(answer.content);
  if (!primary) return null;
  return { label: tx("下一步", "Next"), text: tx(skillPipeline[primary].zh, skillPipeline[primary].en) };
}
