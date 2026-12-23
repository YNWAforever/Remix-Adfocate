import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  exchange: vi.fn(),
  accept: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return { ...actual, useNavigate: () => h.navigate };
});
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { exchangeCodeForSession: h.exchange } },
}));
vi.mock("@/lib/brand", () => ({
  acceptBrand: h.accept,
  BrandAuthError: class extends Error {
    readonly code: string | null;
    constructor(message: string, code: string | null = null) {
      super(message);
      this.code = code;
    }
  },
}));

import { BrandAuthError } from "@/lib/brand";
import { Route } from "./brand_.auth.callback";

function renderCallback() {
  const Callback = Route.options.component as React.ComponentType;
  return render(<StrictMode><Callback /></StrictMode>);
}

describe("brand auth callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState({}, "", "/brand/auth/callback?code=pkce-code");
    h.exchange.mockResolvedValue({ error: null });
    h.accept.mockResolvedValue(undefined);
  });

  it("exchanges the PKCE code once under StrictMode and opens the brand portal", async () => {
    renderCallback();

    await waitFor(() => expect(h.navigate).toHaveBeenCalledWith({ to: "/brand" }));
    expect(h.exchange).toHaveBeenCalledTimes(1);
    expect(h.exchange).toHaveBeenCalledWith("pkce-code");
    expect(h.accept).toHaveBeenCalledTimes(1);
  });

  it("explains that an unverified email cannot accept a brand invite", async () => {
    h.accept.mockRejectedValue(new BrandAuthError("403", "email_unverified"));
    renderCallback();

    expect(await screen.findByRole("alert")).toHaveTextContent("請先驗證你的電郵，然後重新登入。");
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it("rejects a callback without an authorization code", async () => {
    window.history.replaceState({}, "", "/brand/auth/callback");
    renderCallback();

    expect(await screen.findByRole("alert")).toHaveTextContent("登入失敗，請重新索取連結。");
    expect(h.exchange).not.toHaveBeenCalled();
    expect(h.accept).not.toHaveBeenCalled();
  });
});
