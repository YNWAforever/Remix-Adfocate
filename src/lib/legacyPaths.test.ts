import { describe, expect, it } from "vitest";
import { isCreatorReturnPath, upgradeLegacyPath } from "./legacyPaths";
import { safeCreatorReturn } from "./authFeedback";
import { studioReturn } from "./studio/policy";

describe("upgradeLegacyPath", () => {
  it.each([
    ["/home", "/creator"],
    ["/home/", "/creator"],
    ["/studio", "/creator/chats"],
    ["/mission", "/creator/missions"],
    ["/mission/beauty-reel", "/creator/missions/beauty-reel"],
    ["/my", "/creator/my-work"],
    ["/my/sub-1", "/creator/my-work/sub-1"],
    ["/guide/track/basics", "/creator/academy/track/basics"],
    ["/redemption/history", "/creator/rewards/history"],
    ["/wallet/earnings", "/creator/wallet/earnings"],
    ["/connections", "/creator/connections"],
    ["/onboarding", "/creator/onboarding"],
    ["/passport", "/creator/passport"],
  ])("moves %s to %s", (from, to) => {
    expect(upgradeLegacyPath(from)).toBe(to);
  });

  it.each(["/", "/brands", "/login", "/brand/missions", "/admin", "/creator", "/passport/abc123", "/mystery", "/homepage", "/auth/callback"])(
    "leaves %s alone",
    (path) => {
      expect(upgradeLegacyPath(path)).toBeNull();
    },
  );
});

describe("creator return paths", () => {
  it("accepts studio pages but not sign-in or setup", () => {
    expect(isCreatorReturnPath("/creator")).toBe(true);
    expect(isCreatorReturnPath("/creator/missions/x")).toBe(true);
    expect(isCreatorReturnPath("/creator/login")).toBe(false);
    expect(isCreatorReturnPath("/creator/onboarding")).toBe(false);
    expect(isCreatorReturnPath("/creatorx")).toBe(false);
    expect(isCreatorReturnPath("/brand")).toBe(false);
  });

  it("upgrades old sign-in return links and keeps search and hash", () => {
    expect(safeCreatorReturn("/mission/sample?from=profile#requirements")).toBe("/creator/missions/sample?from=profile#requirements");
    expect(safeCreatorReturn("/creator/wallet")).toBe("/creator/wallet");
    expect(safeCreatorReturn("/admin")).toBeNull();
    expect(safeCreatorReturn("//outside.example/")).toBeNull();
  });

  it("upgrades old studio return paths", () => {
    expect(studioReturn("/my/sub-1?item=a")).toBe("/creator/my-work/sub-1?item=a");
    expect(studioReturn("/creator/chats")).toBe("/creator/chats");
    expect(studioReturn("/admin")).toBe("/creator");
  });
});
