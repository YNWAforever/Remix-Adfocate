import type { DraftRequest } from "@/lib/studio/draftEdit";
import { applyEdit, parseEdit, resolveEdit } from "@/lib/studio/selectionRewrite";
import { revisionOptions, type Revision } from "@/lib/studio/revision";
import { creativeTasks, type CreativeTask } from "@/lib/studio/creativeTasks";
import { conversationSubject, inferTopic } from "@/lib/studio/conversation";
import { ApiError } from "@/lib/api";
import { parseBrandProfile, type StudioBrand } from "@/lib/studio/brand";
import type { StudioReviewClient } from "@/lib/studio/review";
import type { StudioDetail, StudioSection, StudioSource, StudioThread } from "@/lib/studio/types";
import type { StudioCommand } from "@/lib/studio/queries";
import type { CampaignContext } from "@/lib/planning/campaignContext";
import { campaignRequestLabel, type CampaignPlanDirection } from "@/lib/studio/campaignPlan";
import { reviewExamples, sampleMissions, sampleWork } from "./creatorExamples";
import { createReviewCampaignClient } from "./campaignContext";
import { createReviewCampaignPlanClient } from "./campaignPlan";
import { createReviewMemoryClient } from "./memory";
import { createReviewPlanClient } from "./plan";
import { createSampleGrowthOverview, requestedComparison, sampleComparisonReply } from "./growthCoach";
import { createReviewGrowthExperimentClient } from "./growthExperiment";
import { createReviewGrowthExperimentThread } from "./growthExperimentThread";
import { createReviewRevisionChecklistClient } from "./revisionChecklist";
import { createReviewRevisionChecklistThread } from "./revisionChecklistThread";
import { buildSponsorKit, type SponsorKit } from "@/lib/studio/sponsorKit";
import { revisionChecklistGroups, type RevisionChecklistItem } from "@/lib/studio/revisionChecklist";
import { detectGrowthCoachTopic, growthCoachCopy } from "@/lib/studio/growthCoach";
import type { GrowthExperimentRecord } from "@/lib/studio/growthExperiment";

const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const unavailable = () => new ApiError(404, "review_unavailable", "Unavailable in Studio preview");

function campaignStepLabel(message: string): string | null {
  const label = campaignRequestLabel(message);
  if (label) return label;
  if (/拍攝清單|shot list|plan the shots/i.test(message)) return "shot list";
  return null;
}

function chosenDirection(message: string) {
  const angle = /(?:^|\n)(?:活動角度：|Campaign angle: |Angle: )([^\n]+)/.exec(message)?.[1]?.trim() || null;
  const hook = /(?:^|\n)(?:開場：|Opening: )([^\n]+)/.exec(message)?.[1]?.trim() || null;
  return { angle, hook };
}

/** Deterministic preview reply grounded only in the confirmed local experiment record. */
function groundedGrowthExperimentReply(experiment: GrowthExperimentRecord, en: boolean): string {
  const tx = (zh: string, english: string) => en ? english : zh;
  return tx(
    `**下一個小步驟 · ${experiment.title}**

已確認行動：${experiment.action}

而家先開始第一部分，之後同我講你做咗乜或者卡喺邊。如果想我幫你寫文案、腳本或拍攝清單，話我知平台同一個你想展示嘅真實細節。我只會用已確認資料，唔會加未確認嘅優惠或效果承諾。

之後比較：${experiment.measure}
起點：${experiment.baseline}

${experiment.checkGuidance}`,
    `**Next small step · ${experiment.title}**

Confirmed action: ${experiment.action}

Start with just the first part now, then tell me what you completed or where you got stuck. If you want help with a caption, script or shot list, share the platform and one real detail you want to show. I will use only confirmed details and will not add unconfirmed promotions or promises of results.

Then compare: ${experiment.measure}
Starting point: ${experiment.baseline}

${experiment.checkGuidance}`,
  );
}

/** Deterministic preview reply grounded only in the sample reviewer request. */
function groundedRevisionChecklistReply(item: RevisionChecklistItem, en: boolean): string {
  const tx = (zh: string, english: string) => en ? english : zh;
  const label = en
    ? (item.required ? "Reviewer asked: " : "Optional reviewer suggestion: ")
    : (item.required ? "審核要求：" : "可選審核建議：");
  const optional = item.required ? "" : tx(
    "\n\n呢項係可選建議，你可以自行決定係唔係採用。",
    "\n\nThis was marked optional, so you decide whether to apply it.",
  );
  return tx(
    `**審核修改 · ${item.workItemTitle}**

${label}${item.text}

下一步：打開呢項提交嘅目前草稿，搵出呢項要求要改嘅位置。想我幫你改文案、腳本或拍攝清單，話我知平台、你而家有嘅相關文字同一個已確認嘅真實細節。我只會針對呢項審核要求，唔會自行加入優惠、價格、資歷或效果承諾。${optional}

改好之後，喺核對清單剔返呢一項，再自行去任務頁重新提交。`,
    `**Requested change · ${item.workItemTitle}**

${label}${item.text}

Next step: open the current draft for this work item and find the part this request affects. If you want help with the wording, script or shot list, share the platform, the relevant lines you have now and one confirmed real detail. I will stay within this reviewer request and will not add promotions, prices, qualifications or promises of results.${optional}

When it is done, check this item off in your checklist and resubmit in Missions yourself.`,
  );
}

