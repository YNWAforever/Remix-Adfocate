import {
  CAMPAIGN_CONTEXT_LIMITS,
  type CampaignContextDraft,
} from "@/lib/planning/campaignContext";

/**
 * Deterministic preview helper. It copies explicit campaign details from one
 * message and never saves them. Missing details stay empty for creator review.
 */
export function suggestCampaignContext(message: string): CampaignContextDraft | null {
  const text = clean(message, 1_200);
  if (!text) return null;
  const launch = launchFields(text);
  const explicitTitle = explicitCampaignTitle(text);
  const title = clean(explicitTitle || launch.title, CAMPAIGN_CONTEXT_LIMITS.title);
  if (!title) return null;
  const objective = clean(launch.objective, CAMPAIGN_CONTEXT_LIMITS.objective);
  const audience = clean(audienceField(text), CAMPAIGN_CONTEXT_LIMITS.audience);
  const channels = knownValues(text, [
    ["Instagram", /\binstagram\b|\big\b/i],
    ["Reels", /\breels?\b/i],
    ["TikTok", /\btiktok\b/i],
    ["YouTube", /\byoutube\b/i],
    ["Facebook", /\bfacebook\b/i],
    ["Xiaohongshu", /\bxiaohongshu\b|小紅書|小红书/i],
  ], CAMPAIGN_CONTEXT_LIMITS.channels);
  const deliverables = deliverableValues(text);
  const deadline = deadlineField(text);
  const evidence = [
    audience,
    channels.length > 0,
    deliverables.length > 0,
    Boolean(deadline),
  ].filter(Boolean).length;
  if (!evidence) return null;
  return {
    title,
    objective,
    audience,
    channels,
    deliverables,
    keyFacts: [],
    deadline,
  };
}

function clean(value: string, max: number): string {
  let out = "";
  for (const char of value.normalize("NFC")) {
    const code = char.codePointAt(0) ?? 0;
    out += code <= 0x1f || code === 0x7f ? " " : char;
  }
  return out.replace(/\s+/g, " ").trim().slice(0, max);
}

