import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { MyMission } from "@/lib/queries/kocmax";

const h = vi.hoisted(() => ({ lang: "zh" }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: h.lang, t: (key: string) => key }) }));
vi.mock("@tanstack/react-router", async original => ({
  ...await original<object>(),
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

import { ToolSummary } from "./StudioTranscript";
import { StudioWork } from "./StudioPanels";
import { STUDIO_TOOL_DEFS } from "../../../server/lib/assistant/tools";

beforeEach(() => { h.lang = "zh"; });
afterEach(cleanup);

describe("data checked under a reply", () => {
  it.each(["zh", "en"])("never shows an internal tool name in %s", lang => {
    h.lang = lang;
    const names = STUDIO_TOOL_DEFS.map(tool => tool.function.name);
    render(<ToolSummary tools={[...names, "propose_brief", "mcp__workspace_missions__list_open_missions", "mcp__hasdata__hasdata_google_serp", "a_future_tool"]}/>);
    expect(document.body.textContent).not.toMatch(/[a-z]+_[a-z]+/);
  });

  it("names the growth overview and open missions in the creator's language", () => {
    render(<ToolSummary tools={["get_my_growth_overview", "mcp__workspace_missions__list_open_missions"]}/>);
    const chips = screen.getByLabelText("已查閱的資料");
    expect(chips).toHaveTextContent("成長概覽");
    expect(chips).toHaveTextContent("公開任務");
  });

  it("shows one chip when several tools share a label", () => {
    render(<ToolSummary tools={["get_open_missions", "mcp__workspace_missions__list_open_missions"]}/>);
    expect(within(screen.getByLabelText("已查閱的資料")).getAllByText("公開任務")).toHaveLength(1);
  });
});

describe("work waiting for the creator", () => {
  const item = (over: Partial<MyMission>) => ({
    id: "s1", status: "joined", content_urls: [], points_awarded: 0, created_at: "", resubmit_available: true,
    missions: { slug: "clip", title: "護膚短片剪輯", points_reward: 200, mission_type: "ugc" }, ...over,
  }) as MyMission;
  const mount = (row: MyMission) => render(<StudioWork onInsert={() => true} onShow={() => {}} onLoginRequired={() => {}}
    mine={{ data: [row], isPending: false, isError: false, refetch: vi.fn() } as never}/>);

  it("does not say a newly joined mission needs revision", () => {
    mount(item({}));
    expect(screen.getByText("進行中")).toBeVisible();
    expect(screen.queryByText("待修改")).toBeNull();
  });
  it("still marks returned work as needing revision", () => {
    mount(item({ status: "rejected" }));
    expect(screen.getByText("待修改")).toBeVisible();
  });
});

it("contains hidden inputs inside the chat scroll area so the page itself cannot scroll", () => {
  const css = readFileSync(resolve("src/components/studio/conversation.css"), "utf8");
  expect(css.match(/^\.cs-scroll \{[^}]*\}/m)?.[0]).toMatch(/position:\s*relative/);
});
