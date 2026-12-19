import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Pencil, Sparkles } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { CampaignContext } from "@/lib/planning/campaignContext";
import {
  CAMPAIGN_HOOK_LIMITS,
  campaignHookIssue,
  normalizeCampaignHook,
  proposeCampaignHooks,
  type CampaignHookIssue,
} from "@/lib/studio/campaignHooks";
import { StudioDialog } from "./StudioBrandSettings";
import { useStudioText } from "./StudioPrimitives";

type CampaignHookCardProps = {
  campaign: CampaignContext;
  angle: string;
  hook: string | null;
  onChange: (hook: string | null) => void;
};

export function CampaignHookCard({ campaign, angle, hook, onChange }: CampaignHookCardProps) {
  const tx = useStudioText();
  const { lang } = useI18n();
  const [draftText, setDraftText] = useState<string | null>(null);
  const [error, setError] = useState<CampaignHookIssue | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const open = draftText !== null;
  const label = tx("開場句", "Opening hook");
  const choose = tx("選擇開場句", "Choose an opening hook");

  useEffect(() => {
    if (!open) return;
    const target = hook ? field.current : firstChoice.current;
    target?.focus({ preventScroll: true });
    if (hook && field.current) field.current.setSelectionRange(field.current.value.length, field.current.value.length);
  }, [open, hook]);

  function close() {
    setDraftText(null);
    setError(null);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  function confirm() {
    if (draftText === null) return;
    const issue = campaignHookIssue(draftText);
    if (issue) {
      setError(issue);
      field.current?.focus({ preventScroll: true });
      return;
    }
    onChange(normalizeCampaignHook(draftText));
    close();
  }

  return <>
    <button type="button" ref={trigger} className="cs-campaign-direction-trigger cs-campaign-hook-trigger"
      aria-haspopup="dialog" aria-label={hook ? tx("修改開場句", "Edit opening hook") : choose}
      title={hook ?? undefined} onClick={() => setDraftText(hook ?? "")}>
      <Sparkles aria-hidden="true"/><span>{hook ?? tx("試寫開場句", "Try an opening hook")}</span>{hook && <Pencil aria-hidden="true"/>}
    </button>
    {open && createPortal(<StudioDialog title={label} onClose={close} className="cs-campaign-choice-dialog">
      <div className="cs-form-scroll cs-campaign-choice-options">
        {proposeCampaignHooks(campaign, lang === "en" ? "en" : "zh", angle).map((option, index) =>
          <button key={option.id} type="button" ref={index === 0 ? firstChoice : undefined}
            aria-pressed={draftText === option.text} onClick={() => {
              setDraftText(option.text);
              setError(null);
              field.current?.focus({ preventScroll: true });
            }}>{option.text}</button>)}
        <textarea ref={field} rows={3} value={draftText} aria-label={label} aria-invalid={Boolean(error)}
          placeholder={tx("選一句再修改，或寫下自己的開場。", "Edit a line or write your own opening.")}
          onChange={event => { setDraftText(event.target.value); setError(null); }}/>
        {error && <p role="alert" className="cs-campaign-plan-error">{error === "empty"
          ? tx("請先填寫開場句。", "Write an opening hook first.")
          : tx(`開場句最多 ${CAMPAIGN_HOOK_LIMITS.text} 個字元。`, `An opening hook can be up to ${CAMPAIGN_HOOK_LIMITS.text} characters.`)}</p>}
      </div>
      <footer>
        {hook && <button type="button" className="cs-quiet" onClick={() => { onChange(null); close(); }}>{tx("清除開場句", "Clear hook")}</button>}
        <button type="button" className="s-btn" onClick={close}>{tx("取消", "Cancel")}</button>
        <button type="button" className="s-btn s-primary" onClick={confirm}>{tx("使用這句開場", "Use this hook")}</button>
      </footer>
    </StudioDialog>, trigger.current?.closest<HTMLElement>(".studio") ?? document.body)}
  </>;
}
