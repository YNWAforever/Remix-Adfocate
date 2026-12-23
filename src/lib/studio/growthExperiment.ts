import { growthRevisionChangeText, growthRevisionDeadlineState, type CreatorGrowthOverview, type GrowthCoachLocale } from "./growthCoach.js";

export type GrowthExperimentGoal = "reviewer_change" | "apply_feedback" | "comparison_follow_up" | "answer_question" | "clearer_post" | "build_baseline" | "sync_performance" | "verify_social" | "profile_categories" | "approved_work";
export type GrowthExperimentOutcome = "better" | "similar" | "unsure";
export type GrowthExperimentDraft = Readonly<{
  goal: GrowthExperimentGoal;
  title: string;
  action: string;
  measure: string;
  baseline: string;
  checkGuidance: string;
}>;
export type GrowthExperimentSuggestion = GrowthExperimentDraft & Readonly<{ recommended: boolean; why: string }>;
export type GrowthExperimentRecord = GrowthExperimentDraft & Readonly<{
  id: string;
  status: "active" | "completed";
  confirmedAt: string;
  completedAt: string | null;
  outcome: GrowthExperimentOutcome | null;
  reflection: string | null;
}>;
export type GrowthExperimentState = Readonly<{ active: GrowthExperimentRecord | null; history: readonly GrowthExperimentRecord[] }>;
export type GrowthExperimentClient = Readonly<{
  read(brandId: string | null): Promise<GrowthExperimentState>;
  confirm(input: Readonly<{ brandId: string | null; requestId: string; draft: GrowthExperimentDraft }>): Promise<GrowthExperimentState>;
  complete(input: Readonly<{ brandId: string | null; id: string; outcome: GrowthExperimentOutcome; reflection?: string | null }>): Promise<GrowthExperimentState>;
  undoComplete(input: Readonly<{ brandId: string | null; id: string }>): Promise<GrowthExperimentState>;
}>;

const GOALS: readonly GrowthExperimentGoal[] = ["reviewer_change", "apply_feedback", "comparison_follow_up", "answer_question", "clearer_post", "build_baseline", "sync_performance", "verify_social", "profile_categories", "approved_work"];
const OUTCOMES: readonly GrowthExperimentOutcome[] = ["better", "similar", "unsure"];
const LIMIT = { title: 80, action: 280, measure: 240, baseline: 240, checkGuidance: 280, why: 220, reflection: 180 } as const;

function clean(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const visible = value.normalize("NFC").replace(/\p{C}/gu, " ").replace(/\s+/g, " ").trim();
  return Array.from(visible).slice(0, max).join("").trim();
}
function shortened(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join("").trimEnd() + "…" : value;
}
function reviewerText(value: string): string {
  return Array.from(value).filter(char => !"\\`*_{}[]<>#|~".includes(char)).join("").replace(/\s+/g, " ").trim();
}
function hkDate(value: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
  return `${parts.find(part => part.type === "year")?.value ?? ""}-${parts.find(part => part.type === "month")?.value ?? ""}-${parts.find(part => part.type === "day")?.value ?? ""}`;
}

/** Validates an editable suggestion before it can be confirmed or stored. */
export function normalizeGrowthExperimentDraft(value: unknown): GrowthExperimentDraft | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.goal !== "string" || !GOALS.includes(raw.goal as GrowthExperimentGoal)) return null;
  const title = clean(raw.title, LIMIT.title), action = clean(raw.action, LIMIT.action), measure = clean(raw.measure, LIMIT.measure);
  const baseline = clean(raw.baseline, LIMIT.baseline), checkGuidance = clean(raw.checkGuidance, LIMIT.checkGuidance);
  if (!title || !action || !measure || !baseline || !checkGuidance) return null;
  return { goal: raw.goal as GrowthExperimentGoal, title, action, measure, baseline, checkGuidance };
}
export function normalizeGrowthExperimentReflection(value: unknown): string | null {
  const text = clean(value, LIMIT.reflection);
  return text || null;
}

export function isGrowthExperimentOutcome(value: unknown): value is GrowthExperimentOutcome {
  return typeof value === "string" && OUTCOMES.includes(value as GrowthExperimentOutcome);
}

