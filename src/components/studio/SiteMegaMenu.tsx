import { Link, useLocation } from "@tanstack/react-router";
import { ArrowRight, ChevronDown, Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LangToggle } from "@/components/LangToggle";
import { useStudioText } from "./StudioPrimitives";

type Text = readonly [zh: string, en: string];
type Item = { to: string; hash?: string; label: Text; search?: Readonly<Record<string, string>> };
type Section = {
  key: string;
  label: Text;
  match: (path: string) => boolean;
  groups: { title: Text; items: Item[] }[];
  feature: { title: Text; body: Text; cta: Item; secondary?: Item };
};

const SIGNUP = { mode: "signup", next: "/creator" } as const;

/** Site navigation. The creator community leads; brands, past work and contact follow. */
export const SITE_MENU: Section[] = [
  {
    key: "community",
    label: ["社群", "Community"],
    match: path => path === "/community" || path === "/playbooks",
    groups: [
      { title: ["找靈感", "Find something to make"], items: [
        { to: "/community", label: ["拍攝點子", "Idea board"] },
        { to: "/playbooks", label: ["行業打法", "Industry playbooks"] },
        { to: "/creators", hash: "a-c-academy", label: ["創作者學院", "Creator Academy"] },
      ] },
      { title: ["一起成長", "Grow together"], items: [
        { to: "/community", hash: "house-rules", label: ["社群守則", "House rules"] },
        { to: "/creators", hash: "a-c-levels", label: ["創作者等級", "Creator levels"] },
      ] },
    ],
    feature: {
      title: ["今日拍甚麼好？", "Nothing to shoot today?"],
      body: ["由餐飲到寵物，七個類別的拍攝點子，每個附三個分鏡。", "Prompts in seven categories, from food to pets, each with three shots."],
      cta: { to: "/community", label: ["看拍攝點子", "Open the idea board"] },
    },
  },
  {
    key: "creators",
    label: ["創作者", "For creators"],
    match: path => path === "/creators" || path === "/earn",
    groups: [
      { title: ["開始", "Get started"], items: [
        { to: "/creators", label: ["創作者總覽", "Creators overview"] },
        { to: "/creators", hash: "a-c-flow", label: ["如何運作", "How it works"] },
        { to: "/creators", hash: "a-c-promise", label: ["我們的承諾", "Our commitments"] },
      ] },
      { title: ["支援", "Support"], items: [
        { to: "/creators", hash: "a-c-faq", label: ["創作者常見問題", "Creator FAQ"] },
        { to: "/login", label: ["創作者登入", "Creator sign-in"] },
      ] },
    ],
    feature: {
      title: ["加入 KOCmax", "Join KOCmax"],
      body: ["不用先連接社交帳號，由第一個任務開始。", "No social account needed to start. Begin with your first mission."],
      cta: { to: "/creator/login", search: SIGNUP, label: ["加入社群", "Join the community"] },
      secondary: { to: "/login", label: ["登入", "Sign in"] },
    },
  },
  {
    key: "brands",
    label: ["品牌合作", "For brands"],
    match: path => path === "/brands" || path === "/packages",
    groups: [
      { title: ["服務", "Services"], items: [
        { to: "/brands", label: ["品牌合作總覽", "Brands overview"] },
        { to: "/brands", hash: "a-b-services", label: ["合作方案", "What we run"] },
        { to: "/packages", label: ["活動套餐", "Campaign packages"] },
        { to: "/brands", hash: "a-b-types", label: ["創作者類型", "Creator types"] },
      ] },
      { title: ["合作方式", "Working with us"], items: [
        { to: "/brands", hash: "a-b-process", label: ["合作流程", "How a campaign runs"] },
        { to: "/", hash: "a-trust", label: ["信任與合規", "Trust and compliance"] },
        { to: "/brands", hash: "a-b-faq", label: ["品牌常見問題", "Brand FAQ"] },
        { to: "/brand", label: ["品牌工作區", "Brand workspace"] },
      ] },
    ],
    feature: {
      title: ["與我們商討合作", "Talk to our team"],
      body: ["告訴我們你的目標、受眾及時間，我們會提出創作者名單。", "Share your goal, audience and timing, and we'll propose a creator shortlist."],
      cta: { to: "/contact", label: ["聯絡我們", "Contact us"] },
    },
  },
];

/** Top-level links without a panel. */
const PLAIN_LINKS: Item[] = [
  { to: "/stories", label: ["過往合作", "Our work"] },
  { to: "/contact", label: ["聯絡我們", "Contact"] },
];

function MenuLink({ item, tx, className, onNavigate }: { item: Item; tx: (zh: string, en: string) => string; className?: string; onNavigate: () => void }) {
  return <Link to={item.to} hash={item.hash} search={item.search} className={className} onClick={onNavigate}>{tx(...item.label)}</Link>;
}