/** Deterministic preview reply using only the fixed sample Sponsor Kit. */
function groundedSponsorOutreachReply(kit: SponsorKit, en: boolean): string {
  const tx = (zh: string, english: string) => en ? english : zh;
  const gaps = kit.concerns.map(item => item.label);
  const checklist = gaps.length
    ? tx(`\n- 先處理尚未齊備嘅證明：${gaps.join("、")}。`, `\n- Resolve the outstanding evidence first: ${gaps.join(", ")}.`)
    : "";
  return tx(
    `**品牌合作邀請 · 工作草稿**

你好 [品牌名稱]：

${kit.intro} 想了解你哋近期有冇合適嘅合作計劃，方便分享合作簡介同預算範圍嗎？

發送前：
- 補上品牌名稱同合作目的。
- 逐項核對草稿內容同已齊備證明。${checklist}

呢個係草稿，需要你自己核對同發送；品牌仍然自行決定係唔係回覆或合作。`,
    `**Sponsor outreach draft · working copy**

Hi [brand name],

${kit.intro} I would like to learn whether you have an upcoming collaboration that fits my content. Could you share your brief and budget range?

Before sending:
- Replace the brand placeholder and add the collaboration goal.
- Check the draft against the confirmed evidence.${checklist}

This is a draft. You review and send the message yourself, and the brand still decides whether to reply or collaborate.`,
  );
}
/** Deterministic preview reply. It repeats confirmed campaign fields and asks for anything missing. */
function groundedCampaignReply(step: string, campaign: CampaignContext, en: boolean, message: string,
  confirmedDirection: CampaignPlanDirection | null): string {
  const tx = (zh: string, english: string) => en ? english : zh;
  const label = step === "shot list" ? tx("拍攝清單", "Shot list") : step;
  const chosen = chosenDirection(message);
  const angle = chosen.angle ?? confirmedDirection?.angle ?? null;
  const hook = chosen.hook ?? confirmedDirection?.hook ?? null;
  const direction = [
    angle ? tx(`活動角度：${angle}`, `Campaign angle: ${angle}`) : "",
    hook ? tx(`開場句：${hook}`, `Opening hook: ${hook}`) : "",
  ].filter(Boolean).join("\n");
  const directionBlock = direction ? tx(`已選方向：\n${direction}\n\n`, `Chosen direction:\n${direction}\n\n`) : "";
  const channels = campaign.channels.length
    ? campaign.channels.join(en ? ", " : "、")
    : tx("未確認", "Not confirmed");
  const deadline = campaign.deadline ?? tx("未確認", "Not confirmed");
  const facts = campaign.keyFacts.length
    ? campaign.keyFacts.map(fact => `- ${fact}`).join("\n")
    : tx("- 未確認", "- Not confirmed");
  const question = tx(
    "還缺一個必要細節。除了以上已確認的資料，這一步還需要顯示甚麼？",
    "One required detail is still missing. What should this step show besides the confirmed facts?",
  );
  return tx(
    `**${label} · ${campaign.title}**\n\n${directionBlock}只使用已確認的活動資料。\n受眾：${campaign.audience}\n平台：${channels}\n截止日期：${deadline}\n已確認資料：\n${facts}\n\n1. 圍繞「${label}」整理內容，不加優惠、價格或未列出的效果。\n2. 缺少的畫面或承諾先留空。\n\n${question}`,
    `**${label} · ${campaign.title}**\n\n${directionBlock}Use only the confirmed campaign.\nAudience: ${campaign.audience}\nChannels: ${channels}\nDeadline: ${deadline}\nConfirmed details:\n${facts}\n\n1. Prepare “${label}” without adding a promotion, price, or unlisted result.\n2. Leave any missing visual or promise blank.\n\n${question}`,
  );
}

function cleanCreatorDetail(value: string): string {
  let out = "";
  for (const char of value.normalize("NFC")) {
    const code = char.codePointAt(0) ?? 0;
    out += code <= 0x1f || code === 0x7f ? " " : char;
  }
  return out.replace(/\s+/g, " ").trim().slice(0, 160);
}

