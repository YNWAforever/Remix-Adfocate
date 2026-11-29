import { describe, it, expect } from "vitest";
import { applyBalancePayload, shouldSubscribeRealtimeBalance } from "./useRealtimeBalance";

describe("shouldSubscribeRealtimeBalance", () => {
  it("stays on for a normal client and off for the local fixture", () => {
    expect(shouldSubscribeRealtimeBalance({})).toBe(true);
    expect(shouldSubscribeRealtimeBalance({ VITE_STUDIO_FIXTURE: "false" })).toBe(true);
    expect(shouldSubscribeRealtimeBalance({ VITE_STUDIO_FIXTURE: "true" })).toBe(false);
  });
});

describe("applyBalancePayload", () => {
  it("maps a postgres_changes row to the Balance shape", () => {
    const next = applyBalancePayload({ new: { balance: 1300, available_to: "2027-01-01T00:00:00Z" } });
    expect(next).toEqual({ balance: 1300, available_to: "2027-01-01T00:00:00Z" });
  });
});
