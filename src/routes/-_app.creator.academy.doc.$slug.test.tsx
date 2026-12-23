import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";

const h = vi.hoisted(() => ({ fetchDoc: vi.fn() }));
vi.mock("@tanstack/react-router", async original => ({
  ...await original<object>(),
  useParams: () => ({ slug: "start" }),
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock("@/lib/queries/kocmax", () => ({ useMe: () => ({ data: { id: "u1" } }) }));
vi.mock("@/lib/academy", async original => ({ ...await original<object>(), fetchAcademyDoc: h.fetchDoc }));
import { Route } from "./_app.creator.academy.doc.$slug";

function mount() {
  const C = Route.options.component as React.ComponentType;
  render(<QueryClientProvider client={new QueryClient()}><C /></QueryClientProvider>);
}
beforeEach(() => { h.fetchDoc.mockReset(); });

it("offers a retry instead of claiming the guide is missing when loading fails", async () => {
  h.fetchDoc.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValue({ item: { title: "開始使用", body: "內容" } });
  mount();
  expect(await screen.findByText("暫時無法載入內容，請重試。")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "重試" }));
  expect(await screen.findByRole("heading", { name: "開始使用" })).toBeInTheDocument();
});
it("still says a missing guide cannot be found", async () => {
  h.fetchDoc.mockRejectedValue(new ApiError(404, "not_found", "missing"));
  mount();
  expect(await screen.findByText("找不到指南。")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "重試" })).toBeNull();
});
