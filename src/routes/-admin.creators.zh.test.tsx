import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { AUDIT_EVENT_LABELS, REVIEW_STATUS_LABELS, RISK_LABELS, SOCIAL_LABELS } from "@/lib/adminLabels";
import { ReviewBadge, RiskBadge, SocialSyncBadge } from "@/components/operator/OperatorBadges";

vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: "zh", t: (key: string) => key }) }));

describe("admin labels in Chinese", () => {
  it("shows translated review, risk and sync badges instead of raw enum values", () => {
    render(<><ReviewBadge status="needs_review" /><RiskBadge risk="unknown" /><SocialSyncBadge label="Not synced" /></>);
    expect(screen.getByText("待審核")).toBeTruthy();
    expect(screen.getByText("風險：未評估")).toBeTruthy();
    expect(screen.getByText("未同步")).toBeTruthy();
    expect(screen.queryByText("needs_review")).toBeNull();
  });

  it("has a Chinese and English label for every status and risk value", () => {
    for (const value of ["needs_review", "approved", "flagged"]) expect(REVIEW_STATUS_LABELS[value]).toHaveLength(2);
    for (const value of ["low", "medium", "high", "unknown"]) expect(RISK_LABELS[value]).toHaveLength(2);
    for (const value of ["API-synced", "Not synced", "Ownership verified", "Ownership not verified"]) expect(SOCIAL_LABELS[value]).toHaveLength(2);
  });

  it("labels every audit event the database writes for creators", () => {
    for (const value of ["application.decided", "creator_note.created", "creator_review.updated", "legacy_evidence.correction_requested", "mission_shortlist.created", "mission_shortlist.updated", "reward.settled", "submission.approved", "submission.rejected"]) {
      expect(AUDIT_EVENT_LABELS[value]).toHaveLength(2);
    }
  });
});