function negatedPromotionAt(value: string, index: number, length: number): boolean {
  const before = value.slice(0, index);
  let sentenceStart = 0;
  for (const boundary of before.matchAll(/[.!?;。！？；\n]/g)) {
    sentenceStart = (boundary.index ?? 0) + boundary[0].length;
  }
  const prefix = value.slice(sentenceStart, index);
  let englishNegationEnd = 0;
  const negatedEnglish = /\b(?:do\s+not|don['’]t|does\s+not|doesn['’]t|will\s+not|won['’]t|cannot|can['’]t|could\s+not|couldn['’]t|should\s+not|shouldn['’]t|never|no|not|without|avoid|exclude|omit|skip|remove|leave\s+out)\b(?:\s+(?:add|adding|include|including|offer|offering|mention|mentioning|promise|promising|show|showing|use|using|provide|providing|give|giving|send|sending|write|writing|say|saying|put|feature|featuring|create|make|run|post|want|need|plan|suggest|propose|highlight|emphasize|display|present))?/gi;
  for (const match of prefix.matchAll(negatedEnglish)) {
    englishNegationEnd = (match.index ?? 0) + match[0].length;
  }
  if (englishNegationEnd) {
    const afterNegation = prefix.slice(englishNegationEnd);
    if (!/\b(?:add|adding|include|including|offer|offering|mention|mentioning|promise|promising|show|showing|use|using|provide|providing|give|giving|send|sending|write|writing|say|saying|put|feature|create|make|run|post|want|need|plan|suggest|propose|highlight|emphasize|display|present|miss|enjoy|claim|receive|get|grab|take|win|save|forget|is|are|it['’]s|that['’]s|but|however|instead|yet|except|also|plus)\b/i.test(afterNegation)) {
      return true;
    }
  }
  const negatedChinese = /(?:不要|不是|不可|不能|不得|不用|不必|不需要|不|並非|別|勿|無需|沒有|沒|無|避免|排除|移除|刪除|省略|略過)(?:(?:再)?加入|展示|顯示|提及|提到|包含|包括|提供|贈送|送出|發送|發放|使用|強調|主打|安排|接受|設置|推出|寫|說|送|發|加|用|設)?/g;
  let chineseNegationEnd = 0;
  for (const match of prefix.matchAll(negatedChinese)) {
    chineseNegationEnd = Math.max(chineseNegationEnd, (match.index ?? 0) + match[0].length);
  }
  if (chineseNegationEnd) {
    const afterNegation = prefix.slice(chineseNegationEnd);
    if (!/(?:加入|展示|顯示|提及|提到|包含|包括|提供|贈送|送出|發送|發放|使用|強調|主打|安排|接受|推出|錯過|享受|領取|獲得|忘了|是|但|不過|而是|同時|也|再|另外|以及)/.test(afterNegation)) {
      return true;
    }
  }
  const suffix = value.slice(index + length);
  return /^\s*(?:[-–—]\s*)?(?:free\b|is\s+not\b|isn['’]t\b|are\s+not\b|aren['’]t\b|not\s+(?:included|offered|allowed|available|applicable|needed)\b)|^\s*(?:全免|不適用|不提供|不包括|不包含|不是|並非)/i.test(suffix);
}

function unsupportedCreatorDetail(value: string, campaign: CampaignContext): boolean {
  const confirmed = [campaign.title, campaign.audience, ...campaign.keyFacts, campaign.deadline ?? ""].join(" ").toLocaleLowerCase();
  for (const pattern of [/\d+\s*%/g, /\$\s*\d/g, /\bdiscount\b/gi, /\bgift\b/gi, /優惠/g, /折扣/g, /贈品/g]) {
    for (const match of value.matchAll(pattern)) {
      if (confirmed.includes(match[0].toLocaleLowerCase())) continue;
      if (!negatedPromotionAt(value, match.index ?? 0, match[0].length)) return true;
    }
  }
  return false;
}

function priorCampaignStep(detail: StudioDetail, campaign: CampaignContext): string | null {
  const previous = detail.messages.at(-1);
  if (previous?.role !== "assistant" || !previous.content.includes(`· ${campaign.title}**`)
    || !/What should this step show besides the confirmed facts|這一步還需要顯示甚麼/.test(previous.content)) return null;
  for (const message of [...detail.messages].reverse()) {
    if (message.role !== "user") continue;
    const step = campaignStepLabel(message.content);
    if (step) return step;
  }
  return null;
}

function groundedFollowUp(step: string, message: string, campaign: CampaignContext, en: boolean,
  confirmedDirection: CampaignPlanDirection | null): string {
  const tx = (zh: string, english: string) => en ? english : zh;
  const detailText = cleanCreatorDetail(message);
  if (!detailText || unsupportedCreatorDetail(detailText, campaign)) {
    return tx("未確認的優惠或價格未有加入。", "An unconfirmed promotion or price was left out.")
      + "\n\n" + groundedCampaignReply(step, campaign, en, message, confirmedDirection);
  }
  const draft = groundedCampaignReply(step, campaign, en, message, confirmedDirection).replace(
    /One required detail is still missing\. What should this step show besides the confirmed facts\?|還缺一個必要細節。除了以上已確認的資料，這一步還需要顯示甚麼？/,
    tx(`這次草稿補充：${detailText}\n這句只用於這次草稿，尚未寫入活動背景。`, `Draft detail: ${detailText}\nThis line is only for this draft. It is not saved to the campaign.`),
  );
  return draft;
}

