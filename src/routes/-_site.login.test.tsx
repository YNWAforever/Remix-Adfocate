import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@tanstack/react-router", () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Link: ({ to, children, ...p }: any) => <a href={to} {...p}>{children}</a>,
  createFileRoute: () => (opts: object) => ({ ...opts, useSearch: () => ({ ref: "ABC" }) }),
  redirect: (o: unknown) => o,
}));

vi.mock("@/components/studio/StudioPublic", () => ({ useSignedIn: () => false }));

import { I18nProvider } from "@/lib/i18n";
import { Route } from "./_site.login";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const options = Route as any;

function before(input?: string | Record<string, string>) {
  const search = input === undefined ? {} : typeof input === "string" ? { next: input } : options.validateSearch(input);
  try {
    options.beforeLoad({ search });
    return null;
  } catch (thrown) {
    return thrown;
  }
}

describe("/login studio chooser", () => {
  it("offers both studios", () => {
    const Page = options.component;
    render(<I18nProvider><Page /></I18nProvider>);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(expect.arrayContaining(["/creator/login", "/brand/login", "/contact"]));
  });

  it("sends a creator return link straight to the creator sign-in, upgrading old paths", () => {
    expect(before("/creator/wallet")).toEqual({ to: "/creator/login", search: { next: "/creator/wallet" } });
    expect(before("/mission/x")).toEqual({ to: "/creator/login", search: { next: "/creator/missions/x" } });
  });

  it("keeps referral and sign-up parameters on the way to the creator sign-in", () => {
    expect(before({ ref: "ABC", next: "/home" })).toEqual({ to: "/creator/login", search: { next: "/creator", ref: "ABC" } });
    expect(before({ ref: "ABC" })).toEqual({ to: "/creator/login", search: { ref: "ABC" } });
    expect(before({ mode: "signup" })).toEqual({ to: "/creator/login", search: { mode: "signup" } });
    expect(before({ ref: "ABC", next: "/brand/missions" })).toEqual({ to: "/creator/login", search: { ref: "ABC" } });
  });

  it("sends a brand return link to the brand sign-in", () => {
    expect(before("/brand/missions")).toEqual({ to: "/brand/login" });
  });

  it("shows the choice for no or unsafe return links", () => {
    expect(before()).toBeNull();
    expect(before("https://outside.example/")).toBeNull();
    expect(before("/admin")).toBeNull();
  });
});
