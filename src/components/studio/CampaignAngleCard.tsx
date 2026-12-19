import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Lightbulb, Pencil } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { CampaignContext } from "@/lib/planning/campaignContext";
import {
  CAMPAIGN_ANGLE_LIMITS, campaignAngleIssue, normalizeCampaignAngle, proposeCampaignAngles,
  type CampaignAngleIssue,
} from "@/lib/studio/campaignAngle";
import { StudioDialog } from "./StudioBrandSettings";
import { useStudioText } from "./StudioPrimitives";
import "./campaign-angle.css";

type CampaignAngleCardProps = {
  campaign: CampaignContext;
  angle: string | null;
  onChange: (angle: string | null) => void;
};

export function CampaignAngleCard({ campaign, angle, onChange }: CampaignAngleCardProps) {
  const tx = useStudioText();
  const { lang } = useI18n();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<CampaignAngleIssue | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const open = draft !== null;
  const label = tx("活動角度", "Campaign angle");
  const choose = tx("選擇活動角度", "Choose a campaign angle");

  useEffect(() => {
    if (open) (angle ? field : firstChoice).current?.focus();
  }, [open, angle]);

  function close() {
    setDraft(null);
    setError(null);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  function confirm() {
    if (draft === null) return;
    const issue = campaignAngleIssue(draft);
    if (issue) {
      setError(issue);
      field.current?.focus();
      return;
    }
    onChange(normalizeCampaignAngle(draft));
    close();
  }

  return <>
    <button type="button" ref={trigger} className="cs-campaign-direction-trigger cs-campaign-angle-trigger" aria-haspopup="dialog"
      aria-label={angle ? tx("修改活動角度", "Edit campaign angle") : choose} title={angle ?? undefined}
      onClick={() => setDraft(angle ?? "")}>
      <Lightbulb aria-hidden="true"/><span>{angle ?? choose}</span>{angle && <Pencil aria-hidden="true"/>}
    </button>
    {open && createPortal(<StudioDialog title={label} onClose={close} className="cs-campaign-choice-dialog">
      <div className="cs-form-scroll cs-campaign-choice-options">
        {proposeCampaignAngles(campaign, lang === "en" ? "en" : "zh").map((option, index) =>
          <button key={option.id} type="button" ref={index === 0 ? firstChoice : undefined}
            aria-pressed={draft === option.text} onClick={() => {
              setDraft(option.text);
              setError(null);
              field.current?.focus();
            }}>{option.text}</button>)}
        <textarea ref={field} rows={4} value={draft} aria-label={label} aria-invalid={Boolean(error)}
          placeholder={tx("選一個角度再修改，或寫下自己的想法。", "Edit a suggestion or write your own angle.")}
          onChange={event => { setDraft(event.target.value); setError(null); }}/>
        {error && <p role="alert" className="cs-campaign-plan-error">{error === "empty"
          ? tx("請先填寫活動角度。", "Write a campaign angle first.")
          : tx(`活動角度最多 ${CAMPAIGN_ANGLE_LIMITS.text} 個字元。`, `A campaign angle can be up to ${CAMPAIGN_ANGLE_LIMITS.text} characters.`)}</p>}
      </div>
      <footer>
        {angle && <button type="button" className="cs-quiet" onClick={() => { onChange(null); close(); }}>{tx("清除角度", "Clear angle")}</button>}
        <button type="button" className="s-btn" onClick={close}>{tx("取消", "Cancel")}</button>
        <button type="button" className="s-btn s-primary" onClick={confirm}>{tx("使用這個角度", "Use this angle")}</button>
      </footer>
    </StudioDialog>, trigger.current?.closest<HTMLElement>(".studio") ?? document.body)}
  </>;
}