function sampleReply(detail: StudioDetail, message: string, brand: StudioBrand | undefined, en: boolean,
  activeMemories: readonly string[] | undefined, campaign: CampaignContext | null,
  confirmedDirection: CampaignPlanDirection | null = null, activeExperiment: GrowthExperimentRecord | null = null) {
  const tx = (zh: string, english: string) => en ? english : zh;
  const metric = requestedComparison(message);
  if (metric) return sampleComparisonReply(metric, en ? "en" : "zh-HK");
  if (activeExperiment && /(?:^|\n)(?:Help me carry out this growth experiment in Creator Studio\.|請幫我執行呢個成長實驗，建議我而家可以做嘅一個小步驟。)/.test(message)) {
    return groundedGrowthExperimentReply(activeExperiment, en);
  }
  if (/(?:^|\n)(?:Help me address one reviewer-requested change in Creator Studio\.|請幫我處理一項品牌審核指出嘅修改)/.test(message)) {
    const requested = revisionChecklistGroups(createSampleGrowthOverview(), en ? "en" : "zh-HK")
      .flatMap(group => group.items).find(item => message.includes(item.text));
    if (requested) return groundedRevisionChecklistReply(requested, en);
  }
  if (/(?:^|\n)(?:Help me draft a short, honest sponsor outreach message in Creator Studio\.|請幫我寫一段簡短、真實嘅品牌合作邀請訊息)/.test(message)) {
    return groundedSponsorOutreachReply(buildSponsorKit(createSampleGrowthOverview(), en ? "en" : "zh-HK"), en);
  }
  const growthTopic = detectGrowthCoachTopic(message);
  if (growthTopic) return growthCoachCopy(createSampleGrowthOverview(), en ? "en" : "zh-HK")[growthTopic].answer;
  const name = brand?.profile.name || tx("你的品牌", "your brand");
  const subject = campaign?.title ?? conversationSubject(detail.thread.title) ?? tx("這個主題", "this idea");
  const notes = detail.sources.filter(s => !s.revoked_at);
  const memoryEnabled = brand?.profile.memoryEnabled !== false;
  const fixtureMemory = memoryEnabled ? activeMemories?.[0] : undefined;
  const legacyMemory = memoryEnabled && activeMemories === undefined ? brand?.profile.memories[0] : undefined;
  const style = legacyMemory || brand?.profile.voice;
  const voice = style ? tx(`\n\n品牌語氣 · ${style}`, `\n\nBrand voice · ${style}`) : "";
  const memoryNote = fixtureMemory
    ? tx(`\n\n示例使用的品牌記憶 · ${fixtureMemory}`, `\n\nSample memory used · ${fixtureMemory}`)
    : "";
  const campaignNote = campaign
    ? tx(`\n\n活動背景 · ${campaign.title} · ${campaign.audience}`, `\n\nCampaign context · ${campaign.title} · ${campaign.audience}`)
    : "";
  const confirmedNote = confirmedDirection
    ? tx(`\n\n已確認方向 · ${confirmedDirection.angle}${confirmedDirection.hook ? `\n開場句 · ${confirmedDirection.hook}` : ""}`,
      `\n\nConfirmed direction · ${confirmedDirection.angle}${confirmedDirection.hook ? `\nOpening hook · ${confirmedDirection.hook}` : ""}`)
    : "";
  const direction = voice + memoryNote + campaignNote + confirmedNote;
  const confirmedHook = confirmedDirection?.hook ?? null;
  const confirmedOpening = confirmedHook
    ? (/[.!?。！？…]$/.test(confirmedHook) ? confirmedHook : confirmedHook + tx("。", ".")) : null;
  const carouselBody = (cover: string) => {
    const fact = campaign?.keyFacts[0];
    return tx(
      `- **投影片 1 · 封面：** ${cover}\n- **投影片 2 · 背景：** ${campaign ? `只使用已確認活動資料，向${campaign.audience}交代背景。` : `向目標受眾介紹「${subject}」。`}\n- **投影片 3 · 重點：** ${fact ? `只呈現已確認資料：「${fact}」` : "加入一項已確認資料或真實觀察；未確認的先留空。"}\n- **最後一張 · 邀請：** ${campaign ? `寫一個簡單行動邀請，對應已確認目標：${campaign.objective}` : "邀請觀眾做一個簡單的下一步。"}`,
      `- **Slide 1 · Cover:** ${cover}\n- **Slide 2 · Context:** ${campaign ? `Address ${campaign.audience} using only confirmed campaign details.` : `Introduce ${subject} for the audience you want to reach.`}\n- **Slide 3 · Detail:** ${fact ? `Use only the confirmed detail: “${fact}”` : "Add one confirmed detail or a real observation. Leave anything unverified blank."}\n- **Final slide · Invitation:** ${campaign ? `Use one simple invitation that fits the confirmed goal: ${campaign.objective}` : "Invite viewers to take one simple next step."}`,
    );
  };
  const stepLabel = campaignStepLabel(message);
  const followUpStep = campaign && !stepLabel && creativeTasks(message).length === 0
    ? priorCampaignStep(detail, campaign) : null;
  if (campaign && followUpStep) return groundedFollowUp(followUpStep, message, campaign, en, confirmedDirection);
  if (campaign && stepLabel && creativeTasks(message).length < 2
    && !/請調整上一則回覆|Revise the previous reply/i.test(message)) {
    return groundedCampaignReply(stepLabel, campaign, en, message, confirmedDirection);
  }
  // In the sample only, show a deterministic example of revising the latest output.
  // No text is read from another thread and the original message stays in history.
  const previous = detail.messages.at(-1);
  if (previous?.role === "assistant" && /請調整上一則回覆|Revise the previous reply/i.test(message)) {
    const selected = (key: Revision) => {
      const {instruction} = revisionOptions.find(option => option.key === key)!;
      return instruction.some(phrase => message.toLowerCase().includes(phrase.toLowerCase()));
    };
    const short = selected("short") || /shorter|concise|精簡|簡短/i.test(message);
    const casual = selected("natural") || /casual|conversational|口語/i.test(message);
    const hook = selected("hook");
    const question = selected("question") || /end with a question|問句|問題收尾/i.test(message);
    const opening = confirmedOpening ?? (hook
      ? tx("只看這個細節，你猜到是甚麼嗎？", "One close-up. Can you guess what it is?")
      : casual ? tx("一齊睇吓「" + subject + "」！", "Let’s take a look at " + subject + ".")
        : tx("從一個細節認識「" + subject + "」。", "A closer look at " + subject + "."));
    if (/Carousel outline|輪播大綱/.test(previous.content)) {
      return "**" + name + " · " + tx("輪播大綱", "Carousel outline") + "**" + memoryNote + "\n\n"
        + carouselBody(opening) + voice + confirmedNote;
    }
    const ending = question
      ? tx("下次你想看哪一部分？", "What would you like to see next?")
      : casual ? tx("下次再一齊睇！", "See you next time!") : tx("留意下一篇。", "Follow along for the next post.");
    const middle = casual
      ? tx("拉遠少少，就會見到全貌。", "Take a step back and you’ll see the whole picture.")
      : tx("拉遠鏡頭，展示完整畫面。", "Pull back to reveal the full scene.");
    const reel = /30 秒短片|30-second reel/i.test(previous.content);
    const title = reel ? tx("30 秒短片", "30-second reel") : tx("貼文文案", "Caption");
    const lines = [opening, ...(short ? [] : [middle]), ending];
    const bullets = /bullet|條列|列點|重點列出/i.test(message);
    const body = bullets ? lines.map(line => "- " + line).join("\n") : lines.join(reel ? "\n\n" : tx("", " "));
    return "**" + name + " · " + title + "**" + memoryNote + "\n\n" + body + voice + confirmedNote;
  }
  const mission = sampleMissions.find(m=>m.id===detail.thread.mission_id || message.includes(m.title));
  const ideas = /貼文點子|post ideas/i.exec(message);
  const reel = /短片腳本|reel script/i.exec(message);
  // Let the sample walk through both creative starters in the order selected.
  // The real assistant receives the original, editable message without this fixture.
  if (!detail.messages.length && ideas && reel) {
    const topic = mission?.title ?? (subject.includes(ideas[0]) || subject.includes(reel[0]) ? name : subject);
    const posts = tx(
      "**三個貼文點子**\n\n1. 第一次接觸「" + topic + "」之前，你最想知道甚麼？\n2. 用一張近照，請大家猜猜背後的故事。\n3. 收集留言，選一條問題拍成下一段短片。\n\n先確認受眾實際問過哪些問題，再引用原話。",
      "**Three post ideas**\n\n1. Ask what people want to know about " + topic + " before trying it.\n2. Show a close-up and invite guesses about its story.\n3. Turn a question from the comments into the next reel.\n\nCheck actual audience questions before quoting anyone.",
    );
    const video = tx(
      "**30 秒短片腳本**\n\n- **0–5 秒** 拍一個細節，問「你猜這是甚麼？」\n- **5–20 秒** 拉遠鏡頭，介紹「" + topic + "」，示範一個可見的步驟。\n- **20–30 秒** 回到開場畫面，問「下一次想看哪部分？」\n\n**拍攝清單** · 細節近鏡、環境全景、步驟示範。",
      "**30-second reel script**\n\n- **0–5s** Show a detail. Ask “Can you guess what this is?”\n- **5–20s** Pull back to introduce " + topic + " and show one visible step.\n- **20–30s** Return to the opening shot. Ask “Which part should we show next?”\n\n**Shot list** · close-up, wide shot, demonstration.",
    );
    return (ideas.index < reel.index ? [posts, video] : [video, posts]).join("\n\n") + direction;
  }
  if (mission && (!detail.messages.length || message.includes(mission.title))) return tx(
    `**${mission.title}**\n\n${mission.description} 想先做哪一步？\n\nA. 整理拍攝清單\nB. 寫第一版文案\nC. 構思 30 秒短片腳本`,
    `**${mission.title}**\n\nWhich part would you like to work on first?\n\nA. Plan the shots\nB. Write a caption\nC. Draft a 30-second script`,
  );
  // The disconnected preview can demonstrate a combined request without a model or data access.
  const outputs: string[] = [];
  const requested = creativeTasks(message);
  const formats = new Map<CreativeTask, string>();
  const caption = requested.includes("caption") || (!requested.includes("carousel") && /文案|貼文|caption|opening lines|Instagram/i.test(message));
  const script = requested.includes("script") || (!requested.includes("carousel") && /腳本|短片|\b(?:scripts?|reels?)\b/i.test(message));
  if (inferTopic(message) === "rewards") outputs.push(tx(
    "示例帳戶有 200 分。350 分的禮券還差 150 分，可以先看看合適的任務。",
    "The sample account has 200 points. A 350-point voucher is 150 points away. Browse missions to plan your next step.",
  ));
  if (/拍攝清單|plan the shots|shot list/i.test(message) && (detail.messages.length || requested.length > 1)) formats.set("shot list", tx(
    "**拍攝清單**\n\n1. 環境全景\n2. 產品細節近鏡\n3. 真實體驗與合作披露\n4. 核對任務的交付格式",
    "**Shot list**\n\n1. Establishing shot\n2. Product close-up\n3. Personal experience and sponsorship disclosure\n4. Check the required format",
  ));
  if (!outputs.length && !formats.size && requested.length < 2 && (!detail.messages.length || (!caption && !script && /換個角度|another angle/i.test(message)))) {
    if (detail.thread.topic === "missions") return tx(
      "想試哪個示例任務？\n\nA. 咖啡店探訪，拍一段短片\nB. 新品試用，寫一篇 IG 貼文",
      "Which sample mission would you like to try?\n\nA. Film a café visit\nB. Write an Instagram product review",
    );
    if (detail.thread.topic === "performance") return tx(
      "想先改善哪一點？\n\nA. 加強首三秒的吸引力\nB. 改寫結尾，邀請觀眾留言",
      "Which would you like to improve first?\n\nA. Strengthen the first three seconds\nB. End with a question to invite comments",
    );
    if (/咖啡|開張|coffee|café/i.test(subject)) return tx(
      `${brand?.profile.name ? brand.profile.name + "的" : "這篇"}開張貼文，想從哪個角度開始？\n\nA. 用第一杯手沖咖啡的香氣做開場\nB. 介紹主理人的開店故事\nC. 帶大家找出店內最舒服的座位`,
      `How would you introduce ${name}?\n\nA. Open with the first pour-over of the day\nB. Tell the founder’s story\nC. Show the best seat in the café`,
    ) + voice;
    return tx(
      `「${subject}」可以從哪個方向開始？\n\nA. 寫三個貼文開場\nB. 做一段 30 秒短片腳本\nC. 整理一份拍攝清單`,
      `Where should we start with “${subject}”?\n\nA. Write three opening lines\nB. Draft a 30-second video script\nC. Plan the shots`,
    ) + voice;
  }
  const scenes = [
    {index:message.search(/主理人|founder/i), text:tx("跟着店主推開店門，說說開店的第一天。", "Follow the founder through the door and share a first-day memory.")},
    {index:message.search(/座位|seat/i), text:tx("從窗邊的座位慢慢移到吧檯。", "Pan from a window seat to the counter.")},
    {index:message.search(/手沖|pour-over/i), text:tx("近鏡拍下第一杯手沖，收錄水聲。", "Film the first pour close up and capture the sound of water.")},
  ].filter(scene=>scene.index >= 0).sort((a,b)=>a.index-b.index);
  const angle = scenes[0]?.text ?? tx("用一個跟主題有關的近鏡開場。", "Open on a detail that introduces the subject.");
  const middle = scenes.slice(1).map(scene=>scene.text).join(" ") || tx(
    `用兩個近鏡說明「${subject}」，配一句真實感受。`, `Use two close-ups to explore “${subject}” and add a personal observation.`,
  );
  const basis = notes.length ? tx(`\n\n參考 · ${notes[0].title}`, `\n\nSource · ${notes[0].title}`) : "";
  if (requested.includes("hooks")) formats.set("hooks", tx(
    `**三個開場白**\n\n1. ${confirmedHook ?? "先看這個細節。"}\n2. 你會從哪裏開始？\n3. 留意下一個畫面。`,
    `**Three hooks**\n\n1. ${confirmedHook ?? "Look at this detail."}\n2. Where would you start?\n3. Watch the next frame.`,
  ));
  if (caption) formats.set("caption", tx(
    `**${name} · 貼文開場**\n\n1. ${confirmedHook ?? "有沒有一個小細節，令你想試多一次？"}\n2. 第一次接觸${name}，我留意到的是這一刻。\n3. 如果只有一分鐘，你最想知道甚麼？\n\n創作方向 · ${subject}`,
    `**${name} · Caption ideas**\n\n1. ${confirmedHook ?? "Which tiny detail makes you come back?"}\n2. Here’s the first thing I noticed about ${name}.\n3. If you had one minute, what would you want to know?\n\nDirection · ${subject}`,
  ));
  if (requested.includes("carousel")) {
    formats.set("carousel", "**" + name + " · " + tx("輪播大綱", "Carousel outline") + "**\n\n" + carouselBody(confirmedHook ?? angle));
  }
  if (script || (!outputs.length && !formats.size)) formats.set("script", tx(
    `**${name} · 30 秒短片**\n\n- **0–5 秒** ${confirmedHook ?? angle}\n- **5–20 秒** ${middle}\n- **20–30 秒** 以全景收尾，問觀眾最想試哪一樣。`,
    `**${name} · 30-second reel**\n\n- **0–5s** ${confirmedHook ?? angle}\n- **5–20s** ${middle}\n- **20–30s** Pull back and ask what viewers would try first.`,
  ));
  for (const task of new Set([...requested, ...formats.keys()])) {
    const output = formats.get(task);
    if (output) outputs.push(output);
  }
  return outputs.join("\n\n") + direction + basis;
}

