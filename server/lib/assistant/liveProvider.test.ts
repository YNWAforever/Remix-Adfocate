import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { liveProvider } from "./chat.js";

const ENV_NAMES = ["AI_BASE_URL", "AI_API_KEY", "AI_MODEL"] as const;
const saved = new Map<string, string | undefined>();

beforeEach(() => {
  for (const name of ENV_NAMES) {
    saved.set(name, process.env[name]);
    delete process.env[name];
  }
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const name of ENV_NAMES) {
    const value = saved.get(name);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

function successfulFetch() {
  return vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: "Hello from OpenCode" } }] }), {
      status: 200, headers: { "Content-Type": "application/json" },
    }));
}

describe("live assistant provider routing", () => {
  it("sends the conversation session and identifying user agent to OpenCode Go", async () => {
    Object.assign(process.env, {
      AI_BASE_URL: "https://opencode.ai/inference/go/openai/v1",
      AI_API_KEY: "opencode-test-key",
      AI_MODEL: "deepseek-v4.1-flash",
    });
    const fetchMock = successfulFetch();
    vi.stubGlobal("fetch", fetchMock);
    const reply = await liveProvider.chat({
      messages: [{ role: "user", content: "hello" }],
      tools: [],
      sessionId: "f551260b-ba17-4229-ba80-2bd266cc6733",
    });
    expect(reply).toMatchObject({ content: "Hello from OpenCode", toolCalls: [] });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://opencode.ai/inference/go/openai/v1/chat/completions");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer opencode-test-key",
      "Content-Type": "application/json",
      "User-Agent": "Adfocate-Studio-Assistant/1.0",
      "x-opencode-session": "f551260b-ba17-4229-ba80-2bd266cc6733",
    });
  });

  it("fails before making a request when OpenCode Go has no session ID", async () => {
    Object.assign(process.env, {
      AI_BASE_URL: "https://opencode.ai/inference/go/openai/v1",
      AI_API_KEY: "opencode-test-key",
    });
    const fetchMock = successfulFetch();
    vi.stubGlobal("fetch", fetchMock);
    await expect(liveProvider.chat({ messages: [{ role: "user", content: "hello" }], tools: [] }))
      .rejects.toThrow(/session ID/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the OpenCode session headers on streamed Studio replies", async () => {
    Object.assign(process.env, {
      AI_BASE_URL: "https://opencode.ai/inference/go/openai/v1",
      AI_API_KEY: "opencode-test-key",
    });
    const chunks = [
      'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"好"}}]}\n\n',
      "data: [DONE]\n\n",
    ];
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () =>
      new Response(new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
          controller.close();
        },
      }), { status: 200, headers: { "Content-Type": "text/event-stream" } }));
    vi.stubGlobal("fetch", fetchMock);
    const deltas: string[] = [];
    const reply = await liveProvider.chat({
      messages: [{ role: "user", content: "你好" }],
      tools: [],
      sessionId: "conversation-session-stream-1",
      onDelta: text => { deltas.push(text); },
    });
    expect(deltas.join("")).toBe("你好");
    expect(reply).toMatchObject({ content: "你好", toolCalls: [] });
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.headers).toMatchObject({
      "User-Agent": "Adfocate-Studio-Assistant/1.0",
      "x-opencode-session": "conversation-session-stream-1",
    });
    expect(JSON.parse(String(init?.body)).stream).toBe(true);
  });

  it("keeps other OpenAI-compatible providers on the ordinary header path", async () => {
    Object.assign(process.env, {
      AI_BASE_URL: "https://llm.example.com/v1",
      AI_API_KEY: "other-test-key",
    });
    const fetchMock = successfulFetch();
    vi.stubGlobal("fetch", fetchMock);
    await liveProvider.chat({
      messages: [{ role: "user", content: "hello" }],
      tools: [],
      sessionId: "studio-conversation-1234",
    });
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.headers).toEqual({
      Authorization: "Bearer other-test-key",
      "Content-Type": "application/json",
    });
  });
});
