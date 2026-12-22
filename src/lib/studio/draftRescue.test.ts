import { describe, expect, it } from "vitest";
import { DRAFT_RESCUE_MIN_CHARS, shouldOfferDraftRescue } from "./draftRescue";

describe("composer draft rescue", () => {
  it("offers only when a substantial unsent message is cleared", () => {
    const long = "幫我寫一段週末咖啡店開張貼文，語氣親切自然。";
    expect(long.trim().length).toBeGreaterThanOrEqual(DRAFT_RESCUE_MIN_CHARS);
    expect(shouldOfferDraftRescue(long, "")).toBe(true);
    expect(shouldOfferDraftRescue(long, "幫我")).toBe(false);
    expect(shouldOfferDraftRescue("太短", "")).toBe(false);
    expect(shouldOfferDraftRescue(" ".repeat(40), "")).toBe(false);
  });
});
