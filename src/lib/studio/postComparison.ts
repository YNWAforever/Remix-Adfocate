import type { GrowthCoachLocale, GrowthPostComparison } from "./growthCoach.js";

export const comparisonMetrics = ["interactions", "likes", "comments"] as const;
export type ComparisonMetric = typeof comparisonMetrics[number];

export function comparisonPrompt(metric: ComparisonMetric, locale: GrowthCoachLocale): string {
  if (locale === "en") {
    const label = metric === "interactions" ? "likes and comments combined" : metric;
    return `Compare ${label} on my latest 3 posts with the previous 3. Use the median per post and suggest one thing to try next.`;
  }
  const label = { interactions: "公開互動（讚好加留言）", likes: "讚好", comments: "留言" }[metric];
  return `比較我最近 3 篇貼文同之前 3 篇嘅${label}中位數，建議下一篇可以試嘅一個改動。`;
}

export function comparisonSummary(data: GrowthPostComparison, metric: ComparisonMetric, locale: GrowthCoachLocale) {
  const difference = data.latest[metric] - data.previous[metric];
  const count = Math.abs(difference).toLocaleString(locale === "en" ? "en-HK" : "zh-HK");
  if (locale === "en") {
    if (!difference) return `Same number of ${metric} per post`;
    const unit = Math.abs(difference) === 1 ? metric.slice(0, -1) : metric;
    return `${count} ${difference > 0 ? "more" : "fewer"} ${unit} per post`;
  }
  const label = { interactions: "互動", likes: "讚好", comments: "留言" }[metric];
  if (!difference) return `每篇${label}數量一樣`;
  return `每篇${difference > 0 ? "多" : "少"} ${count} ${metric === "interactions" ? "次" : "個"}${label}`;
}
