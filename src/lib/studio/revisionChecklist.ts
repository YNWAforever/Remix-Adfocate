import {
  growthRevisionChangeText,
  growthRevisionDeadlineState,
  type CreatorGrowthOverview,
  type GrowthCoachLocale,
  type GrowthCoachRevisionCategory,
} from "./growthCoach.js";

export type RevisionChecklistItem = Readonly<{
  id: string;
  workItemTitle: string;
  roundNumber: number;
  text: string;
  required: boolean;
  category: GrowthCoachRevisionCategory;
  position: number;
}>;

export type RevisionChecklistGroup = Readonly<{
  key: string;
  workItemTitle: string;
  roundNumber: number;
  responseDeadline: string | null;
  items: readonly RevisionChecklistItem[];
}>;

export type RevisionChecklistClient = Readonly<{
  read(brandId: string | null, itemIds: readonly string[]): Promise<readonly string[]>;
  setChecked(input: Readonly<{ brandId: string | null; itemId: string; checked: boolean }>): Promise<readonly string[]>;
}>;

function stableKey(parts: readonly (string | number | boolean | null)[]): string {
  const value = parts.map(part => part === null ? "" : String(part)).join("\u001f");
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function hongKongDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  return `${parts.find(part => part.type === "year")?.value ?? ""}-${parts.find(part => part.type === "month")?.value ?? ""}-${parts.find(part => part.type === "day")?.value ?? ""}`;
}

/** Projects the current reviewer-requested changes into stable, localized checklist rows. */
export function revisionChecklistGroups(
  overview: Pick<CreatorGrowthOverview, "sample" | "feedback">,
  locale: GrowthCoachLocale,
): readonly RevisionChecklistGroup[] {
  return overview.feedback.revisions.flatMap((request, groupIndex) => {
    const ordered = request.changes
      .map((change, index) => ({ change, index }))
      .sort((left, right) => left.change.position - right.change.position || left.index - right.index)
      .map(entry => entry.change);
    const items = ordered.flatMap((change, itemIndex): RevisionChecklistItem[] => {
      const text = growthRevisionChangeText(change.text, overview.sample, locale).trim();
      if (!text) return [];
      return [{
        id: `check-${stableKey([
          groupIndex, request.workItemTitle, request.roundNumber, request.decisionAt,
          itemIndex, change.position, change.category, change.required, change.text,
        ])}`,
        workItemTitle: request.workItemTitle,
        roundNumber: request.roundNumber,
        text,
        required: change.required,
        category: change.category,
        position: change.position,
      }];
    });
    if (!items.length) return [];
    return [{
      key: `check-group-${stableKey([groupIndex, request.workItemTitle, request.roundNumber, request.decisionAt])}`,
      workItemTitle: request.workItemTitle,
      roundNumber: request.roundNumber,
      responseDeadline: request.responseDeadline,
      items,
    }];
  });
}

export function revisionChecklistDeadlineLabel(generatedAt: string, responseDeadline: string | null, locale: GrowthCoachLocale): string {
  if (!responseDeadline) return "";
  const date = hongKongDate(responseDeadline);
  if (!date) return "";
  const state = growthRevisionDeadlineState(generatedAt, responseDeadline);
  const en = locale === "en";
  if (state === "overdue") return en ? `response was due ${date} · overdue` : `回覆期限 ${date} · 已逾期`;
  if (state === "due_today") return en ? `due today · ${date}` : `今日截止 · ${date}`;
  if (state === "due_tomorrow") return en ? `due tomorrow · ${date}` : `明日截止 · ${date}`;
  return en ? `reply by ${date}` : `回覆期限 ${date}`;
}

/** Builds an editable request for one reviewer-requested change. It never sends or resubmits. */
export function revisionChecklistPrompt(
  item: Pick<RevisionChecklistItem, "workItemTitle" | "roundNumber" | "required" | "text">,
  locale: GrowthCoachLocale,
): string {
  const en = locale === "en";
  const requirement = en ? (item.required ? "required" : "optional") : (item.required ? "必須" : "可選");
  return en
    ? `Help me address one reviewer-requested change in Creator Studio. Ask for any missing details before drafting. Keep to this change, use only confirmed facts, and do not invent promotions, prices, qualifications or results. I will review the change and resubmit myself.\n\nWork item: ${item.workItemTitle}\nReview round: ${item.roundNumber}\nRequested change (${requirement}): ${item.text}`
    : `請幫我處理一項品牌審核指出嘅修改，話我知可以點樣改。需要創作成果嘅話，先問我缺少嘅資料。只處理呢項修改，只使用已確認資料，唔好自行加入優惠、價格、資歷或效果承諾。我會自己核對同重新提交。\n\n工作項目：${item.workItemTitle}\n審核輪次：第 ${item.roundNumber} 輪\n修改項目（${requirement}）：${item.text}`;
}