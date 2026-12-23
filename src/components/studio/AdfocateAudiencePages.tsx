import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useEffect, useRef } from "react";
import { useI18n } from "@/lib/i18n";
import { getDeviceCategory, trackActivationEvent } from "@/lib/activationAnalytics";
import { LEVELS } from "@/lib/levels";
import { legacyActivationServices, localized } from "@/data/legacyAdfocateContent";
import { REWARD_TIMING } from "@/data/creatorTerms";
import type { StockPhotoId } from "@/data/stockPhotos";
import { EndBand, Faq, Phrases, Points, Steps } from "./SitePieces";
import { StockNote, StockPhoto } from "./StockPhoto";
import { useStudioText } from "./StudioPrimitives";
import { WhatsappLink } from "./WhatsappLink";
import "./adfocate-community.css";

/**
 * Public "For creators" and "For brands" pages on the Adfocate site.
 * Same rules as AdfocateHome: only what the product and team do today. No invented
 * figures, earnings, client names, or features that have not launched.
 */

function Hero({ title, accent, body, photo, children }: { title: string; accent: string; body: string; photo: StockPhotoId; children: React.ReactNode }) {
  const { lang } = useI18n();
  return <section className="ac-hero compact" aria-labelledby="a-page-title">
    <div className="ac-hero-copy">
      <h1 id="a-page-title"><Phrases>{lang === "zh" ? title + accent : `${title} ${accent}`}</Phrases></h1>
      <p>{body}</p>
      <div className="s-row">{children}</div>
    </div>
    <div className="ac-hero-photo"><StockPhoto id={photo} sizes="(max-width: 1023px) 100vw, 560px" eager/><StockNote/></div>
  </section>;
}

