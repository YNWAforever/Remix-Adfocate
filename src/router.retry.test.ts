import { expect, it, vi } from "vitest";
vi.mock("./routeTree.gen", async () => ({ routeTree: (await import("@tanstack/react-router")).createRootRoute() }));
vi.mock("./lib/auth-flow", () => ({ bindQueryCacheToAuth: vi.fn() }));
import { ApiError } from "./lib/api";
import { queryClient } from "./router";

it("does not ask again for something that does not exist", () => {
  const retry = queryClient.getDefaultOptions().queries!.retry as (count: number, error: Error) => boolean;
  expect(retry(0, new ApiError(404, "not_found", "x"))).toBe(false);
  expect(retry(0, new ApiError(503, "down", "x"))).toBe(true);
  expect(retry(0, new Error("network"))).toBe(true);
  expect(retry(1, new Error("network"))).toBe(false);
});
