import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";

const h = vi.hoisted(() => ({ query: {} as Record<string, unknown> }));
vi.mock("@tanstack/react-query", async (original) => ({ ...await original<typeof import("@tanstack/react-query")>(), useQuery: () => h.query }));
vi.mock("@tanstack/react-router", async (original) => ({
  ...await original<typeof import("@tanstack/react-router")>(),
  useParams: () => ({ slug: "tea" }),
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => <a href={to} {...rest}>{children}</a>,
}));
import { Route } from "./_app.creator.news.$slug";
const Page = Route.options.component as React.ComponentType;

it("says a missing article is missing and links back to the list", () => {
  h.query = { data: undefined, isLoading: false, error: new ApiError(404, "not_found", "x"), refetch: vi.fn() };
  render(<Page />);
  expect(screen.getByRole("alert")).toHaveTextContent("找不到這篇文章。");
  expect(screen.getByRole("link", { name: "返回" })).toHaveAttribute("href", "/creator/news");
});

it("links back to the list from an article", () => {
  h.query = { data: { item: { title: "新茶上市", body: "", coverImageUrl: null }, related: [] }, isLoading: false, error: null, refetch: vi.fn() };
  render(<Page />);
  expect(screen.getByRole("heading", { name: "新茶上市" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "返回" })).toHaveAttribute("href", "/creator/news");
});
