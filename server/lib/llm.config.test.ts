import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatComplete, chatEndpoint, embedEndpoint, embedTexts, enhanceRationales } from "./llm";


const NAMES = ["AI_BASE_URL", "AI_API_KEY", "AI_MODEL", "AI_EMBED_BASE_URL", "AI_EMBED_API_KEY", "AI_EMBED_MODEL",
  "AI_GATEWAY_API_KEY", "AI_GATEWAY_MODEL", "AI_GATEWAY_EMBED_MODEL"];
const set = (values: Record<string, string>) => Object.assign(process.env, values);

beforeEach(() => { for (const name of NAMES) delete process.env[name]; });
afterEach(() => { vi.unstubAllGlobals(); for (const name of NAMES) delete process.env[name]; });

describe("AI provider settings", () => {
  it("keeps the Vercel AI Gateway and the existing variable names by default", () => {
    set({ AI_GATEWAY_API_KEY: "vercel-key", AI_GATEWAY_MODEL: "deepseek/x" });
    expect(chatEndpoint()).toEqual({ baseUrl: "https://ai-gateway.vercel.sh/v1", key: "vercel-key", model: "deepseek/x" });
    expect(embedEndpoint()).toEqual({ baseUrl: "https://ai-gateway.vercel.sh/v1", key: "vercel-key", model: "openai/text-embedding-3-small" });
  });

  it("uses another OpenAI-compatible provider for chat and embeddings", () => {
    set({ AI_BASE_URL: "https://llm.example.com/v1/", AI_API_KEY: "other-key", AI_MODEL: "m1", AI_EMBED_MODEL: "e1", AI_GATEWAY_API_KEY: "vercel-key" });
    expect(chatEndpoint()).toEqual({ baseUrl: "https://llm.example.com/v1", key: "other-key", model: "m1" });
    expect(embedEndpoint()).toEqual({ baseUrl: "https://llm.example.com/v1", key: "other-key", model: "e1" });
  });

  it("sends the Vercel key only to Vercel, and the new key only to the chosen provider", () => {
    set({ AI_BASE_URL: "https://opencode.example.com/v1", AI_GATEWAY_API_KEY: "vercel-key", AI_GATEWAY_MODEL: "deepseek/x" });
    expect(chatEndpoint().key).toBeUndefined();
    expect(chatEndpoint().model).not.toBe("deepseek/x");
    expect(embedEndpoint().key).toBeUndefined();
    delete process.env.AI_BASE_URL;
    set({ AI_API_KEY: "opencode-key" });
    expect(chatEndpoint()).toMatchObject({ baseUrl: "https://ai-gateway.vercel.sh/v1", key: "vercel-key" });
    delete process.env.AI_GATEWAY_API_KEY;
    expect(chatEndpoint().key).toBeUndefined();
    set({ AI_BASE_URL: "https://ai-gateway.vercel.sh/v1", AI_GATEWAY_API_KEY: "vercel-key" });
    expect(chatEndpoint().key).toBe("opencode-key");
  });

  it("never sends the chat key to a separate embeddings host", () => {
    set({ AI_BASE_URL: "https://chat.example.com/v1", AI_API_KEY: "chat-key", AI_EMBED_BASE_URL: "https://embed.example.com/v1" });
    expect(embedEndpoint().key).toBeUndefined();
    set({ AI_EMBED_API_KEY: "embed-key" });
    expect(embedEndpoint()).toMatchObject({ baseUrl: "https://embed.example.com/v1", key: "embed-key" });
  });

  it("sends nothing when the base URL is unsafe or invalid", () => {
    for (const url of ["http://llm.example.com/v1", "not a url", "https://user:pw@llm.example.com/v1", "https://llm.example.com/v1?key=x"]) {
      set({ AI_BASE_URL: url, AI_API_KEY: "k" });
      expect(chatEndpoint().key, url).toBeUndefined();
    }
    set({ AI_BASE_URL: "http://localhost:11434/v1" });
    expect(chatEndpoint()).toMatchObject({ baseUrl: "http://localhost:11434/v1", key: "k" });
  });

  it("calls the configured provider with its key and model", async () => {
    set({ AI_BASE_URL: "https://llm.example.com/v1", AI_API_KEY: "other-key", AI_MODEL: "m1" });
    const fetch = vi.fn(async (url: string) => new Response(JSON.stringify(
      url.endsWith("/embeddings") ? { data: [{ embedding: [1, 2] }] } : { choices: [{ message: { content: url.includes("chat") ? "hi" : null } }] },
    )));
    vi.stubGlobal("fetch", fetch);
    await chatComplete({ messages: [{ role: "user", content: "hello" }] });
    await embedTexts(["a"]);
    await enhanceRationales([{ id: "m1", title: "t", category: null, rationale: "r", locked: false }]);
    const calls = fetch.mock.calls as unknown as [string, RequestInit][];
    expect(calls.map(([url]) => url)).toEqual([
      "https://llm.example.com/v1/chat/completions", "https://llm.example.com/v1/embeddings", "https://llm.example.com/v1/chat/completions",
    ]);
    for (const [, init] of calls) expect(init.headers).toMatchObject({ Authorization: "Bearer other-key" });
    expect(JSON.parse(calls[0][1].body as string).model).toBe("m1");
  });

  it("logs a provider's refusal with its status and reply, never the key", async () => {
    set({ AI_BASE_URL: "https://llm.example.com/v1", AI_API_KEY: "secret-key-123", AI_MODEL: "m1" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"error":{"message":"reasoning_content is required","key":"secret-key-123"}}', { status: 400 })));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(chatComplete({ messages: [{ role: "user", content: "hello" }] })).rejects.toThrow("chat failed: 400");
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).toContain("[ai] chat failed: 400 host=llm.example.com model=m1");
    expect(line).toContain("reasoning_content is required");
    expect(line).not.toContain("secret-key-123");
    expect(line).not.toContain("hello");
    warn.mockRestore();
  });

  it("masks a key that straddles the excerpt's cut-off", async () => {
    set({ AI_BASE_URL: "https://llm.example.com/v1", AI_API_KEY: "secret-key-123", AI_MODEL: "m1" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(`${"x".repeat(290)}secret-key-123 tail`, { status: 401 })));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(chatComplete({ messages: [] })).rejects.toThrow("chat failed: 401");
    const line = String(warn.mock.calls[0][0]);
    expect(line).not.toContain("secret-key");
    expect(line).toContain("x[key]");
    warn.mockRestore();
  });

  it("explains which setting is missing when the assistant has no key", async () => {
    await expect(chatComplete({ messages: [] })).rejects.toThrow(/AI_API_KEY/);
  });
});
