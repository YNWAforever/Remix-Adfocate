import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Megaphone, Save, Trash2, Undo2 } from "lucide-react";
import { ApiError } from "@/lib/api";
import {
  CAMPAIGN_CONTEXT_LIMITS,
  type CampaignContext,
  type CampaignContextDraft,
} from "@/lib/planning/campaignContext";
import type { CampaignContextClient } from "@/lib/studio/campaignContext";
import {
  campaignSuggestionDiffers,
  campaignSuggestionFingerprint,
} from "@/lib/studio/campaignContextSuggestion";
import { StudioDialog } from "./StudioBrandSettings";
import { useStudioText } from "./StudioPrimitives";
import "./campaign-capsule.css";

type CampaignForm = {
  title: string;
  objective: string;
  audience: string;
  channels: string;
  deliverables: string;
  keyFacts: string;
  deadline: string;
};

function splitList(value: string, pattern: RegExp) {
  return value.split(pattern).map(item => item.trim()).filter(Boolean);
}

function formFor(campaign: CampaignContext | CampaignContextDraft | null): CampaignForm {
  return campaign ? {
    title: campaign.title,
    objective: campaign.objective,
    audience: campaign.audience,
    channels: campaign.channels.join(", "),
    deliverables: campaign.deliverables.join(", "),
    keyFacts: campaign.keyFacts.join("\n"),
    deadline: campaign.deadline ?? "",
  } : {
    title: "",
    objective: "",
    audience: "",
    channels: "",
    deliverables: "",
    keyFacts: "",
    deadline: "",
  };
}

function draftFor(form: CampaignForm): CampaignContextDraft {
  return {
    title: form.title,
    objective: form.objective,
    audience: form.audience,
    channels: splitList(form.channels, /[,\n，、]+/),
    deliverables: splitList(form.deliverables, /[,\n，、]+/),
    keyFacts: splitList(form.keyFacts, /\n+/).map(item => item.replace(/^[-•*]\s*/, "")),
    deadline: form.deadline.trim() || null,
  };
}

function formWithSuggestion(
  current: CampaignForm,
  suggestion: CampaignContextDraft,
): CampaignForm {
  return {
    title: suggestion.title || current.title,
    objective: suggestion.objective || current.objective,
    audience: suggestion.audience || current.audience,
    channels: suggestion.channels.length ? suggestion.channels.join(", ") : current.channels,
    deliverables: suggestion.deliverables.length ? suggestion.deliverables.join(", ") : current.deliverables,
    keyFacts: suggestion.keyFacts.length ? suggestion.keyFacts.join("\n") : current.keyFacts,
    deadline: suggestion.deadline ?? current.deadline,
  };
}

function suggestionSummary(draft: CampaignContextDraft) {
  return [
    draft.title,
    draft.audience,
    draft.channels.join(" · "),
    draft.deliverables.join(" · "),
    draft.deadline,
  ].filter(Boolean).join(" · ");
}

function updateSummary(current: CampaignContext, next: CampaignContextDraft, tx: ReturnType<typeof useStudioText>) {
  return [
    current.title !== next.title && `${current.title} → ${next.title}`,
    current.objective !== next.objective && tx(`目標改為${next.objective}`, `Goal → ${next.objective}`),
    current.audience !== next.audience && tx(`受眾改為${next.audience}`, `Audience → ${next.audience}`),
    JSON.stringify(current.channels) !== JSON.stringify(next.channels) &&
      (next.channels.length ? [current.channels.join(", "), next.channels.join(", ")].filter(Boolean).join(" → ")
        : tx("移除所有平台", "Remove all channels")),
    JSON.stringify(current.deliverables) !== JSON.stringify(next.deliverables) && next.deliverables.join(" · "),
    current.deadline !== next.deadline && (next.deadline
      ? [current.deadline, next.deadline].filter(Boolean).join(" → ") : tx("移除截止日期", "Remove deadline")),
  ].filter(Boolean).join(" · ");
}

