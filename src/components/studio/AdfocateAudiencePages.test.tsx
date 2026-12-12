import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { AdfocateBrandsPage, AdfocateCreatorsPage } from "./AdfocateAudiencePages";
import { AdfocateHome } from "./AdfocateHome";

vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: "en", setLang: vi.fn(), t: (key: string) => key }) }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => <a href={to} className={className}>{children}</a>,
}));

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
