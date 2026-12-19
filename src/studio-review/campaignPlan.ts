import { ApiError } from "@/lib/api";
import { campaignAngleIssue, normalizeCampaignAngle } from "@/lib/studio/campaignAngle";
import { campaignHookIssue, normalizeCampaignHook } from "@/lib/studio/campaignHooks";
import {
  normalizeCampaignPlanDraft,
  type CampaignPlan,
  type CampaignPlanClient,
  type CampaignPlanDirection,
} from "@/lib/studio/campaignPlan";

function dismissalKey(threadId: string, campaignVersion: string) {
  return JSON.stringify([threadId, campaignVersion]);
}

function stale(): ApiError {
  return new ApiError(409, "STALE_CAMPAIGN_PLAN", "STALE_CAMPAIGN_PLAN");
}

/**
 * Tab-local campaign plan store used only by the isolated Studio preview.
 * It keeps confirmed plans across tab changes and thread switches in this tab.
 */
export function createReviewCampaignPlanClient(): CampaignPlanClient {
  const plans = new Map<string, CampaignPlan>();
  const directions = new Map<string, CampaignPlanDirection>();
  const folded = new Map<string, { planId: string; campaignVersion: string }>();
  const nextSteps = new Map<string, { planId: string; campaignVersion: string; stepId: string }>();
  const dismissedNext = new Map<string, { planId: string; campaignVersion: string; stepId: string }>();
  const dismissed = new Set<string>();
  let serial = 0;

  function owned(threadId: string): CampaignPlan {
    const plan = plans.get(threadId);
    if (!plan) throw new ApiError(404, "CAMPAIGN_PLAN_NOT_FOUND", "CAMPAIGN_PLAN_NOT_FOUND");
    return plan;
  }

  function requireRevision(threadId: string, expectedRevision: number): CampaignPlan {
    const plan = owned(threadId);
    if (plan.revision !== expectedRevision) throw stale();
    return plan;
  }

  return {
    current(threadId) {
      const plan = plans.get(threadId);
      return plan ? structuredClone(plan) : null;
    },
    isDismissed(threadId, campaignVersion) {
      return dismissed.has(dismissalKey(threadId, campaignVersion));
    },
    dismiss(threadId, campaignVersion) {
      dismissed.add(dismissalKey(threadId, campaignVersion));
    },
    restoreDismissal(threadId, campaignVersion) {
      dismissed.delete(dismissalKey(threadId, campaignVersion));
    },
    save(input) {
      let draft;
      try {
        draft = normalizeCampaignPlanDraft(input.draft);
      } catch {
        throw new ApiError(400, "INVALID_CAMPAIGN_PLAN", "INVALID_CAMPAIGN_PLAN");
      }
      const reference = input.reference;
      if (!reference.campaignId.trim() || !reference.campaignVersion.trim() || !reference.campaignTitle.trim()) {
        throw new ApiError(400, "INVALID_CAMPAIGN_PLAN", "INVALID_CAMPAIGN_PLAN");
      }
      const current = plans.get(input.threadId);
      if (input.expectedRevision === 0) {
        if (current) throw stale();
      }
      const existing = input.expectedRevision === 0 ? null : requireRevision(input.threadId, input.expectedRevision);
      const plan: CampaignPlan = {
        id: existing?.id ?? current?.id ?? `campaign-plan-${crypto.randomUUID()}`,
        threadId: input.threadId,
        brandId: input.brandId,
        campaignId: reference.campaignId,
        campaignVersion: reference.campaignVersion,
        campaignTitle: reference.campaignTitle,
        revision: (existing?.revision ?? 0) + 1,
        steps: draft.steps.map(step => ({ id: step.id, text: step.text, done: step.done })),
        updatedAt: new Date(Date.now() + serial++).toISOString(),
      };
      plans.set(input.threadId, plan);
      folded.delete(input.threadId);
      dismissedNext.delete(input.threadId);
      const chosen = nextSteps.get(input.threadId);
      if (chosen && (chosen.planId !== plan.id || chosen.campaignVersion !== plan.campaignVersion
        || !plan.steps.some(step => step.id === chosen.stepId && !step.done))) {
        nextSteps.delete(input.threadId);
      }
      const dismissedStep = dismissedNext.get(input.threadId);
      if (dismissedStep && (dismissedStep.planId !== plan.id || dismissedStep.campaignVersion !== plan.campaignVersion
        || !plan.steps.some(step => step.id === dismissedStep.stepId && !step.done))) {
        dismissedNext.delete(input.threadId);
      }
      const direction = directions.get(input.threadId);
      if (direction && (direction.planId !== plan.id || direction.campaignVersion !== plan.campaignVersion)) {
        directions.delete(input.threadId);
      }
      dismissed.delete(dismissalKey(input.threadId, reference.campaignVersion));
      return structuredClone(plan);
    },
    toggle(input) {
      const current = requireRevision(input.threadId, input.expectedRevision);
      if (!current.steps.some(step => step.id === input.stepId)) {
        throw new ApiError(404, "CAMPAIGN_PLAN_STEP_NOT_FOUND", "CAMPAIGN_PLAN_STEP_NOT_FOUND");
      }
      const updated: CampaignPlan = {
        ...current,
        revision: current.revision + 1,
        steps: current.steps.map(step => step.id === input.stepId ? { ...step, done: Boolean(input.done) } : { ...step }),
        updatedAt: new Date(Date.now() + serial++).toISOString(),
      };
      plans.set(input.threadId, updated);
      const chosen = nextSteps.get(input.threadId);
      const chosenStep = chosen?.planId === updated.id && chosen.campaignVersion === updated.campaignVersion
        ? updated.steps.find(step => step.id === chosen.stepId) : undefined;
      if (chosen && (!chosenStep || chosenStep.done)) nextSteps.delete(input.threadId);
      const dismissedStep = dismissedNext.get(input.threadId);
      if (dismissedStep && dismissedStep.stepId === input.stepId) dismissedNext.delete(input.threadId);
      return structuredClone(updated);
    },
    remove(input) {
      requireRevision(input.threadId, input.expectedRevision);
      plans.delete(input.threadId);
      directions.delete(input.threadId);
      folded.delete(input.threadId);
      nextSteps.delete(input.threadId);
      dismissedNext.delete(input.threadId);
    },
    isPlanMinimized(threadId, planId, campaignVersion) {
      const plan = plans.get(threadId);
      const current = folded.get(threadId);
      return Boolean(plan && current && plan.id === planId && plan.campaignVersion === campaignVersion
        && current.planId === planId && current.campaignVersion === campaignVersion);
    },
    setPlanMinimized(input) {
      if (input.minimized) {
        const plan = plans.get(input.threadId);
        if (!plan || plan.id !== input.planId || plan.campaignVersion !== input.campaignVersion) return;
        folded.set(input.threadId, { planId: input.planId, campaignVersion: input.campaignVersion });
        return;
      }
      const current = folded.get(input.threadId);
      if (!current || (current.planId === input.planId && current.campaignVersion === input.campaignVersion)) {
        folded.delete(input.threadId);
      }
    },
    currentNextStep(threadId, planId, campaignVersion) {
      const plan = plans.get(threadId);
      const chosen = nextSteps.get(threadId);
      if (!plan || !chosen || plan.id !== planId || plan.campaignVersion !== campaignVersion
        || chosen.planId !== planId || chosen.campaignVersion !== campaignVersion) return null;
      return plan.steps.some(step => step.id === chosen.stepId && !step.done) ? chosen.stepId : null;
    },
    saveNextStep(input) {
      const plan = plans.get(input.threadId);
      if (!plan || plan.id !== input.planId || plan.campaignVersion !== input.campaignVersion) return;
      if (!input.stepId) {
        const chosen = nextSteps.get(input.threadId);
        if (!chosen || (chosen.planId === plan.id && chosen.campaignVersion === plan.campaignVersion)) {
          nextSteps.delete(input.threadId);
        }
        return;
      }
      if (!plan.steps.some(step => step.id === input.stepId && !step.done)) return;
      nextSteps.set(input.threadId, { planId: plan.id, campaignVersion: plan.campaignVersion, stepId: input.stepId });
    },
    currentDismissedNextStep(threadId, planId, campaignVersion) {
      const plan = plans.get(threadId);
      const dismissedStep = dismissedNext.get(threadId);
      if (!plan || !dismissedStep || plan.id !== planId || plan.campaignVersion !== campaignVersion
        || dismissedStep.planId !== planId || dismissedStep.campaignVersion !== campaignVersion) return null;
      return plan.steps.some(step => step.id === dismissedStep.stepId && !step.done) ? dismissedStep.stepId : null;
    },
    saveDismissedNextStep(input) {
      const plan = plans.get(input.threadId);
      if (!plan || plan.id !== input.planId || plan.campaignVersion !== input.campaignVersion) return;
      if (!input.stepId) {
        const dismissedStep = dismissedNext.get(input.threadId);
        if (!dismissedStep || (dismissedStep.planId === plan.id && dismissedStep.campaignVersion === plan.campaignVersion)) {
          dismissedNext.delete(input.threadId);
        }
        return;
      }
      if (!plan.steps.some(step => step.id === input.stepId && !step.done)) return;
      dismissedNext.set(input.threadId, { planId: plan.id, campaignVersion: plan.campaignVersion, stepId: input.stepId });
    },
    currentDirection(threadId) {
      const direction = directions.get(threadId);
      return direction ? structuredClone(direction) : null;
    },
    saveDirection(input) {
      const angle = normalizeCampaignAngle(input.angle);
      const plan = plans.get(input.threadId);
      if (!plan || plan.id !== input.planId || plan.campaignVersion !== input.campaignVersion || campaignAngleIssue(angle)) return;
      const hook = input.hook ? normalizeCampaignHook(input.hook) : "";
      directions.set(input.threadId, {
        planId: plan.id,
        campaignVersion: plan.campaignVersion,
        angle,
        hook: hook && !campaignHookIssue(hook) ? hook : null,
      });
    },
    clearDirection(threadId) {
      directions.delete(threadId);
    },
  };
}