function firstClean(value: string, max: number): string {
  return clean(value, max).replace(/^["'「『]+|["'」』]+$/g, "").trim();
}

function explicitCampaignTitle(text: string): string {
  const match = /(?:campaign(?:\s+name)?|活動名稱)\s*[:：]\s*([^,，.。!?！？；;\n]{2,80})/i.exec(text);
  return match ? firstClean(match[1], CAMPAIGN_CONTEXT_LIMITS.title) : "";
}

function launchFields(text: string): { title: string; objective: string } {
  const raw = /(?:^|[\s,，。.!！？?；;])(?:please\s+|help\s+me\s+|我想|想|請|幫我)?(launch|promote|advertise|announce|plan|run)\s+(?:a\s+|an\s+|the\s+)?([^,!.?;，。！？；\n]{2,80}?)(?=\s+(?:for|to|on|across|by|with|using)\b|[,!.?;，。！？；]|$)/i.exec(text);
  if (raw) {
    const title = firstClean(raw[2], CAMPAIGN_CONTEXT_LIMITS.title);
    return {
      title: titleCase(title),
      objective: titleCase(firstClean(`${raw[1]} ${title}`, CAMPAIGN_CONTEXT_LIMITS.objective)),
    };
  }
  const chinese = /(?:幫我|請|我想|想)?\s*(推廣|宣傳|預告|介紹|規劃|籌備)\s*([^,，。.!！？?；;\n]{2,50}?)(?=，|,|。|[.!！？?]|；|;|平台|渠道|對象|受眾|截止|需要|目標|$)/.exec(text);
  if (!chinese) return { title: "", objective: "" };
  const title = firstClean(chinese[2], CAMPAIGN_CONTEXT_LIMITS.title);
  return {
    title,
    objective: firstClean(`${chinese[1]}${title}`, CAMPAIGN_CONTEXT_LIMITS.objective),
  };
}

function titleCase(value: string): string {
  return value ? value[0].toUpperCase() + value.slice(1) : value;
}

function audienceField(text: string): string {
  const labeled = /(?:target\s+audience|audience)\s*(?:is|are|[:：])\s*([^,，.。!?！？；;\n]{2,160}?)(?=\s+(?:on|across|by|with|using)\b|[,，.。!?！？；;]|$)/i.exec(text)
    ?? /(?:目標受眾|受眾|對象)\s*(?:是|為|[:：])?\s*([^,，.。!?！？；;\n]{2,160}?)(?=，|,|。|[.!！？?]|；|;|平台|渠道|截止|需要|目標|$)/.exec(text);
  if (labeled) return firstClean(labeled[1], CAMPAIGN_CONTEXT_LIMITS.audience);
  const contextual = /\b(?:for|targeting|aimed\s+at|to\s+reach)\s+([^,!.?;，。！？；\n]{2,160}?)(?=\s+(?:on|across|by|with|using)\b|[,!.?;，。！？；]|$)/i.exec(text);
  const value = contextual ? firstClean(contextual[1], CAMPAIGN_CONTEXT_LIMITS.audience) : "";
  return /^(?:instagram|reels?|tiktok|youtube|facebook|xiaohongshu)$/i.test(value) ? "" : value;
}

function knownValues(text: string, entries: ReadonlyArray<readonly [string, RegExp]>, max: number): string[] {
  return entries.flatMap(([value, pattern]) => {
    const match = pattern.exec(text);
    return match ? [{ value, index: match.index }] : [];
  }).sort((first, second) => first.index - second.index).slice(0, max).map(item => item.value);
}

function deliverableValues(text: string): string[] {
  return [
    { en: "Caption", zh: "文案", pattern: /captions?|post copy|文案|貼文/i },
    { en: "Reel script", zh: "短片腳本", pattern: /(?:short[- ]video|video|reel)\s+script|短片腳本/i },
    { en: "Shot list", zh: "拍攝清單", pattern: /shot list|filming checklist|拍攝清單/i },
    { en: "Carousel", zh: "輪播", pattern: /carousel|輪播/i },
    { en: "Invitation", zh: "邀請訊息", pattern: /invitations?\b|邀請(?:訊息|內容|文案)/i },
  ].flatMap(item => {
    const match = item.pattern.exec(text);
    if (!match) return [];
    const label = /[\u3400-\u9fff]/.test(match[0]) ? item.zh : item.en;
    return [{ value: label.slice(0, CAMPAIGN_CONTEXT_LIMITS.deliverable), index: match.index }];
  }).sort((first, second) => first.index - second.index)
    .slice(0, CAMPAIGN_CONTEXT_LIMITS.deliverables)
    .map(item => item.value);
}

function validDate(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

function deadlineField(text: string): string | null {
  const candidates: Array<{ index: number; value: string | null }> = [];
  for (const match of text.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) {
    candidates.push({ index: match.index ?? 0, value: validDate(Number(match[1]), Number(match[2]), Number(match[3])) });
  }
  for (const match of text.matchAll(/(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/g)) {
    candidates.push({ index: match.index ?? 0, value: validDate(Number(match[1]), Number(match[2]), Number(match[3])) });
  }
  for (const match of text.matchAll(/\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?),?\s+(20\d{2})\b/gi)) {
    candidates.push({ index: match.index ?? 0, value: validDate(Number(match[3]), MONTHS[match[2].toLowerCase()], Number(match[1])) });
  }
  for (const match of text.matchAll(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2}),?\s+(20\d{2})\b/gi)) {
    candidates.push({ index: match.index ?? 0, value: validDate(Number(match[3]), MONTHS[match[1].toLowerCase()], Number(match[2])) });
  }
  return candidates.sort((first, second) => first.index - second.index).find(item => item.value)?.value ?? null;
}

export function campaignSuggestionFingerprint(draft: CampaignContextDraft): string {
  return JSON.stringify(draft);
}

export function campaignSuggestionDiffers(current: CampaignContextDraft, suggestion: CampaignContextDraft): boolean {
  const scalarKeys = ["title", "objective", "audience", "deadline"] as const;
  if (scalarKeys.some(key => Boolean(suggestion[key]) && current[key] !== suggestion[key])) return true;
  for (const key of ["channels", "deliverables", "keyFacts"] as const) {
    if (suggestion[key].some(item => !current[key].includes(item))) return true;
  }
  return false;
}
