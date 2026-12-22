import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { ArrowRight, Copy, Handshake, Mail, Phone, Sprout as SproutIcon, Tag } from "lucide-react";
import { Sprout, useStudioText } from "@/components/studio/StudioPrimitives";
import { legacyContact } from "@/data/legacyAdfocateContent";
import { buildContactMailto } from "@/lib/contactMailto";

type Topic = "brand" | "creator" | "partnership" | "other";
const TOPICS: Array<[Topic, string, string]> = [
  ["brand", "品牌合作", "Brand campaign"],
  ["creator", "創作者查詢", "Creator question"],
  ["partnership", "合作與媒體", "Partnerships & media"],
  ["other", "其他", "Other"],
];

type ContactSearch = { topic?: Topic | "reward-pending"; submission?: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/_site/contact")({
  validateSearch: (search: Record<string, unknown>): ContactSearch => ({
    topic: search.topic === "reward-pending" ? search.topic : TOPICS.find(([value]) => value === search.topic)?.[0],
    submission: typeof search.submission === "string" && UUID.test(search.submission) ? search.submission : undefined,
  }),
  component: ContactPage,
});

function ContactPage() {
  const tx = useStudioText();
  const search = Route.useSearch();
  const [topic, setTopic] = useState<Topic>(search.topic === "reward-pending" ? "creator" : search.topic ?? "brand");
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState(() => search.submission ? `${tx("提交編號：", "Submission: ")}${search.submission}\n\n` : "");
  const [opened, setOpened] = useState(false);
  const [copied, setCopied] = useState(false);

  const topicLabel = (value: Topic) => {
    const row = TOPICS.find(([v]) => v === value)!;
    return tx(row[1], row[2]);
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    window.location.href = buildContactMailto({ topic: topicLabel(topic), name: name.trim(), company: company.trim(), email: email.trim(), message: message.trim() });
    setOpened(true);
  };

  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(legacyContact.email);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="s-public-main s-stack">
      <section className="s-stack">
        <span className="s-tag mint"><Mail size={14} aria-hidden /> {tx("聯絡我們", "Contact")}</span>
        <h1>{tx("談談你的下一步。", "Let's talk about your next step.")}</h1>
        <p>
          {tx(
            "填寫以下表格，我們會為你開啟電郵程式並預先填好內容，寄往 ",
            "Fill in the form and we'll open your email app with the message ready to send to ",
          )}
          <a href={`mailto:${legacyContact.email}`}>{legacyContact.email}</a>
          {tx("。本網站不會儲存你填寫的資料。", ". This site does not store what you type.")}
        </p>
      </section>

      <section className="s-card s-stack" aria-labelledby="contact-form-title">
        <h2 id="contact-form-title">{tx("寫信給我們", "Write to us")}</h2>
        <form className="s-stack" onSubmit={onSubmit} noValidate={false}>
          <label className="s-stack" style={{ gap: 6 }}>
            <span>{tx("查詢類型", "Topic")}</span>
            <select className="s-input" value={topic} onChange={(e) => setTopic(e.target.value as Topic)}>
              {TOPICS.map(([value, zh, en]) => <option key={value} value={value}>{tx(zh, en)}</option>)}
            </select>
          </label>
          <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
            <label className="s-stack" style={{ gap: 6 }}>
              <span>{tx("姓名", "Name")}</span>
              <input className="s-input" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="s-stack" style={{ gap: 6 }}>
              <span>{tx("公司或品牌（選填）", "Company or brand (optional)")}</span>
              <input className="s-input" autoComplete="organization" value={company} onChange={(e) => setCompany(e.target.value)} />
            </label>
          </div>
          <label className="s-stack" style={{ gap: 6 }}>
            <span>{tx("你的電郵", "Your email")}</span>
            <input className="s-input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="s-stack" style={{ gap: 6 }}>
            <span>{tx("訊息", "Message")}</span>
            <textarea className="s-input" required rows={5} value={message} onChange={(e) => setMessage(e.target.value)}
              placeholder={tx("例如：活動目標、預算範圍、希望開始的時間。", "For example: campaign goal, budget range, when you'd like to start.")} />
          </label>
          <div className="s-row">
            <button type="submit" className="s-btn s-primary"><Mail size={15} aria-hidden /> {tx("用電郵程式寄出", "Open in my email app")}</button>
          </div>
        </form>
        {opened && (
          <div role="status" className="s-note s-stack" style={{ gap: 6 }}>
            <p><strong>{tx("已為你開啟電郵程式。", "Your email app should now be open.")}</strong> {tx("請在電郵程式按「傳送」，訊息才會寄出。", "Press Send there to deliver the message.")}</p>
            <p className="s-muted">{tx("如電郵程式沒有開啟，請直接電郵至 ", "If nothing opened, email ")}{legacyContact.email}{tx(" 或致電 ", " or call ")}{legacyContact.phone}{tx("。", ".")}</p>
          </div>
        )}
      </section>

      <section className="s-stack" aria-label={tx("其他聯絡方式", "Other ways to reach us")}>
        <div className="s-card-grid-3">
          <article className="s-card s-stack">
            <span className="s-task-icon" aria-hidden><Tag size={20} /></span>
            <h2>{tx("品牌查詢", "Brand enquiries")}</h2>
            <p className="s-muted">{tx("活動策劃、配對與報價 — 可先查看合作方案。", "Campaign planning, matching and quotes — you can review packages first.")}</p>
            <div className="s-row">
              <Link to="/packages" className="s-btn s-primary">{tx("查看合作方案", "See packages")}<ArrowRight size={15} /></Link>
              <Link to="/brand" className="s-btn">{tx("品牌入口", "Brand entry")}</Link>
            </div>
          </article>

          <article className="s-card s-stack">
            <span className="s-task-icon" aria-hidden><SproutIcon size={20} /></span>
            <h2>{tx("創作者報名", "Creator sign-up")}</h2>
            <p className="s-muted">{tx("建立創作者檔案，開始接任務、累積成果與等級。", "Create a creator profile and start taking missions, building verified work and levels.")}</p>
            <div className="s-row">
              <Link to="/creator/login" search={{ mode: "signup", next: "/creator" }} className="s-btn s-primary">{tx("開始冒險", "Get started")}<ArrowRight size={15} /></Link>
              <Link to="/earn" className="s-btn">{tx("了解收入方式", "How earning works")}</Link>
            </div>
          </article>

          <article className="s-card s-stack">
            <span className="s-task-icon" aria-hidden><Handshake size={20} /></span>
            <h2>{tx("直接聯絡", "Reach us directly")}</h2>
            <p className="s-muted">{tx("香港辦公室：鰂魚涌太古坊多盛大廈", "Hong Kong office: Dorset House, Taikoo Place, Quarry Bay")}</p>
            <div className="s-row">
              <a href={`mailto:${legacyContact.email}`} className="s-btn"><Mail size={15} aria-hidden /> {legacyContact.email}</a>
              <button type="button" className="s-btn" onClick={copyEmail}><Copy size={15} aria-hidden /> {copied ? tx("已複製", "Copied") : tx("複製電郵", "Copy email")}</button>
            </div>
            <a href={`tel:${legacyContact.phone.replace(/\s/g, "")}`} className="s-btn"><Phone size={15} aria-hidden /> {legacyContact.phone}</a>
          </article>
        </div>
      </section>

      <section className="s-card s-between" aria-label={tx("關於私隱", "About privacy")}>
        <div className="s-stack">
          <h2>{tx("你的資料由你寄出", "You send your own message")}</h2>
          <p className="s-muted">{tx("表格只會在你的裝置上組成電郵草稿，不會上載到本網站。訊息要在你的電郵程式按「傳送」後才會寄出。", "The form only builds an email draft on your device; nothing is uploaded to this site. The message is sent only when you press Send in your email app.")}</p>
        </div>
        <Sprout />
      </section>
    </div>
  );
}
