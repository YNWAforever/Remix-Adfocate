import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { AdfocateFooter, AdfocateHome } from "./AdfocateHome";
import { StudioPublicShell } from "./StudioPublic";

const auth = vi.hoisted(() => ({ session: null as null | { access_token: string } }));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: auth.session } }) } } }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: "en", setLang: vi.fn(), t: (key: string) => key }) }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, hash, children, className }: { to: string; hash?: string; children: ReactNode; className?: string }) =>
    <a href={hash ? `${to}#${hash}` : to} className={className}>{children}</a>,
  useLocation: ({ select }: { select?: (l: { pathname: string }) => unknown } = {}) => select ? select({ pathname: "/" }) : { pathname: "/" },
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
    const trigger = screen.getByRole("button", { name: "Resources" });
    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Resources" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("gives phones a menu with collapsible groups", () => {
    render(<StudioPublicShell><p>page</p></StudioPublicShell>);
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const drawer = document.getElementById("a-nav-drawer")!;
    fireEvent.click(within(drawer).getByRole("button", { name: "For creators" }));
    expect(within(drawer).getByRole("link", { name: "Creator levels" })).toHaveAttribute("href", "/creators#a-c-levels");
    expect(within(drawer).getByRole("link", { name: "Contact" })).toHaveAttribute("href", "/contact");
  });

  it("does not link the rewards page that describes unlaunched earning features", () => {
    const { container } = render(<StudioPublicShell><p>page</p></StudioPublicShell>);
    for (const name of ["For brands", "For creators", "Resources"]) {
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
    auth.session = null;
  });
});