type CampaignProps = {
  client: CampaignContextClient;
  brandId: string | null;
  threadId?: string;
  suggestionMessageId?: string;
  suggestion?: CampaignContextDraft | null;
  suggestionKind?: "launch" | "update";
  onChange?: (campaign: CampaignContext | null) => void;
  onSuggestionVisibilityChange?: (visible: boolean) => void;
  chipHidden?: boolean;
  openSignal?: number;
  returnFocusRef?: RefObject<HTMLElement | null>;
  undoFocusRef?: RefObject<HTMLButtonElement | null>;
  hideUndo?: boolean;
  onUndoChange?: (undo: CampaignUndoAction | null) => void;
};

export type CampaignUndoAction = Readonly<{
  label: string;
  disabled: boolean;
  onRecover: () => void;
}>;

export function CampaignCapsule(props: CampaignProps) {
  return <CampaignEditor key={JSON.stringify([props.threadId, props.brandId])} {...props}/>;
}

function CampaignEditor({ client, brandId, suggestion, suggestionKind = "launch", suggestionMessageId, onChange, onSuggestionVisibilityChange, chipHidden = false, openSignal = 0, returnFocusRef, undoFocusRef, hideUndo = false, onUndoChange }: CampaignProps) {
  const tx = useStudioText();
  const trigger = useRef<HTMLButtonElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const openedFromUndo = useRef(false);
  const externalUndoFocus = useRef(undoFocusRef);
  const recoverUndo = useRef<() => void>(() => {});
  const slot = useRef<HTMLDivElement>(null);
  const chipHiddenRef = useRef(chipHidden);
  const returnFocus = useRef(returnFocusRef);
  const seenOpenSignal = useRef(0);
  const openEditorRef = useRef<(prefill?: CampaignContextDraft, recovery?: boolean) => void>(() => {});
  const nameField = useRef<HTMLInputElement>(null);
  const onChangeRef = useRef(onChange);
  const suggestionVisibilityRef = useRef(onSuggestionVisibilityChange);
  const request = useRef<{ fingerprint: string; id: string } | null>(null);
  const removeRequest = useRef<{ fingerprint: string; id: string } | null>(null);
  const [campaign, setCampaign] = useState<CampaignContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<CampaignForm>(() => formFor(null));
  const [initial, setInitial] = useState<CampaignForm>(() => formFor(null));
  const [undo, setUndo] = useState<{ previous: CampaignContext | null; requestId: string } | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [undoError, setUndoError] = useState("");
  const [reload, setReload] = useState(0);
  const keepButton = useRef<HTMLButtonElement>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState("");
  const [handledSuggestion, setHandledSuggestion] = useState<string | null>(null);
  const [suggestionUndo, setSuggestionUndo] = useState<string | null>(null);
  const reviewSuggestion = useRef<HTMLButtonElement>(null);
  const focusSuggestion = useRef(false);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const busy = saving || removing;
  const suggestionKey = suggestionMessageId ?? (suggestion ? campaignSuggestionFingerprint(suggestion) : null);
  const isUpdate = suggestionKind === "update";
  const summaryChange = isUpdate && campaign && suggestion ? updateSummary(campaign, suggestion, tx) : "";
  const visibleSuggestion = !loading && !loadError && suggestion && suggestionKey !== handledSuggestion &&
    (isUpdate ? summaryChange : !campaign || campaignSuggestionDiffers(draftFor(formFor(campaign)), suggestion))
    ? suggestion : null;
  const canRestoreSuggestion = Boolean(!loading && !loadError && suggestion && suggestionKey
    && suggestionUndo === suggestionKey && !visibleSuggestion);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    suggestionVisibilityRef.current = onSuggestionVisibilityChange;
  }, [onSuggestionVisibilityChange]);

  useEffect(() => {
    chipHiddenRef.current = chipHidden;
    returnFocus.current = returnFocusRef;
    externalUndoFocus.current = undoFocusRef;
  }, [chipHidden, returnFocusRef, undoFocusRef]);

  const suggestionVisible = !loading && Boolean(visibleSuggestion || canRestoreSuggestion);
  useEffect(() => {
    if (loading) return;
    suggestionVisibilityRef.current?.(suggestionVisible);
  }, [loading, suggestionVisible]);

  useEffect(() => {
    if (suggestionUndo && suggestionUndo !== suggestionKey) setSuggestionUndo(null);
  }, [suggestionUndo, suggestionKey]);

  useEffect(() => {
    if (!focusSuggestion.current || !visibleSuggestion) return;
    focusSuggestion.current = false;
    reviewSuggestion.current?.focus();
  }, [visibleSuggestion]);

  function dismissSuggestion() {
    if (!suggestionKey) return;
    setHandledSuggestion(suggestionKey);
    setSuggestionUndo(suggestionKey);
  }

  function restoreSuggestion() {
    if (!suggestionKey || suggestionUndo !== suggestionKey) {
      setSuggestionUndo(null);
      return;
    }
    setHandledSuggestion(null);
    setSuggestionUndo(null);
    focusSuggestion.current = true;
  }

  useEffect(() => {
    let live = true;
    setLoading(true);
    setLoadError(false);
    setUndo(null);
    setCampaign(null);
    setOpen(false);
    onChangeRef.current?.(null);
    client.read(brandId).then(result => {
      if (!live) return;
      setCampaign(result.campaign);
      onChangeRef.current?.(result.campaign);
    }).catch(() => {
      if (live) setLoadError(true);
    }).finally(() => {
      if (live) setLoading(false);
    });
    return () => { live = false; };
  }, [client, brandId, reload]);

  useEffect(() => {
    if (open) (confirmRemove ? keepButton : nameField).current?.focus();
  }, [open, confirmRemove]);

  function focusTrigger() {
    requestAnimationFrame(() => {
      const target = chipHiddenRef.current
        ? openedFromUndo.current
          ? undoButton.current ?? externalUndoFocus.current?.current ?? returnFocus.current?.current
          : returnFocus.current?.current
        : trigger.current;
      target?.focus({ preventScroll: true });
    });
  }

  function openEditor(prefill?: CampaignContextDraft, recovery = false) {
    if (busy || loading) return;
    openedFromUndo.current = recovery;
    const current = formFor(campaign);
    let next = current;
    if (recovery && undo?.previous) next = formFor(undo.previous);
    else if (prefill) next = isUpdate ? formFor(prefill) : formWithSuggestion(current, prefill);
    setForm(next);
    setInitial(next);
    setRecovering(recovery);
    setConfirmRemove(recovery && !undo?.previous);
    setUndoError("");
    setError("");
    request.current = null;
    removeRequest.current = null;
    setOpen(true);
  }

  function canRecover() {
    if (undo && client.isLatestChange(brandId, undo.requestId)) return true;
    setUndo(null);
    openedFromUndo.current = false;
    setOpen(false);
    setUndoError(tx("活動背景已變更，無法復原。", "This campaign changed. Undo is no longer available."));
    setReload(value => value + 1);
    return false;
  }

  function closeEditor() {
    if (busy) return;
    if (dirty && !window.confirm(tx("放棄活動背景的未儲存修改？", "Discard your unsaved campaign context changes?"))) return;
    setOpen(false);
    setConfirmRemove(false);
    setError("");
    focusTrigger();
  }

  useEffect(() => {
    if (!openSignal || openSignal === seenOpenSignal.current || loading || busy) return;
    seenOpenSignal.current = openSignal;
    openEditorRef.current();
  }, [openSignal, loading, busy]);
  openEditorRef.current = openEditor;

  function change(patch: Partial<CampaignForm>) {
    setError("");
    setForm(current => ({ ...current, ...patch }));
  }

  function errorMessage(value: unknown) {
    if (value instanceof ApiError) {
      if (value.code === "STALE_CAMPAIGN_CONTEXT") {
        return tx("活動背景已在別處更新。關閉後重新開啟，核對最新內容再修改。",
          "This campaign context changed elsewhere. Close and reopen it to review the latest version.");
      }
      if (value.code === "INVALID_CAMPAIGN_CONTEXT") {
        return tx("請檢查必填欄位與長度，然後再試一次。", "Check the required fields and limits, then try again.");
      }
      if (value.code === "CAMPAIGN_CONTEXT_REQUEST_MISMATCH") {
        return tx("儲存內容在重試前已改變。請再按一次儲存。", "The saved content changed before retrying. Save again.");
      }
    }
    return tx("未能儲存活動背景，請再試一次。", "Could not save the campaign context. Please try again.");
  }

  async function save() {
    if (busy || confirmRemove || (recovering && !canRecover())) return;
    const draft = draftFor(form);
    if (!draft.title.trim() || !draft.objective.trim() || !draft.audience.trim()) {
      setError(tx("請填寫活動名稱、目標和受眾。", "Add a campaign name, goal, and audience."));
      const firstMissing = !draft.title.trim()
        ? document.getElementById("campaign-title")
        : !draft.objective.trim()
          ? document.getElementById("campaign-objective")
          : document.getElementById("campaign-audience");
      firstMissing?.focus();
      return;
    }
    const fingerprint = JSON.stringify({ brandId, version: campaign?.contextVersion, draft });
    if (request.current?.fingerprint !== fingerprint) {
      request.current = { fingerprint, id: crypto.randomUUID() };
    }
    const handled = suggestionKey;
    setSaving(true);
    setError("");
    try {
      const saved = await client.save({
        requestId: request.current.id,
        brandId,
        expectedId: campaign?.id ?? null,
        expectedRevision: campaign?.revision ?? 0,
        draft,
      });
      setUndo(recovering ? null : { previous: campaign, requestId: request.current.id });
      setCampaign(saved);
      onChangeRef.current?.(saved);
      if (handled) setHandledSuggestion(handled);
      setSuggestionUndo(null);
      request.current = null;
      setOpen(false);
      setConfirmRemove(false);
      if (recovering) openedFromUndo.current = false;
      focusTrigger();
    } catch (value) {
      setError(errorMessage(value));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!campaign || busy || (recovering && !canRecover())) return;
    const fingerprint = JSON.stringify({ brandId, version: campaign.contextVersion });
    if (removeRequest.current?.fingerprint !== fingerprint) {
      removeRequest.current = { fingerprint, id: crypto.randomUUID() };
    }
    setRemoving(true);
    setError("");
    const handled = suggestionKey;
    try {
      await client.remove({
        requestId: removeRequest.current.id,
        brandId,
        expectedId: campaign.id,
        expectedRevision: campaign.revision,
      });
      setUndo(recovering ? null : { previous: campaign, requestId: removeRequest.current.id });
      setCampaign(null);
      onChangeRef.current?.(null);
      if (handled) setHandledSuggestion(handled);
      setSuggestionUndo(null);
      removeRequest.current = null;
      setOpen(false);
      setConfirmRemove(false);
      if (recovering) openedFromUndo.current = false;
      focusTrigger();
    } catch (value) {
      setError(errorMessage(value));
    } finally {
      setRemoving(false);
    }
  }

  const activeLabel = campaign
    ? tx(`活動背景：${campaign.title}`, `Campaign context: ${campaign.title}`)
    : tx("設定活動背景", "Set campaign context");
  const summary = campaign
    ? campaign.channels.slice(0, 2).join(" · ") || campaign.deadline || tx("使用中", "Active")
    : "";
  const portalTarget = open ? slot.current?.closest<HTMLElement>(".studio") ?? document.body : document.body;
  const undoLabel = campaign ? tx("復原上次儲存", "Undo last save") : tx("復原移除", "Undo removal");
  recoverUndo.current = () => { if (canRecover()) openEditor(undefined, true); };
  useEffect(() => {
    if (!onUndoChange) return;
    onUndoChange(undo ? { label: undoLabel, disabled: busy, onRecover: () => recoverUndo.current() } : null);
    return () => onUndoChange(null);
  }, [undo, busy, undoLabel, onUndoChange]);
  const undoControl = undo ? <button ref={undoButton} type="button" className="cs-campaign-undo" disabled={busy}
    aria-label={undoLabel} title={undoLabel} aria-haspopup="dialog"
    onClick={() => recoverUndo.current()}>
    <Undo2 size={14} aria-hidden="true"/>
    <span>{undoLabel}</span>
  </button> : null;
  const undoInPlan = Boolean(undoControl && hideUndo);

  return <>
    <div ref={slot} className="cs-campaign-slot">
      <div className="cs-campaign-slot-row" aria-live="polite">
        {!chipHidden && <button ref={trigger} type="button" className={`cs-campaign-chip${campaign ? " is-active" : ""}`}
          aria-label={activeLabel} aria-haspopup="dialog" disabled={loading || loadError}
          onClick={() => openEditor()}>
          <Megaphone size={15} aria-hidden="true"/>
          <span className="cs-campaign-chip-title">{campaign?.title ?? tx("活動背景", "Campaign")}</span>
          {summary && <small>{summary}</small>}
          <ChevronRight size={14} aria-hidden="true"/>
        </button>}
        {undoControl && !undoInPlan && undoControl}
        {loadError && <span className="cs-campaign-load-error" role="status">
          {tx("活動背景暫時不可用。", "Campaign context is unavailable.")}
        </span>}
      </div>
      {visibleSuggestion && <section className="cs-campaign-suggestion"
        aria-label={tx("活動背景建議", "Campaign context suggestion")}>
        <div className="cs-campaign-suggestion-copy">
          <Megaphone size={15} aria-hidden="true"/>
          <div>
            <strong>{isUpdate ? tx("更新活動背景？", "Update campaign context?")
              : tx("用這段資料設定活動背景？", "Use these details for campaign context?")}</strong>
            <small>{isUpdate ? summaryChange : suggestionSummary(visibleSuggestion)}</small>
          </div>
        </div>
        <div className="cs-campaign-suggestion-actions">
          <button type="button" className="cs-quiet" onClick={dismissSuggestion}>
            {tx("先不用", "Not now")}
          </button>
          <button ref={reviewSuggestion} type="button" className="cs-campaign-suggestion-review" onClick={() => openEditor(visibleSuggestion)}>
            {tx("檢視及編輯", "Review & edit")}
          </button>
        </div>
      </section>}
      {canRestoreSuggestion && <section className="cs-campaign-suggestion"
        aria-label={tx("活動背景建議", "Campaign context suggestion")}>
        <div className="cs-campaign-suggestion-copy">
          <Megaphone size={15} aria-hidden="true"/>
          <strong>{tx("建議已隱藏", "Suggestion hidden")}</strong>
        </div>
        <div className="cs-campaign-suggestion-actions">
          <button type="button" className="cs-quiet" onClick={restoreSuggestion}>
            <Undo2 size={14} aria-hidden="true"/>{tx("復原建議", "Restore suggestion")}
          </button>
        </div>
      </section>}
      {undoError && <span className="cs-campaign-load-error" role="alert">{undoError}</span>}
    </div>
    {open && createPortal(<StudioDialog title={tx("活動背景", "Campaign context")} onClose={closeEditor}
      closeDisabled={busy} className="cs-campaign-dialog">
      <form className="cs-campaign-form" noValidate onSubmit={event => {
        event.preventDefault();
        event.stopPropagation();
        void save();
      }}>
        <div className="cs-campaign-fields" inert={confirmRemove || undefined}>
          <label>{tx("活動名稱", "Campaign name")}
            <input ref={nameField} id="campaign-title" value={form.title} required
              maxLength={CAMPAIGN_CONTEXT_LIMITS.title} disabled={busy}
              placeholder={tx("例如：週末早午餐推廣", "e.g. Weekend brunch launch")}
              onChange={event => change({ title: event.target.value })}/>
          </label>
          <label>{tx("目標", "Goal")}
            <textarea id="campaign-objective" rows={2} value={form.objective} required
              maxLength={CAMPAIGN_CONTEXT_LIMITS.objective} disabled={busy}
              placeholder={tx("例如：吸引附近上班族週末到店", "e.g. Bring nearby office workers in this weekend")}
              onChange={event => change({ objective: event.target.value })}/>
          </label>
          <label>{tx("受眾", "Audience")}
            <input id="campaign-audience" value={form.audience} required
              maxLength={CAMPAIGN_CONTEXT_LIMITS.audience} disabled={busy}
              placeholder={tx("例如：喜歡手沖的香港上班族", "e.g. Hong Kong office workers who enjoy pour-over")}
              onChange={event => change({ audience: event.target.value })}/>
          </label>
          <div className="cs-campaign-pair">
            <label>{tx("平台", "Channels")}
              <input value={form.channels} disabled={busy}
                placeholder={tx("Instagram, Reels", "Instagram, Reels")}
                onChange={event => change({ channels: event.target.value })}/>
            </label>
            <label>{tx("截止日期", "Deadline")}
              <input type="date" value={form.deadline} disabled={busy}
                onChange={event => change({ deadline: event.target.value })}/>
            </label>
          </div>
          <label>{tx("交付內容", "Deliverables")}
            <input value={form.deliverables} disabled={busy}
              placeholder={tx("文案, 30 秒短片, 拍攝清單", "Caption, 30-second reel, shot list")}
              onChange={event => change({ deliverables: event.target.value })}/>
          </label>
          <label>{tx("重要資料（每行一項）", "Key facts (one per line)")}
            <textarea rows={3} value={form.keyFacts} disabled={busy}
              placeholder={tx("營業時間、優惠內容、必須披露的合作關係", "Opening hours, offer details, required disclosures")}
              onChange={event => change({ keyFacts: event.target.value })}/>
          </label>
        </div>
        {error && <p className="cs-campaign-error" role="alert">{error}</p>}
        <footer className="cs-campaign-footer">
          {confirmRemove && campaign
            ? <>
                <p role="alert">{tx("移除這個活動背景？將來的回覆不再使用它，既有對話不受影響。",
                  "Remove this campaign context? Future replies will stop using it. Earlier chats stay unchanged.")}</p>
                <div className="cs-campaign-submit">
                  <button ref={keepButton} type="button" className="s-btn" disabled={busy}
                    onClick={() => recovering ? closeEditor() : setConfirmRemove(false)}>
                    {tx("保留", "Keep")}
                  </button>
                  <button type="button" className="s-btn cs-campaign-remove" disabled={busy} onClick={() => void remove()}>
                    <Trash2 size={15} aria-hidden="true"/>{removing ? tx("移除中…", "Removing…") : tx("移除活動背景", "Remove campaign")}
                  </button>
                </div>
              </>
            : <>
                {campaign && !recovering && <button type="button" className="s-btn cs-campaign-remove" disabled={busy}
                  onClick={() => { setError(""); setConfirmRemove(true); }}>
                  <Trash2 size={15} aria-hidden="true"/>{tx("移除", "Remove")}
                </button>}
                <div className="cs-campaign-submit">
                  <button type="button" className="s-btn" disabled={busy} onClick={closeEditor}>{tx("取消", "Cancel")}</button>
                  <button type="submit" className="s-btn s-primary" disabled={busy}>
                    <Save size={15} aria-hidden="true"/>{saving ? tx("儲存中…", "Saving…") : tx("儲存活動背景", "Save campaign")}
                  </button>
                </div>
              </>}
        </footer>
      </form>
    </StudioDialog>, portalTarget)}
  </>;
}
