import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { COMMUNITY_CATEGORIES, communityIdeas, type CommunityCategory, type CommunityIdea } from "@/data/communityIdeas";
import { localized } from "@/data/legacyAdfocateContent";
import { useI18n } from "@/lib/i18n";
import { categoryLabelKey } from "@/lib/labels";
import { CommunityArt } from "./CommunityArt";
import { Phrases } from "./SitePieces";
import { StockNote, StockPhoto } from "./StockPhoto";
import { useStudioText } from "./StudioPrimitives";
import "./adfocate-community.css";

/**
 * Community page: an idea board anyone can use, and the rules both sides keep.
 * The rules restate what the Academy starter course and the review flow already say
 * (docs/content/academy-starter-course.md). The ideas are the team's own prompts, so no
 * creator, post or result appears here until a real creator has agreed to be shown.
 */
export function AdfocateCommunityPage() {
  const tx = useStudioText();
  const { t, lang } = useI18n();
  const [filter, setFilter] = useState<CommunityCategory | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const visible = filter ? communityIdeas.filter(idea => idea.category === filter) : communityIdeas;

  // The page is lazy-loaded, so a link such as /community#shop-cat has to be scrolled to once the cards exist.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView({ block: "center" });
  }, []);

  const copy = async (idea: CommunityIdea) => {
    const text = [localized(idea.title, lang), ...idea.shots.map((shot, i) => `${i + 1}. ${localized(shot, lang)}`)].join("\n");
    try { await navigator.clipboard.writeText(text); setCopied(idea.id); } catch { setCopied(null); }
  };

  const yours = [
    [tx("分享真實體驗", "Share what you really think"), tx("只接你有時間完成、而且真心想分享的任務。真實體驗比誇張宣傳更能建立信任。", "Take missions you have time for and genuinely want to share. Real experience earns more trust than a big claim.")],
    [tx("清楚標示合作", "Label partnerships"), tx("付費或獲贈產品的帖文，標示 #ad 或「廣告」。", "Paid and gifted posts carry #ad or 廣告.")],
    [tx("獲批後才發佈", "Publish after approval"), tx("要求先交草稿的任務，草稿獲批後才發佈。", "When a mission asks for a draft first, wait for approval before you post.")],
    [tx("保留已發佈的帖文", "Keep the post up"), tx("按任務要求的時間保留帖文，不要提早刪除。", "Leave it live for as long as the mission asks.")],
  ] as const;
  const ours = [
    [tx("先講清楚，再參加", "Everything up front"), tx("要求、截止日期、名額及獎勵，在你參加前已列明。", "Requirements, deadline, places and reward are shown before you join.")],
    [tx("由人審核，並說明原因", "A person reviews, and says why"), tx("每份作品由香港團隊覆核；需要修改時，會告訴你原因。", "Our Hong Kong team reviews every submission and tells you what to change.")],
    [tx("由你決定分享甚麼", "Your account, your choice"), tx("開始時不用連接社交帳號。公開的創作者護照連結，可以隨時撤銷。", "No social account needed to start, and you can withdraw your public creator passport link at any time.")],
    [tx("契合度先於粉絲數字", "Fit over followers"), tx("配對時先看受眾是否契合。新加入的創作者也有 L0 及 L1 任務可以參加。", "We match on audience fit first. New creators can join missions open to L0 and L1.")],
  ] as const;

  return <div className="a-home">
    <section className="ac-page-head">
      <div className="a-wrap">
        <h1><span>{tx("沒有靈感？", "Stuck? ")}</span><span>{tx("拿一個去拍。", "Take an idea.")}</span></h1>
        <p className="a-lede">{tx("這些是 Adfocate 團隊寫的拍攝點子，並非創作者的作品。改成你自己的版本就可以。", "The Adfocate team wrote these prompts. They aren’t creators’ posts, so change them until they’re yours.")}</p>
      </div>
    </section>

    <section aria-label={tx("拍攝點子", "Idea board")} className="ac-board">
      <div className="a-wrap">
        <div className="ac-chips" role="group" aria-label={tx("按類別篩選", "Filter by category")}>
          <button type="button" aria-pressed={filter === null} onClick={() => setFilter(null)}>{tx("全部", "All")}</button>
          {COMMUNITY_CATEGORIES.map(category => <button key={category} type="button" aria-pressed={filter === category} onClick={() => setFilter(category)}>{t(categoryLabelKey(category))}</button>)}
        </div>
        <div className="ac-ideas">
          {visible.map(idea => <article key={idea.id} id={idea.id}>
            <div className="ac-idea-art">{idea.photo ? <StockPhoto id={idea.photo} focus={idea.focus} sizes="(max-width: 767px) 100vw, 370px"/> : <CommunityArt id={idea.id}/>}<span>{idea.format}</span></div>
            <h2>{localized(idea.title, lang)}</h2>
            <ol>{idea.shots.map(shot => <li key={shot.en}>{localized(shot, lang)}</li>)}</ol>
            <button type="button" className="ac-copy" onClick={() => void copy(idea)} aria-label={`${tx("複製分鏡", "Copy shot list")}: ${localized(idea.title, lang)}`}>
              {copied === idea.id ? <Check size={16} aria-hidden/> : <Copy size={16} aria-hidden/>}{copied === idea.id ? tx("已複製", "Copied") : tx("複製分鏡", "Copy shot list")}
            </button>
          </article>)}
          <aside className="ac-own">
            <h2><Phrases>{tx("有自己的點子？", "Got an idea of your own?")}</Phrases></h2>
            <p>{tx("加入後，選一個適合你的任務，用你的方式拍出來。", "Join, pick a mission that suits you, and make it your way.")}</p>
            <Link className="s-btn s-primary" to="/creator/login" search={{ mode: "signup", next: "/creator" }}>{tx("加入創作者社群", "Join the community")}<ArrowRight size={17} aria-hidden/></Link>
          </aside>
        </div>
        <StockNote/>
        <p className="sr-only" role="status">{copied ? tx("已複製分鏡", "Shot list copied") : ""}</p>
      </div>
    </section>

    <section className="a-section gray" aria-labelledby="house-rules">
      <div className="a-wrap">
        <h2 id="house-rules" className="a-title"><Phrases>{tx("社群守則，雙方都要做到", "House rules, for both sides")}</Phrases></h2>
        <div className="ac-rules">
          {([[tx("我們希望你做到", "What we ask of you"), yours], [tx("你可以期望我們做到", "What you can expect from us"), ours]] as const).map(([title, items]) => <div key={title}>
            <h3>{title}</h3>
            <dl>{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          </div>)}
        </div>
        <Link className="s-btn" to="/creators">{tx("了解任務如何運作", "How missions work")}<ArrowRight size={17} aria-hidden/></Link>
      </div>
    </section>
  </div>;
}
