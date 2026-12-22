import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ search: {} as Record<string, unknown> }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
  createFileRoute: () => (options: object) => ({ ...options, useSearch: () => h.search }),
}));

import { I18nProvider } from "@/lib/i18n";
import { Route } from "./_site.contact";

const route = Route as unknown as { component: React.ComponentType; validateSearch: (search: Record<string, unknown>) => Record<string, unknown> };
const submission = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";

function renderContact(search: Record<string, unknown>) {
  h.search = route.validateSearch(search);
  const Page = route.component;
  return render(<I18nProvider><Page /></I18nProvider>);
}

describe("contact page support context", () => {
  beforeEach(() => window.localStorage.setItem("lang", "en"));
  afterEach(() => cleanup());

  it("opens a pending-reward enquiry as a creator question naming the submission", () => {
    renderContact({ topic: "reward-pending", submission });
    expect(screen.getByLabelText("Topic")).toHaveValue("creator");
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toContain(submission);
  });

  it.each([
    {},
    { topic: "<script>", submission: "send money to example.com" },
    { topic: ["creator"], submission: 5 },
  ])("ignores missing or invalid values %#", (search) => {
    renderContact(search);
    expect(screen.getByLabelText("Topic")).toHaveValue("brand");
    expect(screen.getByLabelText("Message")).toHaveValue("");
  });
});
