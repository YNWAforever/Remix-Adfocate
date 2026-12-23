import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { communityIdeas } from "@/data/communityIdeas";
import { credentialCases } from "@/data/credentialCases";
import { REWARD_TIMING } from "@/data/creatorTerms";
import { localized } from "@/data/legacyAdfocateContent";
import { useI18n } from "@/lib/i18n";
import { LEVELS } from "@/lib/levels";
import { PeopleHero } from "./IdeaFinder";
import { Phrases } from "./SitePieces";
import { StockNote, StockPhoto } from "./StockPhoto";
import { useStudioText } from "./StudioPrimitives";
import { WhatsappLink } from "./WhatsappLink";
import "./adfocate-community.css";

const SIGNUP = { mode: "signup", next: "/creator" } as const;
const THREADS_IDEA = communityIdeas.find(idea => idea.format === "Threads")!;

/**
 * Adfocate home: the creator community first, the trust record right behind it.
 * Copy follows Brand Guideline v1.5: no guaranteed reach/ROI, no unsourced figures, no client or
 * creator names, KOCmax subordinate to Adfocate. Nothing here may stand in for a real creator:
 * no personas, handles, quotes, follower counts or sample posts presented as real. Photos are
 * anonymous illustrations and stay labelled as such (src/data/stockPhotos.ts).
 */
