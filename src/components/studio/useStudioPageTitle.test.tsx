import { renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { studioPageTitle, useStudioPageTitle } from "./useStudioPageTitle";

const h = vi.hoisted(() => ({ lang: "zh" }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: h.lang, setLang: vi.fn(), t: (key: string) => key }) }));

beforeEach(() => { h.lang = "zh"; document.title = "Site title"; });

it.each([
  ["/creator", "工作室"], ["/creator/", "工作室"], ["/creator/missions", "找任務"], ["/creator/missions/tea", "找任務"],
  ["/creator/my-work/abc", "我的任務"], ["/creator/rewards/history", "獎賞商店"], ["/creator/notifications", "通知"],
  ["/creator/more", "更多"], ["/creator/login", "登入"], ["/creator/onboarding", "新手設定"],
])("names %s", (path, name) => expect(studioPageTitle(path, "zh")).toBe(`${name} · Adfocate`));

it("leaves unknown pages without a name of their own", () => {
  expect(studioPageTitle("/creator/does-not-exist", "zh")).toBeNull();
  expect(studioPageTitle("/creator/missions-old", "zh")).toBeNull();
});

it("follows the page and language, and restores the site title on leaving", () => {
  const { rerender, unmount } = renderHook(({ path }) => useStudioPageTitle(path), { initialProps: { path: "/creator/wallet" } });
  expect(document.title).toBe("積分錢包 · Adfocate");
  h.lang = "en";
  rerender({ path: "/creator/passport" });
  expect(document.title).toBe("Passport · Adfocate");
  rerender({ path: "/creator/does-not-exist" });
  expect(document.title).toBe("Site title");
  rerender({ path: "/creator" });
  unmount();
  expect(document.title).toBe("Site title");
});
