import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { AdfocateFooter, AdfocateHome } from "./AdfocateHome";
import { StudioPublicShell } from "./StudioPublic";

const auth = vi.hoisted(() => ({ session: null as null | { access_token: string } }));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: auth.session } }) } } }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: "en", setLang: vi.fn(), t: (key: string) => key }) }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => <a href={to} className={className}>{children}</a>,
}));

describe("Adfocate company home", () => {
  it("leads with the Adfocate positioning and routes brands and creators", () => {
    render(<AdfocateHome />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/fit over followers/i);
    expect(screen.getByRole("link", { name: /talk to our team/i })).toHaveAttribute("href", "/contact");
    expect(screen.getByRole("link", { name: /join the creator studio/i })).toHaveAttribute("href", "/creator/login");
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

  it("keeps brands, creators and contact reachable from the More menu for mobile", () => {
    render(<StudioPublicShell><p>page</p></StudioPublicShell>);
    const menu = screen.getByRole("navigation", { name: "More pages" });
    for (const [name, href] of [["For brands", "/brands"], ["For creators", "/creators"], ["Contact", "/contact"]]) {
      const link = Array.from(menu.querySelectorAll("a")).find(a => a.textContent === name);
      expect(link).toHaveAttribute("href", href);
      expect(link).toHaveClass("a-menu-primary");
    }
  });

  it("offers signed-in visitors the studio instead of a sign-in button", async () => {
    auth.session = { access_token: "t" };
    render(<StudioPublicShell><p>page</p></StudioPublicShell>);
    expect(await screen.findByRole("link", { name: "Open studio" })).toHaveAttribute("href", "/login");
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
    auth.session = null;
  });
});
