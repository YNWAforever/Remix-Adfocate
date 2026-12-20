import { ChevronRight, Handshake, MessageSquare, Radar, Sparkles, TrendingUp } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { growthCoachCopy, type CreatorGrowthOverview, type GrowthCoachTopic } from "@/lib/studio/growthCoach";
import { useStudioText } from "./StudioPrimitives";
import "./growth-coach.css";

const ICONS: Record<GrowthCoachTopic, typeof TrendingUp> = {
  performance: TrendingUp,
  feedback: MessageSquare,
  sponsor: Handshake,
  signals: Radar,
};
const BASE_TOPICS: readonly GrowthCoachTopic[] = ["performance", "feedback", "sponsor"];

export function GrowthCoachCard({ overview, onAsk }: {
  overview: CreatorGrowthOverview;
  onAsk: (prompt: string) => void;
}) {
  const tx = useStudioText();
  const { lang } = useI18n();
  const locale = lang === "en" ? "en" : "zh-HK";
  const copy = growthCoachCopy(overview, locale);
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
        return <button type="button" key={topic} onClick={() => onAsk(item.prompt)}>
          <span className="cs-coach-icon" aria-hidden="true"><Icon/></span>
          <span className="cs-coach-copy"><small>{item.label}</small><strong>{item.headline}</strong></span>
          <ChevronRight aria-hidden="true"/>
        </button>;
      })}
    </div>
  </section>;
}
