import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useStudioText } from "./StudioPrimitives";

/**
 * Adfocate company home (replaces www.adfocate.com).
 * Copy follows the Adfocate Website Mockup and Brand Guideline v1.5:
 * no guaranteed reach/ROI, no unsourced figures, no client names or logos,
 * Hong Kong as the operating base, KOCmax subordinate to Adfocate.
 */
export function AdfocateHome() {
  const tx = useStudioText();
  const services = [
    ["01", "YouTube", tx("Shorts 與長片", "Shorts and long-form"), tx("Shorts 與長片創作者合作，交付廣告就緒成片、必要披露及授權文件。", "Shorts and long-form creator campaigns, delivered ad-ready with required disclosures and licensing.")],
    ["02", "Instagram", tx("短片與 Feed", "Reels and Feed"), tx("短片與 Feed 創作者內容策劃與製作，強調品牌安全與清晰授權。", "Reels and Feed content, planned and produced with clear licensing and brand safety.")],
    ["03", "Threads", tx("對話式內容", "Conversational"), tx("適合需要快速、對話式內容的品牌檔期，仍保留人工把關與品牌審批。", "Fast, conversational brand moments, with human QA and formal approval before publishing.")],
    ["04", "KOCmax", tx("大規模 KOC", "KOC at scale"), tx("Adfocate 使用 KOCmax 管理大規模 KOC 合作：配對、簡報、製作、質檢及成效分析。", "Adfocate uses KOCmax to run larger KOC campaigns: matching, briefing, production, quality checks and reporting.")],
  ] as const;
  const steps = [
    [tx("創作者配對", "Creator matching"), tx("按受眾契合度為先，為品牌配對合適創作者。", "We match creators by audience fit before follower counts."), tx("香港團隊", "Hong Kong team")],
    [tx("創意簡報", "Creative brief"), tx("向創作者提供清晰的創意簡報與品牌要求。", "Creators receive a clear brief and brand requirements."), tx("香港團隊", "Hong Kong team")],
    [tx("製作質檢", "Production QA"), tx("創作者製作內容，香港團隊進行製作質檢。", "Creators produce; our Hong Kong team runs quality checks."), tx("香港團隊", "Hong Kong team")],
    [tx("授權交接", "Licensed handover"), tx("向品牌與原有媒體夥伴交付授權素材，即收即用。", "Licensed assets are handed to the brand and its media partners, ready to use."), "Adfocate"],
  ] as const;
  const trust = [
    [tx("廣告披露", "Ad disclosure"), tx("付費合作內容須清楚標示 #ad 或「廣告」。", "Paid partnerships are clearly labelled #ad or 「廣告」.")],
    [tx("授權交接", "Licensing"), tx("從製作質檢到授權交接的完整流程，交付即收即用的授權素材。", "A complete flow from production QA to licensed handover, with ready-to-use assets.")],
    [tx("品牌安全", "Brand safety"), tx("內容策劃與製作強調品牌安全、授權清晰與可核實的合作紀錄。", "Planning and production put brand safety, clear rights and verifiable records first.")],
    [tx("PDPO 資料隔離", "PDPO data isolation"), tx("同屬 FIMMICK 生態圈，並不表示可自動共用創作者資料、受眾數據或 CRM 紀錄。Adfocate 及 KOCmax 與 FIMMICK 旗下 AI Creator Studio 保持業務與資料嚴格隔離。", "Belonging to the FIMMICK ecosystem does not mean automatic sharing of creator, audience or CRM data. Adfocate and KOCmax stay strictly isolated from FIMMICK’s AI Creator Studio.")],
  ] as const;
  const verify = [
    [tx("創作者帳號", "Creator accounts"), tx("L2 或以上的任務，只開放給已驗證社交帳號的創作者。", "Missions at L2 and above are open only to creators with a verified social handle.")],
    [tx("每份作品", "Every submission"), tx("由香港團隊人工審核，需要修改時會說明原因。", "Reviewed by our Hong Kong team, with reasons given when changes are needed.")],
    [tx("發布證明", "Proof of publication"), tx("創作者須提交發布證明，團隊逐一核對。", "Creators submit proof that posts went live, and our team checks each one.")],
    [tx("獎勵記錄", "Rewards"), tx("作品通過審核及核實後，獎勵才會記錄。", "Rewards are recorded only after work is approved and verified.")],
  ] as const;

  return <div className="a-home">
    <section className="a-hero" aria-labelledby="a-hero-title">
      <span className="a-disc" aria-hidden/><span className="a-ring" aria-hidden/>
      <div className="a-wrap">
        <span className="a-hero-rule" aria-hidden/>
        <h1 id="a-hero-title">{tx("香港創作者及 KOL 營銷，", "Hong Kong creator and KOL marketing,")}<br/><em>{tx("受眾契合度先於粉絲數字。", "fit over followers.")}</em></h1>
        <p>{tx("Adfocate 是 FIMMICK 集團旗下的香港創作者及 KOL 營銷品牌。我們以可管理的工作流程與可核實的成效，協助品牌在香港推進 YouTube、Instagram 與 Threads 創作者合作。", "Adfocate is the Hong Kong creator and KOL marketing brand of the FIMMICK group. We help brands run compliant, measurable creator campaigns on YouTube, Instagram and Threads.")}</p>
        <div className="s-row">
          <Link className="s-btn s-primary" to="/contact">{tx("與我們商討合作", "Talk to our team")}<ArrowRight size={17} aria-hidden/></Link>
          <Link className="s-btn" to="/creators">{tx("我是創作者", "I’m a creator")}</Link>
        </div>
        <span className="a-meta">A FIMMICK Company · FIMMICK 集團旗下</span>
      </div>
    </section>

    <section className="a-section" aria-labelledby="a-services">
      <div className="a-wrap">
        <span className="a-kicker">{tx("核心服務", "Core services")}</span>
        <h2 id="a-services" className="a-title">{tx("YouTube、Instagram、Threads 與 KOCmax", "YouTube, Instagram, Threads and KOCmax")}</h2>
        <p className="a-lede">{tx("香港團隊負責創作者配對、簡報、製作質檢，並向品牌與媒體夥伴交付授權素材。", "Our Hong Kong team matches creators, briefs them, reviews their work and delivers licensed assets to your brand and media partners.")}</p>
        <div className="a-cards">{services.map(([n, name, sub, body]) => <article key={n} className={`a-card${n === "04" ? " green" : ""}`}><span className="a-num" aria-hidden>{n}</span><h3>{name}</h3><span className="a-sub">{sub}</span><p>{body}</p></article>)}</div>
      </div>
    </section>

    <section className="a-section gray" aria-labelledby="a-process">
      <div className="a-wrap">
        <span className="a-kicker">{tx("合作流程", "How we work")}</span>
        <h2 id="a-process" className="a-title">{tx("從創作者配對到授權交接", "From creator matching to licensed handover")}</h2>
        <ol className="a-steps">{steps.map(([title, body, owner], i) => <li key={title} className={`a-step${i === steps.length - 1 ? " last" : ""}`}><span className="a-num" aria-hidden>{String(i + 1).padStart(2, "0")}</span><div><h3>{title}</h3><p>{body}</p></div><span className="a-owner">{owner}</span></li>)}</ol>
      </div>
    </section>

    <section className="a-section" aria-labelledby="a-hitl">
      <div className="a-wrap a-hitl">
        <div>
          <span className="a-kicker green">{tx("人機共治", "Human-in-the-loop")}</span>
          <h2 id="a-hitl" className="a-title">{tx("AI 輔助，人工審批", "AI assists. People approve.")}</h2>
          <ul className="a-list">
            <li>{tx("AI 輔助篩選、整理與草稿。", "AI helps screen, organise and draft.")}</li>
            <li>{tx("人選、內容、發布、報價與合作承諾，一律由香港團隊覆核，並由負責人作最終批核。", "Creator selection, content, publishing, quotes and commitments are reviewed by our Hong Kong team and approved by the responsible lead.")}</li>
            <li>{tx("我們不承諾全自動發布，也不保證觸及或投資回報。", "We never promise fully automated publishing, and we do not guarantee reach or ROI.")}</li>
          </ul>
        </div>
        <blockquote className="a-quote">AI prepares the work, your people decide.<span>AI 負責準備，決定權在您的團隊。</span></blockquote>
      </div>
    </section>

    <section className="a-section gray" aria-labelledby="a-trust">
      <div className="a-wrap">
        <span className="a-kicker">{tx("信任與合規", "Trust and compliance")}</span>
        <h2 id="a-trust" className="a-title">{tx("披露、授權、品牌安全與資料隔離", "Disclosure, licensing, brand safety and data isolation")}</h2>
        <table className="a-table"><thead><tr><th scope="col">{tx("項目", "Area")}</th><th scope="col">{tx("說明", "What we do")}</th></tr></thead>
          <tbody>{trust.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}</tbody></table>
      </div>
    </section>

    <section className="a-section" aria-labelledby="a-verify">
      <div className="a-wrap">
        <span className="a-kicker green">{tx("我們核實甚麼", "What we verify")}</span>
        <h2 id="a-verify" className="a-title">{tx("每一步都有紀錄，品牌與創作者都看得清楚", "A record at every step, clear to brands and creators")}</h2>
        <div className="a-cards">{verify.map(([title, body]) => <article key={title} className="a-card"><h3>{title}</h3><p>{body}</p></article>)}</div>
        <div className="s-row" style={{ marginTop: 28 }}>
          <Link className="s-btn" to="/brands">{tx("品牌如何合作", "How brands work with us")}<ArrowRight size={17} aria-hidden/></Link>
          <Link className="s-btn" to="/creators">{tx("創作者如何加入", "How creators join")}<ArrowRight size={17} aria-hidden/></Link>
        </div>
      </div>
    </section>

    <section className="a-section" aria-labelledby="a-creators">
      <div className="a-wrap">
        <div className="a-creator">
          <div>
            <span className="a-kicker">KOCmax</span>
            <h2 id="a-creators">{tx("香港創作者：在 KOCmax 工作室接任務", "Creators: take on missions in the KOCmax studio")}</h2>
            <p className="a-lede">{tx("KOCmax 是 Adfocate 管理大規模 KOC 合作的工作流程。選任務、整理簡報、提交作品，經人工審核及核實後才記錄獎勵。", "KOCmax is Adfocate’s workflow for KOC campaigns at scale. Pick a mission, plan a brief and submit your work. Rewards are recorded only after human review and verification.")}</p>
            <div className="s-row" style={{ marginTop: 20 }}>
              <Link className="s-btn s-primary" to="/creator/login" search={{ mode: "signup", next: "/creator" }}>{tx("加入創作者工作室", "Join the creator studio")}<ArrowRight size={17} aria-hidden/></Link>
              <Link className="s-btn" to="/login">{tx("登入", "Sign in")}</Link>
            </div>
          </div>
          <div className="a-creator-points">
            <div><strong>{tx("清楚的任務", "Clear missions")}</strong>{tx("要求、時間與獎勵一目了然。", "Requirements, timing and rewards up front.")}</div>
            <div><strong>{tx("人工審核", "Human review")}</strong>{tx("每份作品由香港團隊覆核。", "Every submission is reviewed by our Hong Kong team.")}</div>
            <div><strong>{tx("由你決定分享", "You choose what to share")}</strong>{tx("不用先連接社交帳號。", "No social account connection required to start.")}</div>
          </div>
        </div>
      </div>
    </section>
  </div>;
}