// One instance per tab load. No network fallback, storage, authentication or real writes.
export function createReviewClient(): StudioReviewClient {
  const growthExperiment = createReviewGrowthExperimentClient();
  const memory = createReviewMemoryClient();
  const growthExperimentThread = createReviewGrowthExperimentThread(growthExperiment, memory);
  const revisionChecklist = createReviewRevisionChecklistClient();
  const revisionChecklistThread = createReviewRevisionChecklistThread(revisionChecklist);
  const profiles = new Map<string | null, StudioBrand>();
  const conversations = new Map<string, StudioDetail>();
  let failedReplyShown = false;
  const campaign = createReviewCampaignClient();
  const campaignPlan = createReviewCampaignPlanClient();
  const plan = createReviewPlanClient(
    ({ conversationId, message, answer, requestId, receipt }) => {
      const detail = [...conversations.values()].find(row => row.thread.conversation_id === conversationId);
      if (!detail) return false;
      const createdAt = now();
      detail.messages.push(
        { id: `user-${requestId}`, role: "user", content: message, created_at: createdAt, reviewStep: null },
        { id: `assistant-${requestId}`, role: "assistant", content: answer, created_at: createdAt, plan: receipt },
      );
      return true;
    },
    conversationId => {
      const detail = [...conversations.values()].find(row => row.thread.conversation_id === conversationId);
      return detail ? campaign.current(detail.thread.brand_id ?? null) : null;
    },
  );

  function command({action,payload}: StudioCommand) {
    if (action === "create_thread") {
      const brandId = typeof payload.brandId === "string" ? payload.brandId : null;
      if (brandId && !profiles.has(brandId)) throw unavailable();
      const thread: StudioThread = { id:id(), conversation_id:id(), brand_id:brandId, title:String(payload.title),
        initial_prompt:String(payload.initialPrompt), topic:payload.topic as StudioThread["topic"],
        mission_id:typeof payload.missionId === "string" ? payload.missionId : null, revision:0, created_at:now() };
      conversations.set(thread.id,{thread,messages:[],sources:[],briefs:[],shares:[]});
      return thread;
    }
    const detail = conversations.get(String(payload.threadId));
    if (!detail || detail.thread.revision !== payload.revision) throw unavailable();
    const thread_id = detail.thread.id;
    if (action === "save_brief") {
      const brief = { id:id(), thread_id, sections:structuredClone(payload.sections as StudioSection[]),
        version:detail.briefs.length+1, created_at:now() };
      detail.briefs.unshift(brief);
      detail.thread.revision++;
      return brief;
    }
    if (action === "add_source") {
      const source = { ...payload, thread_id, id:id(), revoked_at:null, status:"unverified" } as StudioSource;
      detail.sources.unshift(source);
      detail.thread.revision++;
      return source;
    }
    if (action === "revoke_source") {
      const source = detail.sources.find(s => s.id === payload.sourceId);
      if (!source) throw unavailable();
      source.revoked_at = now();
      detail.thread.revision++;
      return source;
    }
    throw unavailable();
  }

  function dispatch(path: string, init: RequestInit) {
    const route = new URL(path, "https://preview.invalid");
    if (route.origin !== "https://preview.invalid") throw unavailable();
    const method = init.method ?? "GET";
    if (method === "GET") {
      switch (route.pathname) {
        case "/me": return { id:"studio-review",display_name:"",level:"L1",xp:800 };
        case "/missions": return { missions:sampleMissions };
        case "/missions/my": return { submissions:sampleWork };
        case "/wallet/points": return {balance:200,available_to:null};
        case "/studio/badges": return {badges:[{id:"first-mission"}]};
        case "/studio/growth-overview": return createSampleGrowthOverview();
        case "/redemption/gifts": return {gifts:[
          {id:"pastry",name:"甜品券 · Dessert voucher",points_cost:150,stock_remaining:2,status:"available"},
          {id:"coffee",name:"咖啡禮券 · Coffee voucher",points_cost:350,stock_remaining:5,status:"available"},
        ]};
        case "/notifications/unread-count": return {count:1};
        case "/notifications": return {unread_count:1,items:[
          {id:"invitation",type:"application_accepted",data:{mission_title:sampleMissions[0].title},read_at:null},
        ]};
        case "/studio/library": {
          const page = Number(route.searchParams.get("page")) || 0;
          const query = (route.searchParams.get("q") ?? "").trim().toLocaleLowerCase();
          const entries = [...conversations.values()].reverse()
            .filter(d => d.thread.brand_id === route.searchParams.get("brand") && d.briefs.length)
            .filter(d => !query || d.thread.title.toLocaleLowerCase().includes(query))
            .map(({thread,briefs})=>({id:thread.id,title:thread.title,version:briefs[0].version,savedAt:briefs[0].created_at}));
          return {entries:entries.slice(page*30,(page+1)*30),nextPage:entries.length>(page+1)*30?page+1:null};
        }
        case "/studio/brands": return { brands:[...profiles.values()] };
        case "/studio/threads": {
          const page = Number(route.searchParams.get("page")) || 0;
          const query = (route.searchParams.get("q") ?? "").trim().toLocaleLowerCase();
          const threads = [...conversations.values()].map(d => d.thread).reverse()
            .filter(thread => thread.brand_id === route.searchParams.get("brand"))
            .filter(thread => !query || thread.title.toLocaleLowerCase().includes(query));
          return {threads:threads.slice(30*page,30*(page+1)),nextPage:threads.length>30*(page+1)?page+1:null};
        }
      }
      if (route.pathname.startsWith("/studio/threads/")) {
        const detail = conversations.get(route.pathname.slice("/studio/threads/".length));
        if (detail) return detail;
      }
    }
    if (method === "PUT" && path === "/studio/brands") {
      const input = JSON.parse(String(init.body)) as StudioBrand;
      const profile = parseBrandProfile(input.profile);
      if (!profile || input.revision !== (profiles.get(input.id)?.revision ?? 0)) throw unavailable();
      const brand = {id:input.id, revision:input.revision+1, profile};
      profiles.set(brand.id,brand);
      return brand;
    }
    if (method === "PUT" && /^\/studio\/threads\/[^/]+\/title$/.test(route.pathname)) {
      const id = route.pathname.slice("/studio/threads/".length, -"/title".length);
      const detail = conversations.get(id);
      if (!detail) throw unavailable();
      const input = JSON.parse(String(init.body)) as { title?: unknown };
      const title = typeof input?.title === "string" ? input.title.trim() : "";
      if (!title || [...title].length > 72) throw unavailable();
      detail.thread = { ...detail.thread, title };
      return { id, title };
    }
    if (method === "POST" && path === "/assistant/draft-edit") {
      const input:DraftRequest=JSON.parse(String(init.body));
      if (!conversations.has(input.threadId)) throw unavailable();
      const suggestion=sampleDraftEdit(input);
      return {suggestion:input.action==="translate" && /Island Coffee/i.test(input.passage) ? input.passage : suggestion};
    }
    if (method === "POST" && path === "/studio/commands") return {result:command(JSON.parse(String(init.body)))};
    throw unavailable();
  }
  return {
    examples: reviewExamples,
    memory,
    plan,
    campaign,
    campaignPlan,
    growthExperiment,
    growthExperimentThread,
    revisionChecklist,
    revisionChecklistThread,
    sponsorKit: true,
    request: async <T>(path: string, init: RequestInit = {}) => structuredClone(dispatch(path,init)) as T,
    reply: async (body, _handlers, reviewStep) => {
      const detail = [...conversations.values()].find(row => row.thread.conversation_id === body.conversation_id);
      if (!detail) throw unavailable();
      if (/^(?:示範中斷回覆|Show a failed reply demo)[.!]?$/i.test(body.message.trim())) {
        if (!failedReplyShown) {
          failedReplyShown = true;
          throw new ApiError(503, "provider_outcome_unknown", "Preview reply interrupted");
        }
        const answer = body.locale === "en"
          ? "Connected again. Your draft is still here, so we can keep going in this conversation."
          : "已重新連線。你的草稿仍然保留，可以繼續這段討論。";
        const created_at = now();
        detail.messages.push(
          {id:id(),role:"user",content:body.message,created_at,reviewStep},
          {id:id(),role:"assistant",content:answer,created_at},
        );
        return {persistence:"saved",answer,conversation_id:body.conversation_id,request_id:body.client_request_id ?? id()};
      }
      const brandId = detail.thread.brand_id ?? null;
      const brand = profiles.get(brandId);
      const activeMemories = memory.activeTexts(brandId);
      const activeCampaign = campaign.current(brandId);
      const savedDirection = campaignPlan.currentDirection(detail.thread.id);
      const activePlan = campaignPlan.current(detail.thread.id);
      const activeExperiment = (await growthExperiment.read(brandId)).active;
      const activeDirection = activeCampaign && savedDirection && activePlan
        && activePlan.id === savedDirection.planId && activePlan.campaignVersion === activeCampaign.contextVersion
        && savedDirection.campaignVersion === activeCampaign.contextVersion ? savedDirection : null;
      const edit = parseEdit(body.message);
      let answer: string;
      if (edit) {
        const source = await resolveEdit(detail.messages, edit);
        const en = body.locale === "en";
        if (source && edit.mode === "regenerate") {
          const prompt = (en ? "Revise the previous reply. Please " : "請調整上一則回覆，") + edit.instruction;
          answer = sampleReply(detail, prompt, brand, en, activeMemories, activeCampaign, activeDirection, activeExperiment);
        } else {
          const short = /short|簡短|精簡/i.test(edit.instruction);
          const replacement = short ? (en ? "What stands out?" : "哪個細節最突出？")
            : (en ? "Which detail caught your eye first?" : "你第一眼留意到咩細節？");
          answer = (source && applyEdit(source,replacement)) || (en ? "Select the passage again." : "請重新選取。");
        }
      } else {
        answer = sampleReply(detail, body.message, brand, body.locale === "en", activeMemories, activeCampaign, activeDirection, activeExperiment);
      }
      const created_at = now();
      detail.messages.push({id:id(),role:"user",content:body.message,created_at,reviewStep},{id:id(),role:"assistant",content:answer,created_at});
      return {persistence:"saved",answer,conversation_id:body.conversation_id,request_id:body.client_request_id ?? id()};
    },
  };
}

