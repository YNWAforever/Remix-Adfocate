/**
 * Smoke tests for the public marketing pages.
 *
 * Strategy:
 * - Mock @tanstack/react-router so route modules import cleanly without a RouterProvider.
 * - Mock @/lib/supabase (the home page calls supabase.auth.getSession in beforeLoad).
 * - Wrap each render in <I18nProvider>.
 * - IntersectionObserver is polyfilled globally in src/test/setup.ts.
 * - Assert each page mounts without crashing via getByRole("heading", { level: 1 }).
 * - Hero CTA targets for the home, brands and creators pages.
 */

import React from "react";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

// Mock the router so all createFileRoute / Link / redirect calls are no-ops.
vi.mock("@tanstack/react-router", () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Link: ({ to, children, ...p }: any) => <a href={to} {...p}>{children}</a>,
  createFileRoute: () => (opts: object) => ({ ...opts, useSearch: () => ({}) }),
  redirect: (o: unknown) => o,
  Outlet: () => null,
  useNavigate: () => () => {},
  useRouter: () => ({}),
}));

// Mock supabase — index page calls getSession in its beforeLoad.
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: null } }) },
  },
}));

import { I18nProvider } from "@/lib/i18n";

// Because createFileRoute is a no-op that returns (opts) => opts, the exported
// `Route` object IS the options object. Extract the component robustly whether
// the shape is { component } or { options: { component } }.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function comp(R: any): React.ComponentType {
  return R?.options?.component ?? R?.component;
}

// Page imports — must come after vi.mock declarations (Vitest hoists mocks).
import { Route as IndexRoute } from "./_site.index";
import { Route as CommunityRoute } from "./_site.community";
import { Route as CreatorsRoute } from "./_site.creators";
import { Route as BrandsRoute } from "./_site.brands";
import { Route as PackagesRoute } from "./_site.packages";
import { Route as EarnRoute } from "./_site.earn";
import { Route as StoriesRoute } from "./_site.stories";
import { Route as PlaybooksRoute } from "./_site.playbooks";
import { Route as ContactRoute } from "./_site.contact";

function renderPage(C: React.ComponentType) {
  return render(
    <I18nProvider>
      <C />
    </I18nProvider>,
  );
}

describe("_site smoke renders", () => {
  it("home (_site.index) mounts and has an h1", () => {
    renderPage(comp(IndexRoute));
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("community (_site.community) mounts and has an h1", () => {
    renderPage(comp(CommunityRoute));
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("creators (_site.creators) mounts and has an h1", () => {
    renderPage(comp(CreatorsRoute));
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("brands (_site.brands) mounts and has an h1", () => {
    renderPage(comp(BrandsRoute));
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("packages (_site.packages) mounts and has an h1", () => {
    renderPage(comp(PackagesRoute));
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("earn (_site.earn) mounts and has an h1", () => {
    renderPage(comp(EarnRoute));
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("stories (_site.stories) mounts and has an h1", () => {
    renderPage(comp(StoriesRoute));
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("playbooks (_site.playbooks) mounts and has an h1", () => {
    renderPage(comp(PlaybooksRoute));
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("contact (_site.contact) mounts and has an h1", () => {
    renderPage(comp(ContactRoute));
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });
});

describe("_site CTA targets", () => {
  beforeEach(() => window.localStorage.setItem("lang", "en"));

  it("home hero sends creators to sign-up and brands to /brands, and closes on /contact", () => {
    renderPage(comp(IndexRoute));
    expect(screen.getAllByRole("link", { name: /join the community/i })[0]).toHaveAttribute("href", "/creator/login");
    expect(screen.getByRole("link", { name: /i’m a brand/i })).toHaveAttribute("href", "/brands");
    expect(screen.getByRole("link", { name: /talk to our team/i })).toHaveAttribute("href", "/contact");
  });

  it("brands hero sends brands to /contact", () => {
    renderPage(comp(BrandsRoute));
    expect(screen.getAllByRole("link", { name: /talk to our team/i })[0]).toHaveAttribute("href", "/contact");
  });

  it("creators hero sends creators to sign-up", () => {
    renderPage(comp(CreatorsRoute));
    expect(screen.getAllByRole("link", { name: /join the community/i })[0]).toHaveAttribute("href", "/creator/login");
  });
});
