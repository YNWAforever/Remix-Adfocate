import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), from: vi.fn() }));
vi.mock("../lib/supabase", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/supabase")>(),
  serviceClient: () => ({ auth: { getUser: mocks.getUser }, from: mocks.from }),
}));

import { brandRoutes } from "../routes/brand";

const app = new Hono().route("/brand", brandRoutes);

beforeEach(() => {
  mocks.getUser.mockReset();
  mocks.from.mockReset();
});

describe("brand invite acceptance email verification", () => {
  it("rejects an unconfirmed email before looking up or consuming an invite", async () => {
    mocks.getUser.mockResolvedValue({
      data: { user: { id: "u1", email: "owner@brand.test", email_confirmed_at: null } },
      error: null,
    });
    const response = await app.request("/brand/accept", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Verify your email before accepting a brand invite",
      code: "email_unverified",
    });
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