export function AdfocateCreatorsPage() {
  const tx = useStudioText();
  const { t, lang, localeReady } = useI18n();
  const signup = { mode: "signup", next: "/creator" } as const;

  // One page view per visit, once the stored language is known; each Join button reports where it was.
  const trackedPageView = useRef(false);
  useEffect(() => {
    if (!localeReady || trackedPageView.current) return;
    trackedPageView.current = true;
    trackActivationEvent("landing_page_viewed", { locale: lang, deviceCategory: getDeviceCategory() });
  }, [lang, localeReady]);
  const trackSignup = (source: "creators_hero" | "creators_footer") => () =>
    trackActivationEvent("signup_started", { locale: lang, deviceCategory: getDeviceCategory(), source });

  const steps = [
    [tx("加入社群", "Join the community"), tx("建立帳戶並選擇內容類別。開始時不用連接社交帳號。", "Create an account and pick your content categories. No social account connection needed to start.")],
    [tx("選擇任務", "Pick a mission"), tx("每個任務都會先列明要求、截止日期、名額及獎勵，合適才參加。", "Every mission shows its requirements, deadline, places and reward up front. Join only what suits you.")],
    [tx("按簡報創作", "Create to the brief"), tx("跟隨品牌簡報創作，在工作室整理拍攝計劃及要提交的內容。", "Follow the brand brief, and plan your shoot and submission in the studio.")],
    [tx("提交，人工審核", "Submit for human review"), tx("香港團隊會逐份覆核。需要修改時，會告訴你要改甚麼。", "Our Hong Kong team reviews every submission. If something needs to change, you are told what.")],
    [tx(`核實後 ${REWARD_TIMING.zh}發放獎勵`, `Rewards ${REWARD_TIMING.en}`), tx("作品通過審核及核實後開始計算；獎勵及經驗值會記錄到你的帳戶。", "Counted from when your work is approved and verified. Rewards and XP are recorded to your account.")],
  ] as const;

  const commitments = [
    [tx("先看清楚，再參加", "See it all before you join"), tx("要求、時間及獎勵在參加前已列明。", "Requirements, timing and reward are listed before you join.")],
    [tx("每份作品由人審核", "Every submission reviewed by a person"), tx("審批決定由香港團隊作出，不是自動評分。", "Our Hong Kong team makes the decision, not an automatic score.")],
    [tx("由你決定分享甚麼", "You decide what to share"), tx("不用先連接社交帳號；需要升級時才驗證帳號。", "No account connection to start; you verify a handle only when you want to level up.")],
    [tx("沒有壓力設計", "No pressure mechanics"), tx("沒有連續登入懲罰，沒有付費抽寶箱。", "No streak penalties and no paid loot boxes.")],
    [tx("清楚標示合作", "Clear disclosure"), tx("付費合作內容須標示 #ad 或「廣告」，保障你和你的受眾。", "Paid partnerships are labelled #ad or 廣告, which protects you and your audience.")],
    [tx("資料不會被共用", "Your data stays here"), tx("你的資料不會自動與 FIMMICK 集團其他業務共用。", "Your data is not automatically shared with other FIMMICK businesses.")],
  ] as const;

  const faq = [
    [tx("我需要很多追蹤者嗎？", "Do I need a lot of followers?"), tx("不需要。新加入的創作者可以參加開放給 L0 及 L1 的任務。我們配對創作者時，先看受眾是否契合，而不是粉絲數字。", "No. New creators can join missions open to L0 and L1. We match creators by audience fit, not follower count.")],
    [tx("我如何升級？", "How do I level up?"), tx("任務通過審核後會獲得經驗值。累積足夠經驗值即可升級；由 L2 開始，你亦需要驗證一個社交帳號。", "You earn XP when your work is approved. Enough XP moves you up a level; from L2 you also need a verified social handle.")],
    [tx("獎勵是甚麼？甚麼時候收到？", "What are the rewards, and when do I get them?"), tx(`每個任務會列明獎勵，可以是積分，部分任務另設現金酬勞。獎勵會在作品通過審核及核實後 ${REWARD_TIMING.zh}發放，積分可在獎賞頁兌換。`, `Each mission states its reward: points, and for some missions a cash fee. Rewards arrive ${REWARD_TIMING.en} of your work being approved and verified, and points can be redeemed on the rewards page.`)],
    [tx("如果作品未獲通過怎麼辦？", "What if my work isn't approved?"), tx("審核員會說明原因。如任務容許修改，你可以按意見修改後再提交。", "The reviewer explains why. If the mission allows revisions, you can update your work and resubmit.")],
    [tx("為甚麼要驗證社交帳號？", "Why verify a social handle?"), tx("驗證證明帳號屬於你，讓品牌可以放心合作。未驗證的帳號最高停留在 L1。", "It proves the account is yours, so brands can work with you confidently. Unverified accounts stay at L1 at most.")],
    [tx("加入要付費或簽長約嗎？", "Is there a fee or a long contract?"), tx("不需要。加入不收費用，亦沒有長期合約。每個任務的條款會在參加前列明。", "No joining fee and no long-term contract. Each mission's terms are shown before you join.")],
  ] as const;

  return <div className="a-home">
    <Hero photo="harbourfront" title={tx("把真實體驗，", "Turn real experiences")} accent={tx("變成有紀錄的創作成果。", "into a verified creator record.")}
      body={tx("在 KOCmax 工作室接品牌任務、按簡報創作、由香港團隊審核。每份通過核實的作品，都會累積成你的等級及合作紀錄。", "Take on brand missions in the KOCmax studio, create to a clear brief and get reviewed by our Hong Kong team. Every verified piece of work builds your level and your collaboration record.")}>
      <Link className="s-btn s-primary" to="/creator/login" search={signup} onClick={trackSignup("creators_hero")}>{tx("加入創作者社群", "Join the community")}<ArrowRight size={17} aria-hidden/></Link>
      <Link className="s-btn" to="/login">{tx("登入", "Sign in")}</Link>
    </Hero>

    <section className="a-section" aria-labelledby="a-c-flow">
      <div className="a-wrap">
        <h2 id="a-c-flow" className="a-title"><Phrases>{tx("由加入到收到獎勵，五個步驟", "From joining to your first reward, in five steps")}</Phrases></h2>
        <Steps items={steps}/>
      </div>
    </section>

    <section className="a-section gray" aria-labelledby="a-c-levels">
      <div className="a-wrap ac-grow">
        <div>
          <h2 id="a-c-levels" className="a-title"><Phrases>{tx("L0 至 L6：用已核實的作品升級", "L0 to L6: level up with verified work")}</Phrases></h2>
          <p className="a-lede">{tx("等級反映你已通過審核的作品。品牌可為任務及學院課程設定等級要求，等級越高，可參加的任務越多。", "Your level reflects your approved work. Brands can set a level requirement on missions and Academy lessons, so higher levels open more of them.")}</p>
          <ul className="a-list">
            <li>{tx("經驗值來自通過審核的任務。", "XP comes from approved missions.")}</li>
            <li>{tx("未驗證社交帳號時，最高為 L1。", "Without a verified social handle, you stay at L1 at most.")}</li>
            <li>{tx("L2 或以上的任務，需要足夠經驗值及已驗證的社交帳號。", "Missions at L2 and above need both enough XP and a verified social handle.")}</li>
          </ul>
        </div>
        <ol className="ac-levels">
          {LEVELS.map(level => <li key={level.id}><strong>{level.id}</strong><span>{t(level.labelKey)}</span><small>{level.xpRequired.toLocaleString("en")} XP</small></li>)}
        </ol>
      </div>
    </section>

    <section className="a-section" aria-labelledby="a-c-promise">
      <div className="a-wrap">
        <h2 id="a-c-promise" className="a-title"><Phrases>{tx("公平、清楚、由你作主", "Fair, clear and on your terms")}</Phrases></h2>
        <Points items={commitments}/>
      </div>
    </section>

    <section className="a-section gray" aria-labelledby="a-c-academy">
      <div className="a-wrap ac-grow">
        <StockPhoto id="cafe-phone" className="ac-photo" focus="50% 8%" sizes="(max-width: 1023px) 100vw, 520px"/>
        <div>
          <h2 id="a-c-academy" className="a-title"><Phrases>{tx("邊做任務，邊學好內容", "Learn while you create")}</Phrases></h2>
          <p className="a-lede">{tx("加入後可在工作室的學院閱讀課程，涵蓋拍攝、文案、披露及與品牌合作的基本功。部分課程按等級開放。", "Once you join, the studio's Academy has lessons on shooting, captions, disclosure and working with brands. Some lessons open at higher levels.")}</p>
          <dl className="ac-lines">
            <div><dt>{tx("按簡報創作", "Working to a brief")}</dt><dd>{tx("看懂品牌要求，交出合適內容。", "Read a brand's requirements and deliver what fits.")}</dd></div>
            <div><dt>{tx("合規披露", "Disclosure")}</dt><dd>{tx("何時及如何標示合作內容。", "When and how to label partnership content.")}</dd></div>
            <div><dt>{tx("內容基本功", "Content basics")}</dt><dd>{tx("拍攝、剪接及文案技巧。", "Shooting, editing and caption skills.")}</dd></div>
          </dl>
        </div>
      </div>
    </section>

    <Faq id="a-c-faq" title={tx("開始之前，你可能想知道", "Before you start")} items={faq}/>

    <EndBand id="a-c-join" title={tx("由第一個任務開始", "Start with your first mission")}>
      <Link className="s-btn s-primary" to="/creator/login" search={signup} onClick={trackSignup("creators_footer")}>{tx("加入創作者社群", "Join the community")}<ArrowRight size={17} aria-hidden/></Link>
      <WhatsappLink topic="creator"/>
    </EndBand>
  </div>;
}

