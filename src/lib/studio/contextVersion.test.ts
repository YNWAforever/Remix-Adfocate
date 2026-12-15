import { describe, expect, it, vi } from "vitest";
import { fetchStudioContextVersion } from "./contextVersion";

describe("Studio context version client helper", () => {
  it("reads only the server context hash for the requested thread", async () => {
    const request = vi.fn(async () => ({ context_version: "studio:" + "a".repeat(64) }));
    await expect(fetchStudioContextVersion(request, "thread-123")).resolves.toBe("studio:" + "a".repeat(64));
    expect(request).toHaveBeenCalledWith("/studio/threads/thread-123/context-version");
  });

  it("rejects responses without a Studio context hash", async () => {
    await expect(fetchStudioContextVersion(async () => ({}), "thread-123")).rejects.toThrow("studio_context_unavailable");
    await expect(fetchStudioContextVersion(async () => ({ context_version: "review:1" }), "thread-123")).rejects.toThrow("studio_context_unavailable");
  });
});
