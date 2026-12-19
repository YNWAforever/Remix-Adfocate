import {
  CAMPAIGN_CONTEXT_LIMITS,
  type CampaignContext,
  type CampaignContextDraft,
} from "@/lib/planning/campaignContext";

const CHANNELS: ReadonlyArray<readonly [string, RegExp]> = [
  ["Instagram", /\binstagram\b|\big\b/i],
  ["Reels", /\breels?\b/i],
  ["TikTok", /\btiktok\b/i],
  ["YouTube", /\byoutube\b/i],
  ["Facebook", /\bfacebook\b/i],
  ["Xiaohongshu", /\bxiaohongshu\b|小紅書|小红书/i],
];

const REQUEST_PREFIX = /^(?:(?:please|and|(?:can|could|would) you)\s+|請|幫我|把|將)+/i;
const NEGATED_REQUEST = /\b(?:don['’]t|do not|never|instead of)\b|不要(?:更改|改|移除|取消)|唔好/i;
const CORRECTION_START = /^(?:change|update|set|move|rename|drop|remove|clear|delete|goal|objective|audience|target audience|deadline|deliverables?|platforms?|channels?)\b|^(?:活動(?:名稱)?改|目標|受眾|對象|平台|渠道|交付|截止|期限|取消|移除)/i;

/**
 * Deterministic preview helper. It copies explicit campaign details from one
 * message and never saves them. Missing details stay empty for creator review.
 */
export function suggestCampaignContext(message: string): CampaignContextDraft | null {
  const text = clean(message.slice(0, 1_200), 1_200);
  // A correction can contain a launch verb inside the new goal or audience.
  if (!text || NEGATED_REQUEST.test(text) || CORRECTION_START.test(text.replace(REQUEST_PREFIX, ""))) return null;
  const launch = launchFields(text);
  const explicitTitle = explicitCampaignTitle(text);
  const title = clean(explicitTitle || launch.title, CAMPAIGN_CONTEXT_LIMITS.title);
  if (!title) return null;
  const objective = clean(launch.objective, CAMPAIGN_CONTEXT_LIMITS.objective);
  const audience = clean(audienceField(text), CAMPAIGN_CONTEXT_LIMITS.audience);
  const channels = knownValues(text, CHANNELS, CAMPAIGN_CONTEXT_LIMITS.channels);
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

export function campaignDraftFromContext(campaign: CampaignContext): CampaignContextDraft {
  return {
    title: campaign.title,
    objective: campaign.objective,
    audience: campaign.audience,
    channels: [...campaign.channels],
    deliverables: [...campaign.deliverables],
    keyFacts: [...campaign.keyFacts],
    deadline: campaign.deadline,
  };
}

/**
 * Detects explicit corrections to an existing campaign. Only named fields
 * change, and the returned draft still requires creator confirmation.
 */
export function suggestCampaignContextUpdate(
  message: string,
  current: CampaignContextDraft,
): CampaignContextDraft | null {
  const text = clean(message.slice(0, 1_200).replace(/[\r\n]+/g, ";"), 1_200);
  if (!text || NEGATED_REQUEST.test(text)) return null;
  const next = { ...current };
  // Split only before another instruction so lists, names and month dates stay intact.
  const clauses = text.split(/[.!?;。！？；]|(?:[,，]\s*|\s+and\s+|並且?|然後)(?=(?:please\s+)?(?:change|update|set|focus|use|move|drop|remove|clear|delete|rename|only|deadline|due|audience|goal|objective|channels?|platforms?|deliverables?|outputs?|campaign)\b|(?:請|把|將|取消|移除|刪除|清除|去掉|活動|目標|受眾|對象|平台|渠道|交付|截止|期限|只用|只做|集中))/i);
  for (const raw of clauses) {
    const clause = raw.trim().replace(REQUEST_PREFIX, "");
    if (!clause) continue;
    const value = clause.replace(/^(?:change|update|set|move)\s+(?:the\s+)?/i, "");
    const title = /^(?:rename\s+(?:(?:the|this)\s+)?campaign\s+(?:to|as)\s+|campaign\s+(?:name|title)\s*(?:(?:is now|changed to|changes? to|to)\s+|[:：]\s*)|活動(?:名稱|名)?\s*(?:改名為|改名成|改成|改為|現在是|[:：]))(.+)$/i.exec(value);
    if (title) {
      next.title = firstClean(title[1], CAMPAIGN_CONTEXT_LIMITS.title) || next.title;
      continue;
    }
    const field = /^(goal|objective|(?:target )?audience|channels?|platforms?|deliverables?|outputs?|目標受眾|目標|受眾|對象|平台|渠道|交付內容|交付項目)\s*(?:(?:is now|are now|changed to|changes? to|to)\s+|改為|改成|現在是|[:：])\s*(.+)$/i.exec(value);
    if (field) {
      const [, key, detail] = field;
      if (/^(goal|objective|目標)$/i.test(key)) {
        next.objective = firstClean(detail, CAMPAIGN_CONTEXT_LIMITS.objective) || next.objective;
      } else if (/audience|受眾|對象/i.test(key)) {
        next.audience = firstClean(detail, CAMPAIGN_CONTEXT_LIMITS.audience) || next.audience;
      } else if (/deliverable|output|交付/i.test(key)) {
        const items = detail.split(/[,，、]|\band\b|和|及|與/i).map(deliverableLabel).filter(Boolean);
        if (items.length && items.length <= CAMPAIGN_CONTEXT_LIMITS.deliverables) next.deliverables = items;
      } else {
        next.channels = explicitChannels(detail) ?? next.channels;
      }
      continue;
    }
    if (/^(?:(?:remove|clear|delete|drop|no) (?:the )?(?:deadline|due date)|(?:取消|清除|移除|去掉|刪除|冇|沒有)(?:截止日期|期限))$/i.test(clause)) {
      next.deadline = null;
      continue;
    }
    const due = /^(?:(?:deadline|due(?: date)?)\b\s*(?:(?:is now|is|to|changed to)\s+|[:：])?|(?:截止日期|截止|期限)\s*(?:改成|改為|延至|提前至|現在是|[:：])?)\s*(.+)$/i.exec(value);
    if (due) {
      next.deadline = deadlineField(due[1], true) ?? next.deadline;
      continue;
    }
    const remove = /^(?:(?:remove|drop|delete|stop using)\s+|(?:移除|刪除|去掉|不要|唔要)\s*)(.+?)(?:\s+from (?:the )?(?:channels?|platforms?))?$/i.exec(clause);
    if (remove) {
      const excluded = explicitChannels(remove[1]);
      if (excluded) next.channels = next.channels.filter(item => !excluded.some(name => name.toLowerCase() === item.toLowerCase()));
      continue;
    }
    const focus = /^(?:focus (?:only )?on |(?:use|run|publish|post) only (?:on )?|(?:only|just) (?:use )?|(?:只做|只用|只?集中(?:在|於)?)\s*)(.+)$/i.exec(clause);
    if (focus) next.channels = explicitChannels(focus[1]) ?? next.channels;
  }
  return campaignSuggestionFingerprint(next) === campaignSuggestionFingerprint(current) ? null : next;
}

function explicitChannels(text: string): string[] | null {
  const names = new Set<string>();
  for (const part of text.split(/[,，、&/]|\band\b|和|及|與/i)) {
    const value = part.trim();
    if (!value) continue;
    const match = CHANNELS.find(([, pattern]) => pattern.exec(value)?.[0] === value);
    if (!match) return null;
    names.add(match[0]);
  }
  return names.size && names.size <= CAMPAIGN_CONTEXT_LIMITS.channels ? [...names] : null;
}

function deliverableLabel(item: string) {
  const text = firstClean(item, CAMPAIGN_CONTEXT_LIMITS.deliverable);
  // A qualified or custom item, e.g. “30-second reel script”, keeps its wording.
  return deliverableValues(text, true)[0] ?? text;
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

function deliverableValues(text: string, exact = false): string[] {
  return [
    { en: "Caption", zh: "文案", pattern: /captions?|post copy|文案|貼文/i },
    { en: "Reel script", zh: "短片腳本", pattern: /(?:short[- ]video|video|reel)\s+script|短片腳本/i },
    { en: "Shot list", zh: "拍攝清單", pattern: /shot list|filming checklist|拍攝清單/i },
    { en: "Carousel", zh: "輪播", pattern: /carousel|輪播/i },
    { en: "Invitation", zh: "邀請訊息", pattern: /invitations?\b|邀請(?:訊息|內容|文案)/i },
  ].flatMap(item => {
    const match = item.pattern.exec(text);
    if (!match || (exact && match[0] !== text)) return [];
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

function deadlineField(text: string, exact = false): string | null {
  const candidates: Array<{ index: number; value: string | null }> = [];
  for (const match of text.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) {
    if (exact && match[0] !== text) continue;
    candidates.push({ index: match.index ?? 0, value: validDate(Number(match[1]), Number(match[2]), Number(match[3])) });
  }
  for (const match of text.matchAll(/(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/g)) {
    if (exact && match[0] !== text) continue;
    candidates.push({ index: match.index ?? 0, value: validDate(Number(match[1]), Number(match[2]), Number(match[3])) });
  }
  for (const match of text.matchAll(/\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?),?\s+(20\d{2})\b/gi)) {
    if (exact && match[0] !== text) continue;
    candidates.push({ index: match.index ?? 0, value: validDate(Number(match[3]), MONTHS[match[2].toLowerCase()], Number(match[1])) });
  }
  for (const match of text.matchAll(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2}),?\s+(20\d{2})\b/gi)) {
    if (exact && match[0] !== text) continue;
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
