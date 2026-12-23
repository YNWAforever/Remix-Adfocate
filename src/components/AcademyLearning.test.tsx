import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Learning } from "@/lib/academyProgress";
import { LEVELS } from "@/lib/levels";

const learning = vi.hoisted(() => ({ current: null as unknown as Learning }));
vi.mock("@/lib/academyProgress", async (orig) => ({
  ...(await orig<typeof import("@/lib/academyProgress")>()),
  getLearning: vi.fn(async () => learning.current),
}));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: "en", t: (k: string) => k }) }));

import { AcademyLearning } from "./AcademyLearning";

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><AcademyLearning creatorId="c1" slug="a1" /></QueryClientProvider>);
}

describe("AcademyLearning", () => {
  beforeEach(() => { learning.current = { lessons: [], progress: { completed: 0, total: 0 }, history: [] }; });

  it("shows nothing for a course without lessons, so its written content stands alone", async () => {
    const { container } = mount();
    await vi.waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(container).toBeEmptyDOMElement();
  });

  it("still shows the lessons section when a course has lessons", async () => {
    learning.current = {
      lessons: [{ id: "l1", trackId: "t", title: "First lesson", body: "Body", position: 0, contentVersion: 1, status: "published", completed: false, completedAt: null }],
      progress: { completed: 0, total: 1 }, history: [],
    };
    mount();
    expect(await screen.findByRole("region", { name: "Course lessons" })).toBeInTheDocument();
    expect(screen.getByText("First lesson")).toBeInTheDocument();
  });

  it("shows completion dates in Hong Kong time and names the lesson in the history", async () => {
    const completedAt = "2026-10-23T18:00:00Z";
    learning.current = {
      lessons: [{ id: "l1", trackId: "t", title: "First lesson", body: "Body", position: 0, contentVersion: 1, status: "published", completed: true, completedAt }],
      progress: { completed: 1, total: 1 }, history: [{ lessonId: "l1", contentVersion: 1, completedAt }],
    };
    const { container } = mount();
    await screen.findByRole("region", { name: "Course lessons" });
    expect(container.textContent).not.toContain("T18:00");
    expect(screen.getByText(/^Completed ·/)).toHaveTextContent(/24 Oct 2026|Oct 24, 2026/);
    expect(container.querySelector("details li")).toHaveTextContent("First lesson");
  });
});

describe("starter course content (docs/content/academy-starter-course.md)", () => {
  const doc = readFileSync(resolve("docs/content/academy-starter-course.md"), "utf8");

  it("lists every level with the XP the app actually requires", () => {
    for (const level of LEVELS) {
      const xp = level.xpRequired.toLocaleString("en-US");
      expect(doc).toMatch(new RegExp(`\\| ${level.id} \\|[^|]+\\| ${xp} \\|`));
    }
  });

  it("does not describe features that have not launched", () => {
    expect(doc).not.toMatch(/affiliate|live (shopping|commerce)|Adfoplace|聯盟|直播|commission/i);
  });
});
