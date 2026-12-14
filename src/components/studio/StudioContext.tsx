import { Brain, Store } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { StudioBrand } from "@/lib/studio/brand";
import type { StudioThread } from "@/lib/studio/types";
import { useStudioText } from "./StudioPrimitives";
import "./studio-context.css";

/**
 * A one-line view of the context the next message will use. The brand name and
 * memory count are always visible so the creator can tell whether the
 * assistant already knows their preferences before typing.
 */
export function StudioContextStrip({ brand, onManage, onSetup }: {
  brand?: StudioBrand;
  onManage: () => void;
  onSetup: () => void;
}) {
  const tx = useStudioText();
  const named = Boolean(brand?.profile.name.trim());
  const memories = brand?.profile.memories.length ?? 0;
  const enabled = brand?.profile.memoryEnabled !== false;
  return <div className="cs-context" role="status" aria-label={tx("目前的對話背景", "Active context")}>
    <button type="button" className="cs-context-chip cs-context-brand"
      onClick={named ? onManage : onSetup}>
      <Store aria-hidden="true"/>
      <span>{named ? brand!.profile.name : tx("設定你的品牌", "Set up your brand")}</span>
    </button>
    {named && brand && <span className="cs-context-chip">
      <Brain aria-hidden="true"/>
      <span>{enabled
        ? tx(`${memories} 個記憶`, memories === 1 ? "1 memory" : `${memories} memories`)
        : tx("記憶已暫停", "Memory paused")}</span>
    </span>}
  </div>;
}

/**
 * The most recent thread is the one a creator is most likely to want to
 * continue. Renders nothing until the history resolves with at least one row.
 */
export function StudioContinueRecent({ threads }: { threads?: StudioThread[] }) {
  const tx = useStudioText();
  const latest = threads?.[0];
  if (!latest) return null;
  return <section className="cs-continue" aria-label={tx("接著上次繼續", "Continue the latest chat")}>
    <div className="cs-continue-copy">
      <small>{tx("接著上次的對話", "Continue the latest chat")}</small>
      <strong>{latest.title}</strong>
    </div>
    <Link className="cs-action" to="/creator" search={{ c: latest.id }}>
      {tx("繼續", "Continue")}
    </Link>
  </section>;
}
