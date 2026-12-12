import type { StudioTopic } from "./types";
import { MEMORY_LENGTH } from "./brand";

// A topic is only a history label. The assistant chooses its own combination of
// available tools from the entire request, on every turn.
export function inferTopic(text: string): StudioTopic {
  if (/積分|獎賞|兌換|收益|錢包|points?|reward|redeem|earning|wallet/i.test(text)) return "rewards";
  if (/成效|表現|觸及|互動率|檢討|分析|analytics|performance|engagement|review my post/i.test(text)) return "performance";
  if (/任務|退修|接單|交稿|mission|deliverable|submission/i.test(text)) return "missions";
  return "creation";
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

// Only propose a creator's own words. Nothing is retained until reviewed.
export function memoryCandidate(text: string) {
  const line = text.split(/[\n。！!？?]/).map(s => s.trim()).find(s =>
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
