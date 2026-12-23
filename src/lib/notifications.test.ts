import { describe, it, expect } from "vitest";
import { renderNotification, type NotificationType } from "./notifications";
import { dict } from "./i18n.dict";

// Real interpolating t bound to a locale (mirrors i18n.tsx).
function makeT(locale: "en" | "zh") {
  return (key: string, params?: Record<string, string | number>) => {
    const s = dict[locale][key] ?? dict.en[key] ?? key;
    return params ? s.replace(/\{(\w+)\}/g, (_, k) => (k in params ? String(params[k]) : `{${k}}`)) : s;
  };
}
const t = makeT("zh");

function row(type: NotificationType, data: Record<string, unknown> = {}) {
  return { id: "n1", type, data, entity_id: null, entity_type: null, read_at: null, created_at: "2026-06-23T00:00:00Z" };
}

describe("renderNotification", () => {
  it.each([
    ["mission_product_shipped", { mission_title: "Launch", submission_id: "sub-1" }],
    ["mission_receipt_required", { mission_title: "Launch", submission_id: "sub-1" }],
    ["mission_revision_requested", { mission_title: "Launch", submission_id: "sub-1", deadline: "2026-07-17T15:59:00+00:00" }],
    ["mission_draft_approved", { mission_title: "Launch", submission_id: "sub-1", deliverable_title: "Video", version_number: 2 }],
    ["mission_approved_to_publish", { mission_title: "Launch", submission_id: "sub-1" }],
    ["mission_deadline_approaching", { mission_title: "Launch", submission_id: "sub-1", deadline: "2026-07-17T15:59:00+00:00" }],
    ["mission_deadline_overdue", { mission_title: "Launch", submission_id: "sub-1", deadline: "2026-07-17T15:59:00+00:00" }],
  ] as const)("renders %s as an active-mission notification", (type, data) => {
    for (const locale of ["en", "zh"] as const) {
      const rendered = renderNotification(row(type, data), makeT(locale), locale);

      expect(rendered.title).not.toBe("app.notif." + type + ".title");
      expect(rendered.body).toContain("Launch");
      expect(rendered.body).not.toMatch(/\{[a-z_]+\}|\d{4}-\d{2}-\d{2}T/);
      expect(rendered.href).toBe("/creator/my-work/sub-1");
      expect(rendered.icon).toBeTruthy();
    }
  });

  it("renders submission_approved with points/xp and links to the mission", () => {
    const r = renderNotification(row("submission_approved", { mission_title: "夏日開箱", mission_slug: "summer", points: 200, xp: 100 }), t, "zh");
    expect(r.title).toBe("內容已通過！");
    expect(r.body).toContain("夏日開箱");
    expect(r.body).toContain("200");
    expect(r.body).toContain("100");
    expect(r.href).toBe("/creator/missions/summer");
  });

  it("renders level_up linking to passport", () => {
    const r = renderNotification(row("level_up", { level: "L2" }), t, "zh");
    expect(r.title).toBe("升級喇！");
    expect(r.body).toContain("L2");
    expect(r.href).toBe("/creator/passport");
  });

  it("renders redemption_ready linking to redemption history", () => {
    const r = renderNotification(row("redemption_ready", { gift_name: "Starbucks 券" }), t, "zh");
    expect(r.body).toContain("Starbucks 券");
    expect(r.href).toBe("/creator/rewards/history");
  });

  it("never leaks a raw {placeholder} when a data field is missing", () => {
    const r = renderNotification(row("submission_rejected", { mission_title: "X", mission_slug: "x" }), t, "zh");
    expect(r.body).not.toMatch(/\{[a-z_]+\}/);
  });

  it("renders campaign_goal_reached with points/xp and links to the campaign", () => {
    const v = renderNotification({ type: "campaign_goal_reached",
      data: { campaign_title: "六月挑戰", campaign_slug: "jun", points: 200, xp: 50 } } as never, t, "zh");
    expect(v.title).toBeTruthy();
    expect(v.body).toContain("六月挑戰");
    expect(v.href).toBe("/creator/campaigns/jun");
  });

  it("renders campaign_prize_awarded with rank/cash", () => {
    const v = renderNotification({ type: "campaign_prize_awarded",
      data: { campaign_title: "六月挑戰", campaign_slug: "jun", rank: 1, cash: 500, points: 0, xp: 0 } } as never, t, "zh");
    expect(v.body).toContain("六月挑戰");
    expect(v.href).toBe("/creator/campaigns/jun");
  });

  it("returns an icon name for every type", () => {
    (["submission_approved","submission_rejected","redemption_ready","level_up","application_accepted","application_declined",
      "campaign_goal_reached","campaign_prize_awarded","campaign_started"] as NotificationType[])
      .forEach((ty) => expect(renderNotification(row(ty), t, "zh").icon).toBeTruthy());
  });

  it("renders campaign_started with the campaign title and links to the campaign", () => {
    const r = renderNotification(row("campaign_started", { campaign_title: "夏日挑戰", campaign_slug: "summer" }), t, "zh");
    expect(r.title).toBeTruthy();
    expect(r.body).toContain("夏日挑戰");
    expect(r.href).toBe("/creator/campaigns/summer");
  });
  it.each([
    {
      type: "mission_reward_pending",
      data: {
        mission_title: "Launch", submission_id: "sub-1", target_at: "2026-07-17T15:59:00+00:00",
        reward_components: ["points", "cash"],
      },
      en: {
        title: "Reward handoff pending",
        body: "\"Launch\" is complete. Your reward is pending finance review. Target: Jul 17, 2026, 11:59 PM GMT+8.",
      },
      zh: {
        title: "獎勵交接待審核",
        body: "「Launch」已完成。獎勵交接正等待財務審核。目標日期：2026年7月17日 下午11:59 [GMT+8]。",
      },
    },
    {
      type: "mission_reward_pending_cancelled",
      data: {
        mission_title: "Launch", submission_id: "sub-1", reason_category: "contract_error",
      },
      en: {
        title: "Reward handoff cancelled",
        body: "\"Launch\" reward handoff was cancelled and returned for review. Category: Contract error.",
      },
      zh: {
        title: "獎勵交接已取消",
        body: "「Launch」的獎勵交接已取消並退回審核。類別：合約錯誤。",
      },
    },
  ] as const)("renders $type with exact bilingual pending-safe copy", ({ type, data, en, zh }) => {
    const renderedEn = renderNotification(row(type, data), makeT("en"), "en");
    const renderedZh = renderNotification(row(type, data), makeT("zh"), "zh");
    expect(renderedEn).toMatchObject({ ...en, href: "/creator/my-work/sub-1" });
    expect(renderedZh).toMatchObject({ ...zh, href: "/creator/my-work/sub-1" });
    expect(`${renderedEn.title} ${renderedEn.body} ${renderedZh.title} ${renderedZh.body}`)
      .not.toMatch(/\b(?:paid|payout|credited|available|issued)\b/i);
  });

  it.each([
    ["missing", {}],
    ["null", { target_at: null }],
    ["empty", { target_at: "" }],
    ["malformed", { target_at: "not-a-date" }],
  ] as const)(
    "renders reward-pending %s target payload with explicit bilingual no-date copy",
    (_label, targetData) => {
      const data = {
        mission_title: "Launch",
        submission_id: "sub-1",
        ...targetData,
      };
      const renderedEn = renderNotification(
        row("mission_reward_pending", data),
        makeT("en"),
        "en",
      );
      const renderedZh = renderNotification(
        row("mission_reward_pending", data),
        makeT("zh"),
        "zh",
      );

      expect(renderedEn).toMatchObject({
        body: "\"Launch\" is complete. Your reward is pending finance review. No target date has been set yet.",
        href: "/creator/my-work/sub-1",
      });
      expect(renderedZh).toMatchObject({
        body: "「Launch」已完成。獎勵交接正等待財務審核，目前尚未有目標日期。",
        href: "/creator/my-work/sub-1",
      });
      expect(`${renderedEn.body} ${renderedZh.body}`).not.toMatch(
        /Target:\s*\.|目標日期：。|\{target\}/,
      );
      expect(`${renderedEn.body} ${renderedZh.body}`).not.toMatch(
        /\b(?:paid|payout|credited|available|issued)\b/i,
      );
    },
  );

  it("labels review and proof categories instead of leaking stored codes", () => {
    const revision = { mission_title: "Launch", deadline: "2026-07-17T15:59:00+00:00", reason_category: "key_message" };
    expect(renderNotification(row("mission_revision_requested", revision), makeT("en"), "en").body).toContain("Category: Key message.");
    expect(renderNotification(row("mission_revision_requested", revision), makeT("zh"), "zh").body).toContain("類別：重點訊息。");
    const correction = { deliverable_title: "Reel", attempt_number: 1, reason_categories: ["content", "url"] };
    expect(renderNotification(row("mission_publication_correction_requested", correction), makeT("en"), "en").body).toContain("Content, Other");
    expect(renderNotification(row("mission_publication_correction_requested", correction), makeT("zh"), "zh").body).toContain("內容、其他");
  });
});