/** Mode B close + company information (Brand Guideline v1.5 p.28). */
export function AdfocateFooter() {
  const tx = useStudioText();
  return <footer className="a-close" aria-label={tx("聯絡及公司資料", "Contact and company information")}>
    <span className="a-disc" aria-hidden/><span className="a-ring" aria-hidden/>
    <div className="a-wrap">
      <img src="/brand/adfocate-logo-white.png" alt="Adfocate" width={180} height={46} style={{ width: 180, height: "auto" }}/>
      <h2>{tx("期待與您展開合作", "Let’s work together")}</h2>
      <div className="a-contact">
        <div><strong>{tx("香港辦公室", "Hong Kong office")}</strong>{tx("香港鰂魚涌英皇道979號太古坊多盛大廈3樓 BLUEPRINT 0352-0353室", "Room 0352-0353, BLUEPRINT, 3/F Dorset House Taikoo Place, 979 King's Road, Quarry Bay, Hong Kong")}</div>
        <div><strong>{tx("聯絡", "Contact")}</strong><a href="mailto:business@adfocate.com">business@adfocate.com</a><br/><a href="tel:+85236225388">+852 3622 5388</a></div>
        <div><strong>{tx("網站", "Web")}</strong>www.adfocate.com<br/>A FIMMICK Company · FIMMICK 集團旗下</div>
      </div>
      <div className="a-legal">
        <span>© 2026 Fimmick Limited · A FIMMICK Company</span>
        <nav aria-label={tx("頁尾連結", "Footer links")}>
          {([["/creators", "創作者", "Creators"], ["/brands", "品牌合作", "Brands"], ["/contact", "聯絡我們", "Contact"], ["/legal/terms", "服務條款", "Terms"], ["/legal/privacy", "私隱政策", "Privacy"], ["/brand", "品牌入口", "Brand workspace"], ["/admin", "營運入口", "Staff"]] as const).map(([to, zh, en]) => <Link key={to} to={to}>{tx(zh, en)}</Link>)}
        </nav>
      </div>
    </div>
  </footer>;
}