export function AdfocateHome() {
  const tx = useStudioText();
  const { t, lang } = useI18n();
  const trust = [
    [tx("合作披露", "Disclosure"), tx("付費或獲贈產品的帖文，一律標示 #ad 或「廣告」。", "Paid and gifted posts are labelled #ad or 廣告.")],
    [tx("授權清晰", "Licensing"), tx("素材的使用範圍在合作前講明，交付時附上授權文件。", "Usage rights are agreed up front and delivered with the assets.")],
    [tx("人工審核", "Human review"), tx("每份作品由香港團隊覆核；需要修改時，會說明原因。", "Our Hong Kong team reviews every submission and gives reasons when something needs to change.")],
    [tx("發佈證明", "Proof of publication"), tx("創作者提交發佈證明，團隊逐一核對。", "Creators submit proof that posts went live, and our team checks each one.")],
    [tx("資料隔離", "Data isolation"), tx("創作者、受眾及 CRM 資料不會自動與 FIMMICK 集團其他業務共用，並與 AI Creator Studio 嚴格隔離。", "Creator, audience and CRM data is not automatically shared across FIMMICK, and stays strictly isolated from its AI Creator Studio.")],
  ] as const;

  return <div className="a-home">
    <PeopleHero>
      <h1 id="a-hero-title">{tx("下一條片，", "What will you")}<br/>{tx("拍甚麼？", "make next?")}</h1>
      <p>{tx("Adfocate 連繫香港創作者與品牌，一起在 YouTube、Instagram 及 Threads 創作。我們重視受眾契合度，先於粉絲數字。", "Adfocate brings Hong Kong creators and brands together on YouTube, Instagram and Threads. We look for fit over followers.")}</p>
      <div className="s-row">
        <Link className="s-btn s-primary" to="/creator/login" search={SIGNUP}>{tx("加入創作者社群", "Join the community")}<ArrowRight size={17} aria-hidden/></Link>
        <Link className="s-btn" to="/brands">{tx("我是品牌", "I’m a brand")}</Link>
      </div>
    </PeopleHero>

    <section className="ac-facts" aria-label={tx("創作者最想知道的事", "What creators ask first")}>
      <div><h2>{tx("沒有粉絲門檻", "No follower minimum")}</h2><p>{tx("粉絲多少都可以加入，由 L0 及 L1 任務開始。", "Join with any following and start with L0 and L1 missions.")}</p></div>
      <div><h2>{tx(`${REWARD_TIMING.zh}發放獎勵`, `Rewards ${REWARD_TIMING.en}`)}</h2><p>{tx("由作品通過審核及核實起計。", "Counted from when your work is approved and verified.")}</p></div>
      <div><h2>{tx("有問題，直接問", "Questions? Just ask")}</h2><p>{tx("香港團隊會回覆你。", "Our Hong Kong team will get back to you.")}</p>
        <WhatsappLink topic="creator" className="ac-text-link"/><Link to="/contact" search={{ topic: "creator" }} className="ac-text-link">{tx("聯絡我們", "Contact us")}<ArrowRight size={16} aria-hidden/></Link>
      </div>
    </section>

    <section className="a-section" aria-labelledby="a-formats">
      <div className="a-wrap">
        <h2 id="a-formats" className="a-title"><Phrases>{tx("為觀看、滑動和回覆而創作", "Made for how people watch, scroll and reply")}</Phrases></h2>
        <div className="ac-formats">
          <article>
            <div className="ac-frame video" aria-hidden><StockPhoto id="street" focus="50% 1%" sizes="(max-width: 767px) 100vw, 560px"/></div>
            <h3>YouTube</h3><p>{tx("Shorts 與長片合作，交付可直接用作廣告的成片。", "Shorts and long-form, delivered ad-ready.")}</p>
          </article>
          <article>
            <div className="ac-frame reel" aria-hidden><StockPhoto id="home-filming" sizes="260px"/></div>
            <h3>Instagram</h3><p>{tx("Reels 與 Feed，由策劃到製作。", "Reels and Feed, planned and produced.")}</p>
          </article>
          <article>
            <div className="ac-frame post" aria-hidden><p>{localized(THREADS_IDEA.title, lang)}</p><StockPhoto id="cafe-phone" focus="50% 88%" sizes="260px"/></div>
            <h3>Threads</h3><p>{tx("快速、對話式的內容，同樣由人把關。", "Fast and conversational, still checked by a person.")}</p>
          </article>
        </div>
      </div>
    </section>

    <section className="a-section gray" aria-labelledby="a-levels">
      <div className="a-wrap ac-grow">
        <StockPhoto id="sofa-notes" className="ac-photo" focus="42% 3%" sizes="(max-width: 1023px) 100vw, 460px"/>
        <div>
          <h2 id="a-levels" className="a-title"><Phrases>{tx("每個人都由 L0 開始", "Everyone starts at L0")}</Phrases></h2>
          <p className="a-lede">{tx("KOCmax 是 Adfocate 的創作者網絡。你先看清楚任務的要求、截止日期、名額及獎勵，再決定是否參加。作品通過審核會增加經驗值，累積足夠便會升級；由 L2 開始，亦要驗證一個社交帳號。", "KOCmax is Adfocate’s creator network. You see a mission’s requirements, deadline, places and reward before you join. Approved work earns XP, and enough XP moves you up. From L2 you also verify one social account.")}</p>
          <ol className="ac-levels">
            {LEVELS.map(level => <li key={level.id}><strong>{level.id}</strong><span>{t(level.labelKey)}</span><small>{level.xpRequired.toLocaleString("en")} XP</small></li>)}
          </ol>
          <Link className="s-btn" to="/creators" hash="a-c-levels">{tx("了解升級方法", "How levels work")}<ArrowRight size={17} aria-hidden/></Link>
        </div>
      </div>
    </section>

    <section className="a-section" aria-labelledby="a-trust">
      <div className="a-wrap ac-trust">
        <div className="ac-trust-lead">
          <div>
          <h2 id="a-trust" className="a-title"><Phrases>{tx("一起創作，由人把關", "Made together, checked by people")}</Phrases></h2>
          <p className="a-lede">{tx("創作者用自己的語氣拍攝，香港團隊核對內容、事實及披露。要求先交草稿的任務，獲批後才會發佈。我們不保證觸及或投資回報。", "Creators film in their own voice, and our Hong Kong team checks the content, the facts and the disclosure. When a mission asks for a draft first, it goes live only after approval. We do not guarantee reach or ROI.")}</p>
          </div>
          <blockquote className="ac-line">{tx("AI 負責準備，決定權在您的團隊。", "AI prepares the work, your people decide.")}</blockquote>
        </div>
        <dl className="ac-lines">{trust.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </div>
    </section>

    <section className="a-section gray" aria-labelledby="a-work">
      <div className="a-wrap">
        <div>
          <h2 id="a-work" className="a-title"><Phrases>{tx("我們為品牌做過的合作", "What we’ve run for brands")}</Phrases></h2>
          <p className="a-lede">{tx("未經客戶授權，我們不會公開品牌名稱。", "We don’t name clients without their permission.")}</p>
        </div>
        <CaseList/>
        <ul className="ac-scope" aria-label={tx("服務範圍", "What we do")}>
          <li><strong>{tx("KOL 營銷", "KOL marketing")}</strong>Instagram, Facebook, YouTube</li>
          <li><strong>{tx("KOC 營銷", "KOC marketing")}</strong>Threads</li>
          <li><strong>{tx("廣告策略", "Advertising strategy")}</strong>{tx("及成效監察", "and performance monitoring")}</li>
        </ul>
      </div>
    </section>

    <section className="a-section" aria-label={tx("開始合作", "Get started")}>
      <div className="a-wrap ac-doors">
        <div className="photo">
          <div>
            <h2>{tx("有想拍的內容？", "Ready to make something?")}</h2>
            <p>{tx("選好你的內容類別，由第一個任務開始。不用先連接社交帳號。", "Pick your categories and start with one mission. No social account connection needed.")}</p>
            <Link className="s-btn s-primary" to="/creator/login" search={SIGNUP}>{tx("加入 KOCmax", "Join KOCmax")}<ArrowRight size={17} aria-hidden/></Link>
          </div>
          <StockPhoto id="desk-earbuds" focus="50% 6%" sizes="(max-width: 767px) 100vw, 340px"/>
        </div>
        <div>
          <h2>{tx("正在籌備創作者活動？", "Planning a creator campaign?")}</h2>
          <p>{tx("告訴我們類別、平台及時間，我們會提出創作者名單。", "Tell us the category, channels and timing, and we’ll propose a shortlist.")}</p>
          <div className="s-row"><Link className="s-btn" to="/contact">{tx("與我們商討合作", "Talk to our team")}<ArrowRight size={17} aria-hidden/></Link><WhatsappLink topic="brand"/></div>
        </div>
      </div>
      <div className="a-wrap"><StockNote/></div>
    </section>
  </div>;
}

/** Past work, clients unnamed. Shared by the home page and /stories. */
export function CaseList() {
  const { lang } = useI18n();
  return <ul className="ac-cases">{credentialCases.map(item => <li key={item.id}>
    <h3>{localized(item.client, lang)}</h3><p>{localized(item.work, lang)}</p>
  </li>)}</ul>;
}

const FOOTER_LINKS = [
  [["社群", "Community"], [["/community", "拍攝點子", "Idea board"], ["/creators", "創作者", "For creators"], ["/playbooks", "行業打法", "Playbooks"]]],
  [["品牌", "Brands"], [["/brands", "品牌合作", "For brands"], ["/packages", "活動套餐", "Packages"], ["/stories", "過往合作", "Our work"]]],
  [["登入", "Sign in"], [["/login", "創作者", "Creators"], ["/brand", "品牌工作區", "Brand workspace"], ["/admin", "營運入口", "Staff"]]],
] as const;

/** Mode B close + company information (Brand Guideline v1.5 p.28). */
export function AdfocateFooter() {
  const tx = useStudioText();
  return <footer className="a-close" aria-label={tx("聯絡及公司資料", "Contact and company information")}>
    <div className="a-wrap">
      <div className="ac-foot">
        <div className="ac-foot-brand">
          <img src="/brand/adfocate-logo-white.png" alt="Adfocate" width={180} height={46} style={{ width: 180, height: "auto" }}/>
          <strong>A FIMMICK Company</strong>
          <p>{tx("Adfocate 是 FIMMICK 旗下品牌。FIMMICK 是企業級 AI 產品與平台公司，旗下姊妹品牌包括 Kinnso、50 Add Oil、Eldage 及 FIMMICK CRM。", "Adfocate is part of FIMMICK, an enterprise AI product-and-platform company. FIMMICK’s sister brands include Kinnso, 50 Add Oil, Eldage and FIMMICK CRM.")}</p>
        </div>
        <nav className="ac-foot-links" aria-label={tx("頁尾連結", "Footer links")}>
          {FOOTER_LINKS.map(([[zh, en], links]) => <div key={en}><strong>{tx(zh, en)}</strong>
            {links.map(([to, linkZh, linkEn]) => <Link key={to} to={to}>{tx(linkZh, linkEn)}</Link>)}
          </div>)}
        </nav>
      </div>
      <div className="a-contact ac-foot">
        <div><strong>{tx("香港辦公室", "Hong Kong office")}</strong>{tx("香港鰂魚涌英皇道979號太古坊多盛大廈3樓 BLUEPRINT 0352-0353室", "Room 0352-0353, BLUEPRINT, 3/F Dorset House Taikoo Place, 979 King's Road, Quarry Bay, Hong Kong")}</div>
        <div><strong>{tx("聯絡", "Contact")}</strong><a href="mailto:business@adfocate.com">business@adfocate.com</a><br/><a href="tel:+85236225388">+852 3622 5388</a><WhatsappLink topic="brand" className="ac-foot-whatsapp" showNumber/></div>
      </div>
      <div className="a-legal">
        <span>© 2026 Fimmick Limited</span>
        <nav aria-label={tx("法律文件", "Legal")}><Link to="/legal/terms">{tx("服務條款", "Terms")}</Link><Link to="/legal/privacy">{tx("私隱政策", "Privacy")}</Link></nav>
      </div>
    </div>
  </footer>;
}
