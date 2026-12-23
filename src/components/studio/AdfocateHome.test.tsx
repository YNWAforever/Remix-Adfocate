import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { AdfocateFooter, AdfocateHome } from "./AdfocateHome";
import { AdfocateCommunityPage } from "./AdfocateCommunityPage";
import { HERO_IDEAS } from "./IdeaFinder";
import { REWARD_TIMING } from "@/data/creatorTerms";
import { contactWhatsappHref } from "@/lib/contactWhatsapp";
import { StudioPublicShell } from "./StudioPublic";
import { COMMUNITY_CATEGORIES, communityIdeas } from "@/data/communityIdeas";

const auth = vi.hoisted(() => ({ session: null as null | { access_token: string } }));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: auth.session } }) } } }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: "en", setLang: vi.fn(), t: (key: string) => key }) }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, hash, children, className }: { to: string; hash?: string; children: ReactNode; className?: string }) =>
    <a href={hash ? `${to}#${hash}` : to} className={className}>{children}</a>,
  useLocation: ({ select }: { select?: (l: { pathname: string }) => unknown } = {}) => select ? select({ pathname: "/" }) : { pathname: "/" },
}));

describe("Adfocate company home", () => {
  it("leads with the creator community, keeps the Adfocate positioning and routes both audiences", () => {
    render(<AdfocateHome />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/what will you\s*make next/i);
    expect(screen.getByText(/fit over followers/i)).toBeVisible();
    expect(screen.getByRole("link", { name: /join the community/i })).toHaveAttribute("href", "/creator/login");
    expect(screen.getByRole("link", { name: /talk to our team/i })).toHaveAttribute("href", "/contact");
  });

  it("opens on two portraits and hands out a new idea each time", () => {
    const { container } = render(<AdfocateHome />);
    const finder = screen.getByRole("group", { name: "Idea finder" });
    const portraits = () => [...container.querySelectorAll(".ac-portraits img")].map(img => img.getAttribute("src"));
    const [first, second, third] = HERO_IDEAS;
    expect(portraits()).toEqual([`/stock/${first.photo}.webp`, `/stock/${second.photo}.webp`]);
    fireEvent.click(within(finder).getByRole("button", { name: /next idea/i }));
    expect(within(finder).getByText(second.title.en)).toBeVisible();
    expect(portraits()).toEqual([`/stock/${second.photo}.webp`, `/stock/${third.photo}.webp`]);
    expect(within(finder).getByRole("link", { name: /see the shots/i })).toHaveAttribute("href", `/community#${second.id}`);
    for (let i = 0; i < HERO_IDEAS.length - 1; i++) fireEvent.click(within(finder).getByRole("button", { name: /next idea/i }));
    expect(within(finder).getByText(first.title.en)).toBeVisible();
  });

  it("answers who can join and when rewards arrive before anything else", () => {
    render(<AdfocateHome />);
    const facts = screen.getByRole("region", { name: "What creators ask first" });
    expect(within(facts).getByRole("heading", { name: "No follower minimum" })).toBeVisible();
    expect(within(facts).getByRole("heading", { name: `Rewards ${REWARD_TIMING.en}` })).toBeVisible();
  });

  it("gives creators and brands their own way into the WhatsApp channel", () => {
    render(<AdfocateHome />);
    const [creator, brand] = screen.getAllByRole("link", { name: /whatsapp us/i });
    expect(creator).toHaveAttribute("href", contactWhatsappHref("creator", "en"));
    expect(brand).toHaveAttribute("href", contactWhatsappHref("brand", "en"));
  });

  it("labels the people in the photos as illustrative, not as Adfocate creators", () => {
    render(<AdfocateHome />);
    expect(screen.getAllByText("Illustrative images. Not Adfocate creators.")[0]).toBeVisible();
  });

  it("states the human-in-the-loop line and never promises reach or ROI", () => {
    render(<AdfocateHome />);
    expect(screen.getByText(/AI prepares the work, your people decide/)).toBeVisible();
    expect(screen.getByText(/we do not guarantee reach or ROI/i)).toBeVisible();
  });

  it("uses the locked company contact block", () => {
    render(<AdfocateFooter />);
    expect(screen.getByRole("link", { name: "business@adfocate.com" })).toHaveAttribute("href", "mailto:business@adfocate.com");
    expect(screen.getByText(/Dorset House Taikoo Place, 979 King's Road, Quarry Bay/)).toBeVisible();
    expect(screen.queryByText(/Kwun Tong/i)).not.toBeInTheDocument();
  });

  it("opens a mega menu panel with section links and a call to action", () => {
    render(<StudioPublicShell><p>page</p></StudioPublicShell>);
    const trigger = screen.getByRole("button", { name: "For brands" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const panel = screen.getByRole("region", { name: "For brands" });
    expect(within(panel).getByRole("link", { name: "What we run" })).toHaveAttribute("href", "/brands#a-b-services");
    expect(within(panel).getByRole("link", { name: "Campaign packages" })).toHaveAttribute("href", "/packages");
    expect(within(panel).getByRole("link", { name: /contact us/i })).toHaveAttribute("href", "/contact");
  });

  it("closes the panel on Escape and returns focus to its button", () => {
    render(<StudioPublicShell><p>page</p></StudioPublicShell>);
    const trigger = screen.getByRole("button", { name: "Community" });
    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Community" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("gives phones a menu with collapsible groups", () => {
    render(<StudioPublicShell><p>page</p></StudioPublicShell>);
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const drawer = document.getElementById("a-nav-drawer")!;
    fireEvent.click(within(drawer).getByRole("button", { name: "For creators" }));
    expect(within(drawer).getByRole("link", { name: "How it works" })).toHaveAttribute("href", "/creators#a-c-flow");
    expect(within(drawer).getByRole("link", { name: "Our work" })).toHaveAttribute("href", "/stories");
    expect(within(drawer).getByRole("link", { name: "Contact" })).toHaveAttribute("href", "/contact");
  });

  it("does not link the rewards page that describes unlaunched earning features", () => {
    const { container } = render(<StudioPublicShell><p>page</p></StudioPublicShell>);
    for (const name of ["Community", "For creators", "For brands"]) {
      fireEvent.click(screen.getAllByRole("button", { name })[0]);
      expect(screen.getByRole("region", { name })).toBeInTheDocument();
      expect(container.querySelector('a[href="/earn"]')).toBeNull();
    }
  });

  it("offers signed-in visitors the studio instead of a sign-in button", async () => {
    auth.session = { access_token: "t" };
    render(<StudioPublicShell><p>page</p></StudioPublicShell>);
    expect(await screen.findByRole("link", { name: "Open studio" })).toHaveAttribute("href", "/login");
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Join" })).not.toBeInTheDocument();
    auth.session = null;
  });

  it("puts the community first in the menu and carries the group endorsement under the logo", () => {
    render(<StudioPublicShell><p>page</p></StudioPublicShell>);
    const nav = screen.getByRole("navigation", { name: "Website navigation" });
    expect(within(nav).getAllByRole("listitem").map(item => item.textContent)).toEqual(["Community", "For creators", "For brands", "Our work", "Contact"]);
    expect(screen.getAllByText("A FIMMICK Company")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Join" })).toHaveAttribute("href", "/creator/login");
  });
});

describe("Community page", () => {
  it("filters the idea board by the categories creators pick in KOCmax", () => {
    render(<AdfocateCommunityPage />);
    expect(screen.getAllByRole("article")).toHaveLength(communityIdeas.length);
    fireEvent.click(screen.getByRole("button", { name: "app.category.travel" }));
    expect(screen.getAllByRole("article")).toHaveLength(communityIdeas.filter(idea => idea.category === "旅遊").length);
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getAllByRole("article")).toHaveLength(communityIdeas.length);
  });

  it("copies a shot list to the clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    render(<AdfocateCommunityPage />);
    const [idea] = communityIdeas;
    fireEvent.click(screen.getByRole("button", { name: `Copy shot list: ${idea.title.en}` }));
    expect(await screen.findByText("Shot list copied")).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith([idea.title.en, ...idea.shots.map((shot, i) => `${i + 1}. ${shot.en}`)].join("\n"));
    vi.unstubAllGlobals();
  });

  it("says the ideas are the team's prompts and sets rules for both sides", () => {
    render(<AdfocateCommunityPage />);
    expect(screen.getByText(/aren’t creators’ posts/i)).toBeVisible();
    expect(screen.getByRole("heading", { name: "What we ask of you" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "What you can expect from us" })).toBeVisible();
  });

  it("covers every category with unique, linkable ideas", () => {
    expect(new Set(communityIdeas.map(idea => idea.id)).size).toBe(communityIdeas.length);
    for (const category of COMMUNITY_CATEGORIES) expect(communityIdeas.some(idea => idea.category === category)).toBe(true);
  });
});