// Local examples only. The sample must never fall back to the live editor.
function sampleDraftEdit({passage,action,target,locale}:DraftRequest) {
  const en=locale==="en";
  if(action==="shorten"){
    const first=passage.match(/^.*?[。！？.!?](?=\s|$|[\u3400-\u9fff])/u)?.[0];
    if(first && first.length<passage.length) return first;
    const chars=Array.from(passage);
    return chars.slice(0,Math.max(1,Math.ceil(chars.length*0.6))).join("").trimEnd()+"…";
  }
  if(action==="translate"){
    const samples:Record<string,string>={
      English:"A quiet morning at the café.", "Traditional Chinese":"咖啡店裡寧靜的早晨。", "Simplified Chinese":"咖啡店里宁静的早晨。",
      Cantonese:"咖啡店嘅朝早好寧靜。", Japanese:"カフェで過ごす静かな朝。", Korean:"카페에서 보내는 조용한 아침.",
      Spanish:"Una mañana tranquila en la cafetería.", French:"Une matinée tranquille au café.",
    };
    return samples[target];
  }
  if(action==="tone"){
    const intros:Record<string,string[]>={
      Conversational:["不如一齊睇吓。","Let’s take a look."], Professional:["重點如下。","Here is the key point."],
      Warm:["想和你分享這一刻。","A moment to share with you."], Playful:["猜猜接下來會怎樣？","Guess what comes next?"],
      Confident:["從這裡開始。","Start here."],
    };
    return intros[target][en?1:0]+" "+passage;
  }
  const question=en?"What caught your eye?":"你最留意哪個細節？";
  if(target==="TikTok") return (en?"[Close-up] ":"【近鏡】")+passage+"\n"+question;
  if(target==="Xiaohongshu") return (en?"Weekend notes":"週末筆記")+"\n\n"+passage+"\n#週末";
  if(target==="Instagram") return passage+"\n\n"+question+" ☕";
  return question+"\n"+passage;
}