export function SiteMegaMenu({ signedIn }: { signedIn: boolean }) {
  const tx = useStudioText();
  const path = useLocation({ select: location => location.pathname });
  const [open, setOpen] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [mobileSection, setMobileSection] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  // A mouse hover opens a panel; the click that usually follows must not close it again.
  const hovered = useRef<{ key: string; at: number } | null>(null);
  const close = () => { setOpen(null); setDrawer(false); };

  useEffect(close, [path]);
  useEffect(() => {
    if (!open && !drawer) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const trigger = root.current?.querySelector<HTMLButtonElement>(open ? `[data-menu="${open}"]` : ".a-nav-burger");
      close();
      trigger?.focus();
    };
    const onPointer = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close(); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onPointer); };
  }, [open, drawer]);

  const account = signedIn
    ? <Link to="/login" className="s-btn s-primary a-nav-studio">{tx("進入工作室", "Open studio")}</Link>
    : <>
      <Link to="/login" className="a-nav-signin">{tx("登入", "Sign in")}</Link>
      <Link to="/creator/login" search={SIGNUP} className="s-btn s-primary">{tx("加入", "Join")}</Link>
    </>;
  const active = SITE_MENU.find(section => section.key === open);

  return <div className="a-nav" ref={root} onPointerLeave={event => { if (event.pointerType === "mouse") setOpen(null); }}>
    <nav className="a-nav-bar" aria-label={tx("網站導覽", "Website navigation")}>
      <ul className="a-nav-top">
        {SITE_MENU.map(section => <li key={section.key}>
          <button type="button" data-menu={section.key} className={section.match(path) ? "is-current" : undefined}
            aria-expanded={open === section.key} aria-controls={`a-mega-${section.key}`}
            onClick={() => {
              const justHovered = hovered.current?.key === section.key && Date.now() - hovered.current.at < 600;
              setOpen(open === section.key && !justHovered ? null : section.key);
            }}
            onPointerEnter={event => {
              if (event.pointerType !== "mouse") return;
              if (open !== section.key) hovered.current = { key: section.key, at: Date.now() };
              setOpen(section.key);
            }}>
            {tx(...section.label)}<ChevronDown size={15} aria-hidden/>
          </button>
        </li>)}
        {PLAIN_LINKS.map(item => <li key={item.to}><Link to={item.to} className={path === item.to ? "is-current" : undefined}>{tx(...item.label)}</Link></li>)}
      </ul>
      <div className="a-nav-actions">
        <LangToggle className="a-lang"/>
        {account}
        <button type="button" className="a-nav-burger" aria-expanded={drawer} aria-controls="a-nav-drawer" onClick={() => setDrawer(!drawer)}>
          {drawer ? <X size={20} aria-hidden/> : <Menu size={20} aria-hidden/>}<span>{tx("選單", "Menu")}</span>
        </button>
      </div>
    </nav>

    {active && <div className="a-mega" id={`a-mega-${active.key}`} role="region" aria-label={tx(...active.label)}>
      <div className="a-wrap a-mega-grid">
        {active.groups.map(group => <div key={group.title[1]} className="a-mega-group">
          <h2>{tx(...group.title)}</h2>
          <ul>{group.items.map(item => <li key={item.label[1]}><MenuLink item={item} tx={tx} onNavigate={close}/></li>)}</ul>
        </div>)}
        <div className="a-mega-feature">
          <h2>{tx(...active.feature.title)}</h2>
          <p>{tx(...active.feature.body)}</p>
          <div className="s-row">
            <Link to={active.feature.cta.to} search={active.feature.cta.search} className="s-btn s-primary" onClick={close}>{tx(...active.feature.cta.label)}<ArrowRight size={16} aria-hidden/></Link>
            {active.feature.secondary && <MenuLink item={active.feature.secondary} tx={tx} className="s-btn" onNavigate={close}/>}
          </div>
        </div>
      </div>
    </div>}

    {drawer && <div className="a-nav-drawer" id="a-nav-drawer">
      {SITE_MENU.map(section => <div key={section.key} className="a-drawer-section">
        <button type="button" aria-expanded={mobileSection === section.key} onClick={() => setMobileSection(mobileSection === section.key ? null : section.key)}>
          {tx(...section.label)}<ChevronDown size={18} aria-hidden/>
        </button>
        {mobileSection === section.key && <div className="a-drawer-links">
          {section.groups.map(group => <div key={group.title[1]}>
            <h2>{tx(...group.title)}</h2>
            {group.items.map(item => <MenuLink key={item.label[1]} item={item} tx={tx} onNavigate={close}/>)}
          </div>)}
        </div>}
      </div>)}
      {PLAIN_LINKS.map(item => <MenuLink key={item.to} item={item} tx={tx} className="a-drawer-plain" onNavigate={close}/>)}
      <div className="s-row">
        {!signedIn && <Link to="/creator/login" search={SIGNUP} className="s-btn s-primary" onClick={close}>{tx("加入創作者社群", "Join the community")}</Link>}
        <Link to="/contact" className="s-btn" onClick={close}>{tx("與我們商討合作", "Talk to our team")}</Link>
        <Link to="/login" className="s-btn" onClick={close}>{signedIn ? tx("進入工作室", "Open studio") : tx("登入", "Sign in")}</Link>
      </div>
    </div>}
  </div>;
}
