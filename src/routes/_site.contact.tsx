import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Copy, Mail } from "lucide-react";
import { Phrases } from "@/components/studio/SitePieces";
import { useStudioText } from "@/components/studio/StudioPrimitives";
import { WhatsappLink } from "@/components/studio/WhatsappLink";
import { legacyContact } from "@/data/legacyAdfocateContent";
import { buildContactMailto } from "@/lib/contactMailto";
import "@/components/studio/adfocate-community.css";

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
    <div className="a-home">
      <div className="a-wrap ac-contact">
        <div>
          <h1><Phrases>{tx("談談你的下一步。", "Let’s talk about your next step.")}</Phrases></h1>
          <WhatsappLink topic={topic === "creator" ? "creator" : "brand"} className="s-btn s-primary" showNumber/>
          <dl className="ac-lines">
            <div><dt>{tx("電郵", "Email")}</dt><dd><a href={`mailto:${legacyContact.email}`}>{legacyContact.email}</a>
              <button type="button" className="ac-copy" onClick={copyEmail}><Copy size={15} aria-hidden /> {copied ? tx("已複製", "Copied") : tx("複製", "Copy")}</button></dd></div>
            <div><dt>{tx("電話", "Phone")}</dt><dd><a href={`tel:${legacyContact.phone.replace(/\s/g, "")}`}>{legacyContact.phone}</a></dd></div>
            <div><dt>{tx("辦公室", "Office")}</dt><dd>{tx("香港鰂魚涌太古坊多盛大廈3樓", "3/F Dorset House, Taikoo\u00a0Place, Quarry\u00a0Bay, Hong\u00a0Kong")}</dd></div>
          </dl>
        </div>
        <section aria-labelledby="contact-form-title">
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
          <small>{tx("按下按鈕會開啟你的電郵程式，內容已預先填好；在電郵程式按「傳送」後才會寄出。本網站不會儲存你填寫的資料。", "The button opens your email app with this message filled in, and it’s sent only when you press Send there. This site does not store what you type.")}</small>
        {opened && (
          <div role="status" className="s-note s-stack" style={{ gap: 6 }}>
            <p><strong>{tx("已為你開啟電郵程式。", "Your email app should now be open.")}</strong> {tx("請在電郵程式按「傳送」，訊息才會寄出。", "Press Send there to deliver the message.")}</p>
            <p className="s-muted">{tx("如電郵程式沒有開啟，請直接電郵至 ", "If nothing opened, email ")}{legacyContact.email}{tx(" 或致電 ", " or call ")}{legacyContact.phone}{tx("。", ".")}</p>
          </div>
        )}
        </section>
      </div>
    </div>
  );
}
