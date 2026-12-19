import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";
import type { CampaignPlanStep } from "@/lib/studio/campaignPlan";
import { StudioDialog } from "./StudioBrandSettings";
import { useStudioText } from "./StudioPrimitives";

type CampaignStepPickerProps = {
  steps: readonly CampaignPlanStep[];
  selectedId: string;
  onSelect: (stepId: string) => void;
  onClose: () => void;
};

/** Lets the creator choose which unfinished plan step to work on next, without changing progress. */
export function CampaignStepPicker({ steps, selectedId, onSelect, onClose }: CampaignStepPickerProps) {
  const tx = useStudioText();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const label = tx("想先做哪一步？", "Which step would you like to work on?");
  const portalTarget = document.querySelector<HTMLElement>(".studio") ?? document.body;

  useEffect(() => {
    buttons.current.get(selectedId)?.focus({ preventScroll: true });
  }, [selectedId]);

  return createPortal(<StudioDialog title={label} onClose={onClose} className="cs-campaign-step-dialog">
    <div className="cs-form-scroll cs-campaign-step-options">
      {steps.map(step => <button key={step.id} type="button" aria-pressed={step.id === selectedId}
        ref={element => { if (element) buttons.current.set(step.id, element); else buttons.current.delete(step.id); }}
        onClick={() => onSelect(step.id)}>
        <span>{step.text}</span>{step.id === selectedId && <Check aria-hidden="true"/>}
      </button>)}
    </div>
    <footer>
      <button type="button" className="s-btn" onClick={onClose}>{tx("取消", "Cancel")}</button>
    </footer>
  </StudioDialog>, portalTarget);
}
