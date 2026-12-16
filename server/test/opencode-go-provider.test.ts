// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OPENCODE_GO_BASE_URL,
  OPENCODE_GO_DEFAULT_MODEL,
  OPENCODE_GO_USER_AGENT,
  createOpenCodeGoProvider,
  openCodeGoProviderFromEnv,
} from "../lib/assistant/openCodeGoProvider.js";

afterEach(() => vi.unstubAllGlobals());

describe("explicit OpenCode Go provider", () => {
  it("requires an OpenCode Go key and never falls back to the Vercel Gateway or AI_API_KEY", () => {
    expect(() => openCodeGoProviderFromEnv({
      AI_BASE_URL: "https://ai-gateway.vercel.sh/v1",
      AI_API_KEY: "other-key",
      AI_GATEWAY_API_KEY: "gateway-key",
    } as NodeJS.ProcessEnv)).toThrow("OPENCODE_GO_API_KEY");
    expect(() => createOpenCodeGoProvider({ apiKey: " " })).toThrow("missing or invalid");
  });

  it("uses the fixed OpenCode Go endpoint, default model and reported token usage", async () => {
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () =>
      new Response(JSON.stringify({
        choices: [{
          message: {
            content: "{\"needs_plan\":false}",
            tool_calls: [{ id: "call-1", function: { name: "unexpected_tool", arguments: "{}" } }],
          },
        }],
        usage: { prompt_tokens: 21, completion_tokens: 4, total_tokens: 25 },
      }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const provider = openCodeGoProviderFromEnv({
      OPENCODE_GO_API_KEY: "opencode-test-key",
      OPENCODE_GO_SESSION_ID: "eval-session-1234",
    } as NodeJS.ProcessEnv);
    const reply = await provider.chat({ messages: [{ role: "user", content: "hello" }], tools: [] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${OPENCODE_GO_BASE_URL}/chat/completions`);
    expect(init?.headers).toEqual({
      Authorization: "Bearer opencode-test-key",
      "Content-Type": "application/json",
      "User-Agent": OPENCODE_GO_USER_AGENT,
      "x-opencode-session": "eval-session-1234",
    });
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: OPENCODE_GO_DEFAULT_MODEL,
      messages: [{ role: "user", content: "hello" }],
      tools: [],
      stream: false,
    });
    expect(reply).toEqual({
      content: "{\"needs_plan\":false}",
      toolCalls: [{ id: "call-1", name: "unexpected_tool", arguments: "{}" }],
      usage: { inputTokens: 21, outputTokens: 4, totalTokens: 25 },
    });
  });

  it("accepts an explicit OpenCode model override", async () => {
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "{\"needs_plan\":false}" } }] }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const provider = createOpenCodeGoProvider({
      apiKey: "key",
      model: "deepseek-v4.1-flash-fast",
      sessionId: "eval-session-5678",
    });
    await provider.chat({ messages: [{ role: "user", content: "hello" }], tools: [] });
    await provider.chat({ messages: [{ role: "user", content: "hello again" }], tools: [] });
    await provider.chat({ messages: [{ role: "user", content: "next thread" }], tools: [], sessionId: "conversation-session-1234" });
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.model).toBe("deepseek-v4.1-flash-fast");
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({ "x-opencode-session": "eval-session-5678" });
    expect(fetchMock.mock.calls[1][1]?.headers).toMatchObject({ "x-opencode-session": "eval-session-5678" });
    expect(fetchMock.mock.calls[2][1]?.headers).toMatchObject({ "x-opencode-session": "conversation-session-1234" });
  });
});