/** Builds an editable natural-language request. It never sends the message itself. */
export function growthExperimentStudioPrompt(experiment: Pick<GrowthExperimentRecord, "action" | "measure" | "baseline" | "checkGuidance">, locale: GrowthCoachLocale): string {
  return locale === "en"
    ? `Help me carry out this growth experiment in Creator Studio. Suggest one small next step I can take now. If a creative deliverable would help, ask for only the missing details before drafting.\n\nExperiment: ${experiment.action}\nWhat to compare: ${experiment.measure}\nStarting point: ${experiment.baseline}\nCheck guidance: ${experiment.checkGuidance}`
    : `請幫我執行呢個成長實驗，建議我而家可以做嘅一個小步驟。如果需要有創作成果，先問我缺少嘅資料再開始。\n\n實驗：${experiment.action}\n比較方法：${experiment.measure}\n起點：${experiment.baseline}\n檢查提示：${experiment.checkGuidance}`;
}
/**
 * Suggests at most three small, measurable actions from the current overview.
 * These are deterministic coaching proposals. They never predict a result or
 * claim that an observed change was caused by the action.
 */
export function suggestGrowthExperiments(overview: CreatorGrowthOverview, locale: GrowthCoachLocale): readonly GrowthExperimentSuggestion[] {
  const en = locale === "en";
  const tx = (english: string, chinese: string) => en ? english : chinese;
  const suggestions: GrowthExperimentSuggestion[] = [];
  const add = (draft: GrowthExperimentDraft, why: string) => {
    if (suggestions.length >= 3 || suggestions.some(item => item.goal === draft.goal)) return;
    suggestions.push({ ...draft, recommended: suggestions.length === 0, why });
  };
  const performance = overview.performance, featured = performance.featured;

  if (overview.feedback.revisions.length) {
    const request = overview.feedback.revisions[0];
    const change = request.changes.find(item => item.required) ?? request.changes[0];
    const title = shortened(reviewerText(request.workItemTitle), 44);
    const text = shortened(reviewerText(growthRevisionChangeText(change.text, overview.sample, locale)).replace(/[.!?。！？]+$/u, ""), 118);
    const total = overview.feedback.revisions.reduce((sum, item) => sum + item.changes.length, 0);
    const deadlineState = growthRevisionDeadlineState(overview.generatedAt, request.responseDeadline);
    const timing = deadlineState === "overdue"
      ? tx("The response deadline has passed. Check the mission for current resubmission options before sending anything.", "回覆期限已過。重新提交之前，先查看任務目前嘅提交選項。")
      : deadlineState === "due_today"
        ? tx("Finish and review the change today; the response is due today.", "今日內完成同核對修改，回覆期限就係今日。")
        : deadlineState === "due_tomorrow"
          ? tx("Plan to finish tomorrow; the response is due tomorrow.", "計劃明日完成，回覆期限就係明日。")
          : request.responseDeadline
            ? tx(`Use this before the ${hkDate(request.responseDeadline)} response deadline, then check the mission if you need more time.`, `喺 ${hkDate(request.responseDeadline)} 回覆期限前完成，之後核對任務有冇更新安排。`)
            : tx("Use this before your next resubmission and check the mission for the current deadline.", "下次重新提交前完成，並查看任務目前嘅期限安排。");
    add({
      goal: "reviewer_change", title: tx("Address one requested change", "先處理一項審核修改"),
      action: change.required
        ? tx(`Update “${title}” so that: ${text}. Check the full review list before resubmitting.`, `更新「${title}」：${text}。重新提交前逐項核對完整修改清單。`)
        : tx(`Consider this optional suggestion for “${title}”: ${text}. You still decide whether to apply it.`, `可以考慮「${title}」呢項可選建議：${text}。你仍然可以決定係唔係採用。`),
      measure: tx(`The next submission addresses every requested change for “${title}”.`, `下一次提交已逐項處理「${title}」嘅審核修改。`),
      baseline: overview.feedback.revisions.length === 1 ? tx(`${request.changes.length} requested changes on round ${request.roundNumber}.`, `第 ${request.roundNumber} 輪有 ${request.changes.length} 項修改。`) : tx(`${total} requested changes across ${overview.feedback.revisions.length} work items.`, `共 ${overview.feedback.revisions.length} 個工作項目，合共 ${total} 項修改。`),
      checkGuidance: `${timing} ${tx("This is a process goal. Check the next review outcome rather than promising a performance result.", "呢個係流程目標，之後睇下一次審核結果，唔會保證帶來表現增長。")}`,
    }, tx(`Based on the active review request for “${title}”.`, `根據「${title}」目前嘅審核修改要求。`));
  }

  const sponsor = overview.sponsor;
  if (sponsor.focus === "social") add({
    goal: "verify_social", title: tx("Verify one social account", "驗證一個社群帳號"),
    action: tx("Connect a social account you own and complete verification. Only verify an account you control.", "連接你自己擁有嘅社群帳號並完成驗證，只驗證你真正控制嘅帳號。"),
    measure: tx("The verified social account item is checked on your Sponsor readiness list.", "品牌合作準備清單入面嘅社群帳號驗證會變成完成。"),
    baseline: tx(`${sponsor.completed} of ${sponsor.total} readiness items are complete; social verification is the first gap.`, `而家完成 ${sponsor.completed}/${sponsor.total} 項，第一個缺口係社群帳號驗證。`),
    checkGuidance: tx("Return to Growth Coach after verification and confirm the checklist updates before starting the next step.", "驗證之後返嚟 Growth Coach，確認清單已更新，再處理下一步。"),
  }, tx("Social verification is the first incomplete Sponsor readiness item.", "社群帳號驗證係品牌合作準備嘅第一個未完成項目。"));
  if (sponsor.focus === "profile") add({
    goal: "profile_categories", title: tx("Add your creator categories", "填寫創作範疇"),
    action: tx("Open brand settings and add a small, accurate set of categories you actually create for. Remove categories you no longer use.", "打開品牌設定，加入你真係會創作而且準確嘅內容範疇，亦可以移除已唔再用嘅範疇。"),
    measure: tx("Creator categories appear on your profile and Sponsor readiness list.", "創作範疇會出現喺你嘅資料同品牌合作準備清單。"),
    baseline: tx(`${sponsor.completed} of ${sponsor.total} readiness items are complete; creator categories are the first gap.`, `而家完成 ${sponsor.completed}/${sponsor.total} 項，第一個缺口係創作範疇。`),
    checkGuidance: tx("Return after saving and confirm the checklist updates. Accurate categories are more useful than a long list.", "儲存之後返嚟確認清單已更新，準確嘅範疇比長清單更有用。"),
  }, tx("Creator categories are the first incomplete Sponsor readiness item.", "創作範疇係品牌合作準備嘅第一個未完成項目。"));
  if (sponsor.focus === "proof") add({
    goal: "approved_work", title: tx("Earn one approved mission record", "取得一次品牌任務通過紀錄"),
    action: tx("Open missions and choose one that fits your categories. Read the requirements, complete the work and submit it for review.", "打開任務，揀一個符合你創作範疇嘅任務。睇清楚要求，完成作品之後提交審核。"),
    measure: tx("One approved brand mission appears in your history.", "任務紀錄入面出現一次已通過嘅品牌任務。"),
    baseline: tx(`${sponsor.completed} of ${sponsor.total} readiness items are complete; approved mission proof is the first gap.`, `而家完成 ${sponsor.completed}/${sponsor.total} 項，第一個缺口係已通過嘅品牌任務紀錄。`),
    checkGuidance: tx("Return after the review decision and confirm the checklist updates. Only submit work you actually completed.", "審核有結果之後返嚟確認清單已更新，只提交你真係完成嘅作品。"),
  }, tx("Approved brand work is the first incomplete Sponsor readiness item.", "已通過品牌任務紀錄係品牌合作準備嘅第一個未完成項目。"));

  if (featured && performance.state === "limited") add({
    goal: "build_baseline", title: tx("Build a three-post baseline", "建立三篇貼文基準"),
    action: tx("Publish or sync until at least three recent posts have both visible likes and comments. Keep the next few posts in a similar format so the comparison is fair.", "發佈或者同步到最少三篇近期貼文同時有公開讚好同留言。接下來幾篇盡量用相近格式，等比較公平。"),
    measure: tx("At least three recent posts have complete visible interaction counts.", "最少三篇近期貼文有完整嘅公開互動數字。"),
    baseline: tx(`Only ${featured.sampleSize} complete ${featured.sampleSize === 1 ? "post is" : "posts are"} available now.`, `而家只有 ${featured.sampleSize} 篇完整貼文可以比較。`),
    checkGuidance: tx("Sync again after publishing or refreshing posts. Three posts make the first useful comparison possible.", "發佈或者更新貼文之後再同步，有三篇貼文就可以開始做較有用嘅比較。"),
  }, tx("The current sample is too small for a reliable pattern.", "而家嘅樣本太少，未足以判斷穩定模式。"));
  else if (performance.state === "unavailable" && performance.accountsConnected > 0) add({
    goal: "sync_performance", title: tx("Sync one complete post snapshot", "同步一份完整貼文快照"),
    action: tx("Open social connections and sync Instagram or Threads. Check that the latest successful snapshot includes posts with visible likes and comments.", "打開社群連接，同步 Instagram 或 Threads。確認最新一次成功快照入面有貼文同時顯示公開讚好同留言。"),
    measure: tx("A successful snapshot includes at least one post with both visible counts.", "成功快照入面最少有一篇貼文同時有公開讚好同留言。"),
    baseline: tx("A social account is connected, but no complete post metrics are available.", "社群帳號已連接，但暫時未有完整貼文互動數字。"),
    checkGuidance: tx("Return after syncing. Once three complete posts exist, the performance comparison becomes more reliable.", "同步之後返嚟，有三篇完整貼文之後，表現比較會更可靠。"),
  }, tx("Performance is unavailable because no complete post snapshot is stored.", "未有完整貼文快照，所以暫時未能顯示表現。") );

  const latest = overview.feedback.latest;
  if (latest?.note && !overview.feedback.revisions.length) {
    const note = shortened(reviewerText(latest.note), 104);
    add({
      goal: "apply_feedback", title: tx("Apply your latest reviewer note", "落實最新品牌審核評語"),
      action: tx(`Before your next mission submission, turn this reviewer note into a short checklist and check every point: “${note}”.`, `下次提交品牌任務之前，將呢段審核評語變成簡短檢查清單，逐項核對：「${note}」。`),
      measure: tx("The next submission addresses every item you wrote from the reviewer note and keeps evidence for any claim.", "下一次提交已處理你從評語整理出嘅每一項，亦為每個成效或資歷保留證據。"),
      baseline: tx(`Latest review: ${latest.missionTitle}, ${latest.status}${latest.rating ? `, rating ${latest.rating}/5` : ""}.`, `最近評語來自「${latest.missionTitle}」，狀態 ${latest.status}${latest.rating ? `，評分 ${latest.rating}/5` : ""}。`),
      checkGuidance: tx("Check each point before submitting, then compare the next review with this one. Do not add claims the reviewer did not ask for.", "提交前逐項核對，之後比較下一次審核結果，唔好加入評語冇要求嘅承諾。"),
    }, tx("A written reviewer note is available on your latest reviewed mission.", "最近已審核任務附有一段書面品牌評語。"));
  }

  const comparison = featured?.comparison;
  if (comparison && comparison.latest.interactions !== comparison.previous.interactions) {
    const latestInteractions = comparison.latest.interactions;
    const previousInteractions = comparison.previous.interactions;
    const higher = latestInteractions > previousInteractions;
    add({
      goal: "comparison_follow_up",
      title: higher
        ? tx("Test whether the recent lift holds", "測試近期升幅可否延續")
        : tx("Test one change from your earlier posts", "試一個之前貼文嘅做法"),
      action: higher
        ? tx("Publish one more post using a format and topic close to your latest three. Keep everything else you normally do the same, then compare it with the latest-three median.", "用同最近三篇相近嘅格式同主題再發佈一篇貼文。其他平時做法保持一樣，之後同最近三篇嘅中位數比較。")
        : tx("Compare your latest three posts with the three before them. Pick one specific difference you can describe, such as the opening or format. Apply only that change to your next post and keep the rest similar.", "對照最近三篇同之前三篇貼文，揀一個你講得出嘅具體分別，例如開場或格式。下一篇只試呢一個改動，其餘保持相近。"),
      measure: tx(
        `Compare visible likes and comments on the next post with the latest-three median of ${latestInteractions} interactions.`,
        `比較下一篇貼文嘅公開讚好同留言，同最近三篇嘅中位數 ${latestInteractions} 次互動。`,
      ),
      baseline: tx(
        `Latest 3 posts: median ${latestInteractions} interactions. Previous 3: ${previousInteractions}.`,
        `最近 3 篇嘅中位數係 ${latestInteractions} 次互動，之前 3 篇係 ${previousInteractions} 次。`,
      ),
      checkGuidance: higher
        ? tx("Check after the next post has had a similar amount of time to collect reactions. Six posts alone do not show what caused the change, so treat this as a replication test.", "等新貼文經過同之前貼文相若嘅時間先比較。單靠六篇貼文未能確定原因，呢個只係重複驗證。")
        : tx("Check after the next post has had a similar amount of time to collect reactions. Keep the rest similar so the single change is easier to compare. A higher or lower result does not prove the change caused it.", "等新貼文經過同之前貼文相若嘅時間先比較。其餘保持相近，等單一改動更容易比較。無論高低，都唔代表一定係呢個改動造成。"),
    }, higher
      ? tx("Your latest three posts had a higher median of public interactions than the previous three.", "最近三篇貼文嘅公開互動中位數高過之前三篇。")
      : tx("Your latest three posts had a lower median of public interactions than the previous three.", "最近三篇貼文嘅公開互動中位數低過之前三篇。"));
  }

  if (featured && performance.state === "pattern") add({
    goal: "answer_question", title: tx("Answer one real audience question", "回答一個真實受眾問題"),
    action: tx("Open the comments on your strongest recent post. Choose one question a viewer actually asked, then publish a follow-up within 7 days that answers it with your own footage or examples. If no question was asked, choose a different experiment.", "打開最高互動近期貼文嘅留言，揀一個觀眾真係問過嘅問題，七日內用自己拍嘅畫面或者例子發佈下一篇回答。如果留言冇問題，就揀另一個實驗。"),
    measure: tx(`Compare visible likes and comments on the follow-up with your recent median of ${featured.medianInteractions}.`, `比較回答貼文嘅公開讚好同留言，同你近期中位數 ${featured.medianInteractions} 次公開互動。`),
    baseline: tx(`${featured.sampleSize} recent posts; median ${featured.medianInteractions} interactions; top post ${featured.topPost.interactions}.`, `近期 ${featured.sampleSize} 篇貼文，中位數 ${featured.medianInteractions} 次互動，最高 ${featured.topPost.interactions} 次。`),
    checkGuidance: tx("Check 3 to 7 days after publishing. A higher or lower result does not prove this action caused the change.", "發佈後三日到七日再睇結果，無論高低都唔代表一定係呢個行動造成。"),
  }, tx(`Your top recent post had ${featured.topPost.interactions} public interactions, above the recent median of ${featured.medianInteractions}.`, `最高互動近期貼文有 ${featured.topPost.interactions} 次公開互動，高於近期中位數 ${featured.medianInteractions} 次。`));
  if (featured && performance.state === "steady") add({
    goal: "clearer_post", title: tx("Test a clearer opening or question", "測試更清楚嘅開場或問題"),
    action: tx("Publish one post this week with one small change: a clearer opening line or one direct question at the end. Keep the rest of your usual format.", "本週發佈一篇貼文，只改一個小地方：更清楚嘅開場句，或者結尾加一個直接問題。其餘保持你平時嘅格式。"),
    measure: tx(`Compare visible likes and comments with your recent median of ${featured.medianInteractions}.`, `將公開讚好同留言同近期中位數 ${featured.medianInteractions} 次互動比較。`),
    baseline: tx(`${featured.sampleSize} recent posts performed similarly, with median ${featured.medianInteractions} interactions.`, `近期 ${featured.sampleSize} 篇貼文表現接近，中位數 ${featured.medianInteractions} 次互動。`),
    checkGuidance: tx("Check 3 to 7 days after publishing. Keep the rest of the post similar so the single change is easier to compare.", "發佈後三日到七日再睇，其他格式盡量保持相近，等單一改動更容易比較。"),
  }, tx("Your recent posts are performing similarly, so one small change is easier to compare.", "近期貼文表現接近，試一個小改動會更容易比較。"));

  return suggestions;
}
