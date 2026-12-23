import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Gift, GraduationCap, Target } from "lucide-react";
import { REWARD_TIMING } from "@/data/creatorTerms";
import { Sprout, useStudioText } from "@/components/studio/StudioPrimitives";

export const Route = createFileRoute("/_site/earn")({
  component: EarnPage,
});

const ENTRY_POINTS = [
  { icon: Target, zh: "任務", en: "Missions", detailZh: "瀏覽品牌任務，按簡報創作並提交成果。", detailEn: "Browse brand missions, create from the brief and submit your work.", to: "/creator/missions" },
  { icon: Gift, zh: "獎賞", en: "Rewards", detailZh: "用任務賺到的積分兌換現金券及禮品。", detailEn: "Spend the points you earn on vouchers and gifts.", to: "/creator/rewards" },
  { icon: GraduationCap, zh: "學院", en: "Academy", detailZh: "課程及指南，幫你準備第一個任務。", detailEn: "Courses and guides to get you ready for your first mission.", to: "/creator/academy" },
] as const;

const FLOW = [
  ["01", "申請", "Apply", "選擇合適的任務並提交申請。", "Pick a mission that fits and apply."],
  ["02", "創作", "Create", "按簡報製作原創內容。", "Create original work from the brief."],
  ["03", "提交", "Submit", "提交內容或發佈證明，等待審核。", "Submit your work or proof of posting for review."],
  ["04", "獲得獎賞", "Get rewarded", `作品核實後 ${REWARD_TIMING.zh}，獎賞記入你的帳戶。`, `The reward is added to your account ${REWARD_TIMING.en} of your work being verified.`],
] as const;

const LAYERS = [
  ["積分", "Points", "完成任務累積積分，在獎賞頁兌換。", "Missions earn points you can redeem on the Rewards page."],
  ["現金獎賞", "Cash credits", "部分任務附現金獎賞，結算後記入錢包。", "Some missions pay cash credits, added to your wallet after settlement."],
  ["等級", "Levels", "累積經驗值升級，解鎖更多任務及課程。", "Build XP to level up and unlock more missions and courses."],
] as const;

function EarnPage() {
  const tx = useStudioText();
  return (
    <div className="s-public-main s-stack">
      <section className="s-stack">
        <h1>{tx("讓你的創作，成為收入。", "Turn your content into income.")}</h1>
        <p>
          {tx(
            "完成品牌任務，賺取積分、現金獎賞及等級進度。",
            "Complete brand missions to earn points, cash credits and level progress.",
          )}
        </p>
        <div className="s-row">
          <Link to="/creator/login" search={{ mode: "signup", next: "/creator" }} className="s-btn s-primary">{tx("開始創作", "Start creating")}<ArrowRight size={17}/></Link>
        </div>
        <small>{tx("以上為收入結構說明，並非收益承諾；實際金額以核實及結算記錄為準。", "This explains the income structure, not an earnings promise. Amounts follow verification and settlement records.")}</small>
      </section>

      <section className="s-stack" aria-label={tx("三個入口", "Three entry points")}>
        <h2>{tx("一個平台，三個入口", "One platform, three entry points")}</h2>
        <div className="s-card-grid-3">
          {ENTRY_POINTS.map((product) => (
            <article className="s-card s-stack" key={product.en}>
              <span className="s-task-icon" aria-hidden><product.icon size={20}/></span>
              <h3>{tx(product.zh, product.en)}</h3>
              <p className="s-muted">{tx(product.detailZh, product.detailEn)}</p>
              <Link to={product.to} className="s-btn">{tx("開啟", "Open")}<ArrowRight size={15}/></Link>
            </article>
          ))}
        </div>
      </section>

      <section className="s-stack" aria-label={tx("任務流程", "Mission flow")}>
        <h2>{tx("由申請到獎賞，四步完成", "Four steps from application to reward")}</h2>
        <div className="s-card-grid-3">
          {FLOW.map(([number, zh, en, detailZh, detailEn]) => (
            <article className="s-card s-stack" key={number}>
              <span className="s-step-number">{tx(`第 ${Number(number)} 步`, `STEP ${number}`)}</span>
              <h3>{tx(zh, en)}</h3>
              <p className="s-muted">{tx(detailZh, detailEn)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="s-stack" aria-label={tx("收入層", "Income layers")}>
        <h2>{tx("收入如何累積", "How the layers stack")}</h2>
        <div className="s-card-grid-3">
          {LAYERS.map(([zhTitle, enTitle, detailZh, detailEn]) => (
            <article className="s-card s-stack" key={enTitle}>
              <h3>{tx(zhTitle, enTitle)}</h3>
              <p className="s-muted">{tx(detailZh, detailEn)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="s-card lilac s-between">
        <div className="s-stack">
          <h2>{tx("由第一個任務開始。", "Start with your first mission.")}</h2>
          <div className="s-row">
            <Link to="/creator/login" search={{ mode: "signup", next: "/creator" }} className="s-btn s-primary">{tx("加入創作者社群", "Join the community")}<ArrowRight size={16}/></Link>
            <Link to="/creator/missions" className="s-btn">{tx("瀏覽任務", "Browse missions")}</Link>
          </div>
          <small>{tx("沒有長期合約", "No long-term contract")}</small>
        </div>
        <Sprout/>
      </section>
    </div>
  );
}
