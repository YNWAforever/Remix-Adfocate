import { useEffect, useState } from "react";
import { Brain, Store } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { ApiError } from "@/lib/api";
import { briefDraftKey, composerDraftKey, readCachedBriefDraft, readComposerDraft } from "@/lib/studio/draftCache";
import { forgetLastWork, readLastWork, recoverBriefDraft, type StudioDraftScope } from "@/lib/studio/lastWork";
import { useStudioThread } from "@/lib/studio/queries";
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

/**
 * Prefers the creator's last draft in this brand and tab. The server detail is
 * authoritative for access, brand and source permissions. Missing or invalid
 * pointers fall back to the ordinary latest-chat card.
 */
export function StudioResumeRecent({ scope, threads, onLoginRequired }: {
  scope: StudioDraftScope; threads?: StudioThread[]; onLoginRequired: () => void;
}) {
  const tx = useStudioText();
  const [pointer, setPointer] = useState(() => readLastWork(scope));
  const thread = useStudioThread(pointer?.threadId ?? "", pointer?.owner);
  useEffect(() => {
    if (!pointer) return;
    if (thread.error instanceof ApiError) {
      if (thread.error.status === 401) { onLoginRequired(); return; }
      if ([403, 404].includes(thread.error.status)) {
        forgetLastWork(scope);
        setPointer(null);
      }
    }
  }, [pointer, scope, thread.error, onLoginRequired]);

  const data = pointer && thread.data?.thread.id === pointer.threadId ? thread.data : undefined;
  const brandMatches = Boolean(pointer && data && (data.thread.brand_id ?? null) === scope.brandId);
  const draftKey = briefDraftKey(scope.workspace, pointer?.owner ?? scope.owner, pointer?.threadId ?? "");
  const noteKey = composerDraftKey(scope.workspace, pointer?.owner ?? scope.owner, pointer?.threadId ?? "");
  const cached = pointer?.pane === "brief" ? readCachedBriefDraft(draftKey) : undefined;
  const recovered = cached && data ? recoverBriefDraft(cached.sections, data.sources, data.thread.id) : null;
  const saved = data?.briefs.reduce<(typeof data.briefs)[number] | undefined>(
    (best, brief) => !best || brief.version > best.version ? brief : best, undefined,
  );
  const canRestore = Boolean(pointer && data && (pointer.pane === "chat"
    ? Boolean(readComposerDraft(noteKey))
    : Boolean(recovered?.sections.length && cached && (cached.revision === data.thread.revision
      || (saved && cached.revision < data.thread.revision)))));
  useEffect(() => {
    if (!pointer || !data || (brandMatches && canRestore)) return;
    forgetLastWork(scope);
    setPointer(null);
  }, [brandMatches, canRestore, data, pointer, scope]);
  if (!pointer) return <StudioContinueRecent threads={threads}/>;
  if (!data) return thread.error ? <StudioContinueRecent threads={threads}/> : null;
  if (!brandMatches || !canRestore) return <StudioContinueRecent threads={threads}/>;

  const brief = pointer.pane === "brief";
  return <section className="cs-continue" aria-label={tx("上次編輯的內容", "Last edited work")}>
    <div className="cs-continue-copy">
      <small>{brief ? tx("未完成的簡報", "Unfinished brief") : tx("未送出的訊息", "Unsent message")}</small>
      <strong>{data.thread.title}</strong>
    </div>
    <Link className="cs-action" to="/creator" search={{ c: pointer.threadId, resume: pointer.pane }}>
      {brief ? tx("繼續編輯簡報", "Resume brief") : tx("繼續對話", "Continue chat")}
    </Link>
  </section>;
}
