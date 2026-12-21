import { useId, useState, type ReactNode } from "react";
import { ChevronDown, MessageCircle } from "lucide-react";
import type { GrowthCoachLocale, GrowthPerformanceEvidence, GrowthPostComparison, GrowthPostGroup } from "@/lib/studio/growthCoach";
import { comparisonMetrics, comparisonPrompt, comparisonSummary, type ComparisonMetric } from "@/lib/studio/postComparison";

function dateRange(group: GrowthPostGroup, locale: GrowthCoachLocale) {
  const format = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, {
    month: "short", day: "numeric", timeZone: "UTC",
  });
  // The overview already supplies Hong Kong calendar dates.
  const start = format.format(new Date(group.start));
  return group.start === group.end ? start : `${start} – ${format.format(new Date(group.end))}`;
}

export function PostComparison({ data, account, locale, children, onAsk }: {
  data: GrowthPostComparison;
  account: Pick<GrowthPerformanceEvidence, "platform" | "handle">;
  locale: GrowthCoachLocale;
  children: ReactNode;
  onAsk: (prompt: string) => boolean | void;
}) {
  const [open, setOpen] = useState(false);
  const [metric, setMetric] = useState<ComparisonMetric>("interactions");
  const panelId = useId();
  const en = locale === "en";
  const title = en ? "Compare posts" : "比較貼文";
  const labels = en ? { interactions: "Likes + comments", likes: "Likes", comments: "Comments" }
    : { interactions: "讚好＋留言", likes: "讚好", comments: "留言" };
  const groups = en ? { latest: "Latest 3", previous: "Previous 3" } : { latest: "最近 3 篇", previous: "之前 3 篇" };
  const scale = Math.max(1, data.latest[metric], data.previous[metric]);

  return <div className="cs-compare">
    <div className="cs-compare-row">
      {children}
      <button type="button" className="cs-compare-toggle" aria-label={title} aria-expanded={open}
        aria-controls={panelId} onClick={() => setOpen(value => !value)}>
        {en ? "Compare" : "比較"}<ChevronDown size={14} aria-hidden="true"/>
      </button>
    </div>
    <section id={panelId} aria-label={title} className="cs-compare-panel" hidden={!open}>
      <div className="cs-compare-source">
        {account.platform === "instagram" ? "Instagram" : "Threads"} · @{account.handle}
      </div>
      <div className="cs-compare-metrics" role="group" aria-label={en ? "Metric" : "互動指標"}>
        {comparisonMetrics.map(key => <button type="button" key={key} aria-pressed={metric === key}
          onClick={() => setMetric(key)}>{labels[key]}</button>)}
      </div>
      <div className="cs-compare-results" aria-live="polite" aria-atomic="true">
        <strong>{comparisonSummary(data, metric, locale)}</strong>
        {(["latest", "previous"] as const).map(key => {
          const value = data[key][metric];
          return <div key={key} className="cs-compare-bar">
            <span>{groups[key]} <small>{dateRange(data[key], locale)}</small></span>
            <b>{value.toLocaleString(en ? "en-HK" : "zh-HK")}</b>
            <div aria-hidden="true"><span style={{ width: `${100 * value / scale}%` }}/></div>
          </div>;
        })}
      </div>
      <p>{en ? "Median per post. Newer posts have had less time to collect reactions." : "以每組 3 篇貼文嘅中位數比較。新貼文累積互動嘅時間較短。"}</p>
      <button type="button" className="cs-compare-ask" onClick={() => {
        if (onAsk(comparisonPrompt(metric, locale)) !== false) setOpen(false);
      }}><MessageCircle size={15} aria-hidden="true"/>{en ? "Ask what to try next" : "請 Studio 建議下一步"}</button>
    </section>
  </div>;
}