/** Old adfocate.com services that the team runs today. */
const BRAND_SERVICE_IDS = ["kol-influencer", "reels-content", "koc-strategy", "instagram-social", "event-coverage", "always-on-pool"];

export function AdfocateBrandsPage() {
  const tx = useStudioText();
  const { lang } = useI18n();
  const services = BRAND_SERVICE_IDS.map(id => legacyActivationServices.find(s => s.id === id)).filter(s => s != null);

  const creatorTypes = [
    [tx("KOL 及網紅", "KOLs and influencers"), tx("建立知名度及新品上市聲量。", "Awareness and launch moments.")],
    [tx("微型及 Nano 創作者", "Micro and nano creators"), tx("垂直領域受眾，互動較緊密。", "Niche audiences and closer engagement.")],
    [tx("KOC", "KOCs"), tx("真實用家的試用及評價。", "Real customers trying and reviewing your product.")],
    [tx("短片創作者", "Short-form creators"), tx("Reels、Shorts 等短片內容。", "Reels, Shorts and other short video.")],
    [tx("專業創作者", "Expert creators"), tx("具專業背景的類別意見領袖。", "Category voices with professional credentials.")],
    [tx("社群倡導者", "Community advocates"), tx("長期在社群為品牌發聲。", "A long-term brand voice in their community.")],
  ] as const;

  const compare = [
    [tx("按粉絲數字揀人", "Choosing creators by follower count"), tx("先看受眾契合度、類別可信度、內容質素及過往紀錄。", "We look at audience fit, category credibility, content quality and track record first.")],
    [tx("難以同時管理大量 KOC", "Too many KOCs to manage by hand"), tx("用 KOCmax 任務統一招募、簡報、收稿及審核。", "KOCmax missions handle recruiting, briefing, submissions and review in one place.")],
    [tx("審批來回混亂", "Messy content approval"), tx("內容在發佈前經香港團隊質檢，並由你的團隊批核。", "Content is checked by our Hong Kong team and approved by your team before it goes live.")],
    [tx("不確定帖文是否真的發佈", "Not sure posts actually went live"), tx("創作者須提交發佈證明，由團隊逐一核對。", "Creators submit proof of publication, and our team checks each one.")],
    [tx("帳號真偽難以確認", "Hard to know accounts are genuine"), tx("L2 或以上的任務只開放給已驗證社交帳號的創作者。", "Missions at L2 and above are open only to creators with a verified social handle.")],
  ] as const;

  const steps = [
    [tx("了解目標", "Agree the goal"), tx("與你確認目標、受眾、平台、時間及預算。", "We agree your goal, audience, platforms, timing and budget with you.")],
    [tx("配對創作者", "Match creators"), tx("按受眾契合度提出創作者名單，由你批核。", "We propose a shortlist matched by audience fit, for your approval.")],
    [tx("簡報及製作", "Brief and produce"), tx("向創作者發出清晰簡報；香港團隊為內容做質檢。", "Creators get a clear brief; our Hong Kong team quality-checks their work.")],
    [tx("你的團隊批核", "Your team approves"), tx("內容經你批核後才發佈，付費合作須清楚披露。", "Nothing is published before your approval, and paid partnerships are clearly disclosed.")],
    [tx("核實及交接", "Verify and hand over"), tx("核對發佈證明，交付授權素材及活動總結。", "We check proof of publication and hand over licensed assets and a campaign summary.")],
  ] as const;

  const faq = [
    [tx("你們保證觸及或銷售成效嗎？", "Do you guarantee reach or sales?"), tx("不會。我們承諾的是清楚的流程、人工審核及可核實的紀錄，不會保證觸及或投資回報。", "No. We commit to a clear process, human review and verifiable records, not guaranteed reach or ROI.")],
    [tx("我們可以先批核創作者及內容嗎？", "Can we approve creators and content first?"), tx("可以。創作者名單及內容都會先經你的團隊批核。", "Yes. Your team approves the creator shortlist and the content before anything is published.")],
    [tx("內容的使用權如何處理？", "How are content rights handled?"), tx("授權範圍在合作前講明，交付時附上授權文件，方便你與媒體夥伴使用。", "Usage rights are agreed up front and delivered with the assets, ready for you and your media partners.")],
    [tx("你們如何確認帖文已發佈？", "How do you confirm posts went live?"), tx("創作者須提交發佈證明，由團隊逐一核對後才確認完成。", "Creators submit proof of publication, and our team checks each one before marking it complete.")],
    [tx("我們的資料會被如何使用？", "How is our data used?"), tx("只用於你的活動，不會自動與 FIMMICK 集團其他業務共用。", "Only for your campaign. It is not automatically shared with other FIMMICK businesses.")],
  ] as const;

  return <div className="a-home">
    <Hero photo="skincare-camera" title={tx("在香港找對的創作者，", "The right creators in Hong Kong,")} accent={tx("每一步都由人把關。", "with people checking every step.")}
      body={tx("Adfocate 按受眾契合度為品牌配對 KOL、KOC 及創作者，提供清晰簡報、製作質檢、你的團隊批核，以及可核實的發佈紀錄。", "Adfocate matches brands with KOLs, KOCs and creators by audience fit, with clear briefs, production QA, approval by your team and verifiable publication records.")}>
      <Link className="s-btn s-primary" to="/contact">{tx("與我們商討合作", "Talk to our team")}<ArrowRight size={17} aria-hidden/></Link>
      <Link className="s-btn" to="/brand">{tx("品牌工作區", "Brand workspace")}</Link>
    </Hero>

    <section className="a-section" aria-labelledby="a-b-services">
      <div className="a-wrap">
        <h2 id="a-b-services" className="a-title"><Phrases>{tx("由一次新品上市，到長期創作者社群", "From a single launch to a long-term creator community")}</Phrases></h2>
        <div className="ac-points">{services.map(s => <article key={s.id}>
          <h3>{localized(s.title, lang)}</h3>
          <p>{localized(s.summary, lang)}</p>
          <ul>{s.outcomes.map(o => <li key={o.en}>{localized(o, lang)}</li>)}</ul>
        </article>)}</div>
      </div>
    </section>

    <section className="a-section gray" aria-labelledby="a-b-types">
      <div className="a-wrap">
        <h2 id="a-b-types" className="a-title">{tx("按目標選擇合適的創作者組合", "The right creator mix for your goal")}</h2>
        <Points items={creatorTypes}/>
      </div>
    </section>

    <section className="a-section" aria-labelledby="a-b-compare">
      <div className="a-wrap">
        <h2 id="a-b-compare" className="a-title"><Phrases>{tx("創作者合作的常見難題，我們這樣處理", "How we handle the usual creator campaign problems")}</Phrases></h2>
        <dl className="ac-lines wide">{compare.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </div>
    </section>

    <section className="a-section gray" aria-labelledby="a-b-process">
      <div className="a-wrap">
        <h2 id="a-b-process" className="a-title"><Phrases>{tx("五個步驟，每一步都有人負責", "Five steps, each with a person accountable")}</Phrases></h2>
        <Steps items={steps}/>
      </div>
    </section>

    <Faq id="a-b-faq" title={tx("開始之前，你可能想知道", "Before you start")} items={faq}/>

    <EndBand id="a-b-talk" title={tx("告訴我們你的目標", "Tell us what you want to achieve")}>
      <Link className="s-btn s-primary" to="/contact">{tx("與我們商討合作", "Talk to our team")}<ArrowRight size={17} aria-hidden/></Link>
      <WhatsappLink topic="brand"/>
    </EndBand>
  </div>;
}
