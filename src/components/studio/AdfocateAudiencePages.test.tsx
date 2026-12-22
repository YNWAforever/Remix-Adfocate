import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { AdfocateBrandsPage, AdfocateCreatorsPage } from "./AdfocateAudiencePages";
import { AdfocateHome } from "./AdfocateHome";

const h = vi.hoisted(() => ({ track: vi.fn(), localeReady: true }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: "en", localeReady: h.localeReady, setLang: vi.fn(), t: (key: string) => key }) }));
vi.mock("@/lib/activationAnalytics", () => ({ getDeviceCategory: () => "desktop", trackActivationEvent: h.track }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, className, onClick }: { to: string; children: ReactNode; className?: string; onClick?: () => void }) =>
    <a href={to} className={className} onClick={(e) => { e.preventDefault(); onClick?.(); }}>{children}</a>,
}));

beforeEach(() => { h.track.mockClear(); h.localeReady = true; });

/** Claims the public pages must not make: invented earnings, guarantees, or features that have not launched. */
const UNSUPPORTED = /HK\$|guarantee(d|s)? (reach|sales|results|ROI)|Adfoplace|Copilot|capital|financ|commission|live shopping/i;

describe("For creators page", () => {
  it("lists every real level with its XP threshold and the verification rule", () => {
    render(<AdfocateCreatorsPage />);
    for (const xp of ["0 XP", "500 XP", "2,000 XP", "6,000 XP", "15,000 XP", "40,000 XP", "100,000 XP"]) {
      expect(screen.getByText(xp)).toBeInTheDocument();
    }
    expect(screen.getByText(/Without a verified social handle, you stay at L1 at most/)).toBeInTheDocument();
  });

  it("sends creators to sign up and makes no unsupported claims", () => {
    const { container } = render(<AdfocateCreatorsPage />);
    expect(screen.getAllByRole("link", { name: /join for free/i })[0]).toHaveAttribute("href", "/creator/login");
    expect(container.textContent).not.toMatch(UNSUPPORTED);
  });
});

describe("For creators page analytics", () => {
  it("records one page view once the language is known, even across re-renders", () => {
    h.localeReady = false;
    const view = render(<AdfocateCreatorsPage />);
    expect(h.track).not.toHaveBeenCalled();
    h.localeReady = true;
    view.rerender(<AdfocateCreatorsPage />);
    view.rerender(<AdfocateCreatorsPage />);
    expect(h.track.mock.calls).toEqual([["landing_page_viewed", { locale: "en", deviceCategory: "desktop" }]]);
  });

  it("records which Join button started a sign-up", () => {
    render(<AdfocateCreatorsPage />);
    const [hero, footer] = screen.getAllByRole("link", { name: /join for free/i });
    fireEvent.click(hero);
    fireEvent.click(footer);
    expect(h.track).toHaveBeenCalledWith("signup_started", { locale: "en", deviceCategory: "desktop", source: "creators_hero" });
    expect(h.track).toHaveBeenCalledWith("signup_started", { locale: "en", deviceCategory: "desktop", source: "creators_footer" });
  });
});

describe("For brands page", () => {
  it("speaks to brands, not creators", () => {
    render(<AdfocateBrandsPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/right creators in Hong Kong/i);
    expect(screen.getAllByRole("link", { name: /talk to our team/i })[0]).toHaveAttribute("href", "/contact");
    expect(screen.queryByRole("link", { name: /join for free|start creating/i })).not.toBeInTheDocument();
  });

  it("lists the six services the team runs and no unsupported claims", () => {
    const { container } = render(<AdfocateBrandsPage />);
    expect(screen.getAllByRole("heading", { level: 3, name: /campaigns|creation|strategy|management|coverage|communities/i })).toHaveLength(6);
    expect(container.textContent).not.toMatch(/HK\$|Adfoplace|Copilot|capital|live shopping|affiliate/i);
    expect(screen.getByText(/not guaranteed reach or ROI/)).toBeInTheDocument();
  });
});

describe("Home page verification section", () => {
  it("explains what Adfocate verifies and links both audiences", () => {
    render(<AdfocateHome />);
    expect(screen.getByRole("heading", { name: /a record at every step/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /how brands work with us/i })).toHaveAttribute("href", "/brands");
    expect(screen.getByRole("link", { name: /how creators join/i })).toHaveAttribute("href", "/creators");
  });
});
