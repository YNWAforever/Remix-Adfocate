import type { ReactNode } from "react";
import { ChevronRight, Handshake, LoaderCircle, MessageSquare, Radar, RefreshCw, Sparkles, TrendingUp } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { growthCoachCopy, growthPerformanceFreshness, type CreatorGrowthOverview, type GrowthCoachTopic } from "@/lib/studio/growthCoach";
import { PostComparison } from "./PostComparison";
import { useStudioText } from "./StudioPrimitives";
import "./growth-coach.css";

const ICONS: Record<GrowthCoachTopic, typeof TrendingUp> = {
  performance: TrendingUp,
  feedback: MessageSquare,
  sponsor: Handshake,
  signals: Radar,
};
const BASE_TOPICS: readonly GrowthCoachTopic[] = ["performance", "feedback", "sponsor"];

export function GrowthCoachCard({ overview, onAsk, footer }: {
  overview: CreatorGrowthOverview;
  onAsk: (prompt: string) => boolean | void;
  footer?: ReactNode;
}) {
  const tx = useStudioText();
  const { lang } = useI18n();
  const locale = lang === "en" ? "en" : "zh-HK";
  const copy = growthCoachCopy(overview, locale);
  const featured = overview.performance.featured;
  const comparison = growthPerformanceFreshness(overview).state === "fresh" ? featured?.comparison : undefined;
  const signalLocale = locale === "en" ? "en-HK" : "zh-HK";
  const topics = overview.signals.state === "available" && overview.signals.items.some(item => item.locale === signalLocale && !item.stale)
    ? [...BASE_TOPICS, "signals" as const] : BASE_TOPICS;
  return <section className="cs-coach" aria-label={tx("你的成長快照", "Your growth snapshot")}>
    <header>
      <span><Sparkles aria-hidden="true"/>{tx("你的成長快照", "Your growth snapshot")}</span>
      {overview.sample && <small>{tx("示例資料", "Sample data")}</small>}
    </header>
    <div className="cs-coach-rows">
      {topics.map(topic => {
        const Icon = ICONS[topic];
        const item = copy[topic];
        const row = <button type="button" key={topic} className="cs-coach-topic" onClick={() => onAsk(item.prompt)}>
          <span className="cs-coach-icon" aria-hidden="true"><Icon/></span>
          <span className="cs-coach-copy"><small>{item.label}</small><strong>{item.headline}</strong></span>
          <ChevronRight aria-hidden="true"/>
        </button>;
        if (topic !== "performance" || !featured || !comparison) return row;
        return <PostComparison key={`${featured.platform}/${featured.handle}/${featured.syncedAt}`}
          data={comparison} account={featured} locale={locale} onAsk={onAsk}>{row}</PostComparison>;
      })}
    </div>
    {footer}
  </section>;
}
export type GrowthCoachCardState = "loading" | "unavailable";

/** Keeps the rest of Studio usable while the owner-scoped snapshot loads or needs a retry. */
export function GrowthCoachStateCard({ state, onRetry, retrying = false }: {
  state: GrowthCoachCardState;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  const tx = useStudioText();
  const loading = state === "loading";
  return <section className="cs-coach" aria-label={tx("你的成長快照", "Your growth snapshot")} aria-busy={loading || retrying}>
    <header>
      <span><Sparkles aria-hidden="true"/>{tx("你的成長快照", "Your growth snapshot")}</span>
    </header>
    {loading
      ? <div className="cs-coach-state" data-state="loading" role="status" aria-live="polite">
          <LoaderCircle aria-hidden="true"/>
          <p>{tx("正在整理你最新的表現與回饋…", "Checking your latest performance and feedback…")}</p>
        </div>
      : <div className="cs-coach-state" data-state="unavailable" role="alert">
          <p>{tx("暫時未能載入成長快照。其他工作室功能仍可正常使用。", "Growth snapshot is unavailable right now. Other Studio tools still work.")}</p>
          {onRetry && <button type="button" className="cs-coach-retry" onClick={onRetry} disabled={retrying}>
            <RefreshCw aria-hidden="true"/>{retrying ? tx("重試中…", "Trying again…") : tx("重試", "Try again")}
          </button>}
        </div>}
  </section>;
}
