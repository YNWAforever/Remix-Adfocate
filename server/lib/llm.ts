/** Minimal OpenAI-compatible AI client, plain fetch with no SDK dependency. Defaults to the
 *  Vercel AI Gateway; any OpenAI-compatible provider works via the settings below. The
 *  rationale and hook helpers return null on ANY problem (no key, empty input, non-2xx,
 *  timeout/abort, parse error) so callers keep their templated text; they never throw into
 *  the request path. */

import { randomUUID } from "node:crypto";
import type { Hook } from "./hookGen.js";

const VERCEL_AI_GATEWAY = "https://ai-gateway.vercel.sh/v1";
const DEFAULT_MODEL = "deepseek/deepseek-v4-flash";
const DEFAULT_EMBED_MODEL = "openai/text-embedding-3-small";
export const OPENCODE_GO_BASE_URL = "https://opencode.ai/inference/go/openai/v1";
export const OPENCODE_GO_DEFAULT_MODEL = "deepseek-v4.1-flash";
const OPENCODE_GO_ASSISTANT_USER_AGENT = "Adfocate-Studio-Assistant/1.0";

function openCodeHeaders(baseUrl: string, sessionId?: string): Readonly<Record<string, string>> {
  if (baseUrl !== OPENCODE_GO_BASE_URL) return {};
  const session = sessionId?.trim() || randomUUID();
  if (session.length > 128 || /[\s\r\n]/.test(session)) {
    throw new Error("OpenCode Go requires a valid session ID in x-opencode-session.");
  }
  return {
    "User-Agent": OPENCODE_GO_ASSISTANT_USER_AGENT,
    "x-opencode-session": session,
  };
}

/**
 * Log a provider's refusal so it can be diagnosed from the runtime logs: status, host, model
 * and a short excerpt of the reply. The key is never logged, and is masked if echoed back.
 */
export async function logProviderFailure(what: string, res: Response, endpoint: AiEndpoint): Promise<void> {
  let reply = "";
  try { reply = await res.text(); } catch { /* body unreadable */ }
  // Mask the key in the whole reply before cutting it, so a key straddling the cut can't leak.
  if (endpoint.key) reply = reply.split(endpoint.key).join("[key]");
  const excerpt = reply.replace(/\s+/g, " ").slice(0, 300);
  let host = "";
  try { host = new URL(endpoint.baseUrl).host; } catch { /* no host */ }
  console.warn(`[ai] ${what} failed: ${res.status} host=${host} model=${endpoint.model} ${excerpt}`.trim());
}

export type AiEndpoint = { baseUrl: string; key: string | undefined; model: string };

const setting = (name: string) => process.env[name]?.trim() || undefined;

/** An https base URL (http only for localhost), without a trailing slash; undefined if invalid. */
function baseUrl(value: string | undefined): string | undefined {
  if (!value) return VERCEL_AI_GATEWAY;
  try {
    const url = new URL(value);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return undefined;
    if (url.username || url.password || url.search || url.hash) return undefined;
    return url.href.replace(/\/+$/, "");
  } catch {
    return undefined;
  }
}

/**
 * Chat settings. AI_BASE_URL, AI_API_KEY and AI_MODEL pick any OpenAI-compatible provider.
 * Each key goes only to its own host: AI_API_KEY only when AI_BASE_URL is set, and the older
 * AI_GATEWAY_API_KEY (and AI_GATEWAY_MODEL) only to the Vercel AI Gateway. An invalid base URL
 * leaves no key, so nothing is sent.
 */
export function chatEndpoint(): AiEndpoint {
  const explicit = setting("AI_BASE_URL");
  const url = baseUrl(explicit);
  const vercel = url === VERCEL_AI_GATEWAY;
  const openCode = url === OPENCODE_GO_BASE_URL;
  const key = openCode
    ? setting("OPENCODE_GO_API_KEY") ?? setting("OPENCODE_API_KEY") ?? setting("AI_API_KEY")
    : setting("AI_API_KEY");
  const model = openCode
    ? setting("OPENCODE_GO_MODEL") ?? setting("AI_MODEL") ?? OPENCODE_GO_DEFAULT_MODEL
    : setting("AI_MODEL") ?? (vercel ? setting("AI_GATEWAY_MODEL") : undefined) ?? DEFAULT_MODEL;
  return {
    baseUrl: url ?? "",
    key: !url ? undefined : (explicit ? key : undefined) ?? (vercel ? setting("AI_GATEWAY_API_KEY") : undefined),
    model,
  };
}

/**
 * Embedding settings for the assistant's knowledge search. They follow the chat settings
 * unless AI_EMBED_BASE_URL points elsewhere; then AI_EMBED_API_KEY is required, so the chat
 * key is never sent to a different host.
 */
export function embedEndpoint(): AiEndpoint {
  const chat = chatEndpoint();
  const own = setting("AI_EMBED_BASE_URL");
  const url = own ? baseUrl(own) : chat.baseUrl || undefined;
  const ownKey = setting("AI_EMBED_API_KEY");
  return {
    baseUrl: url ?? "",
    key: !url ? undefined : ownKey ?? (url === chat.baseUrl ? chat.key : undefined),
    model: setting("AI_EMBED_MODEL") ?? (url === VERCEL_AI_GATEWAY ? setting("AI_GATEWAY_EMBED_MODEL") : undefined) ?? DEFAULT_EMBED_MODEL,
  };
}
const TIMEOUT_MS = 6000;
/** Polished reasons are optional and the whole match list waits for them, so give up sooner. */
const RATIONALE_TIMEOUT_MS = 2500;

export type RationaleItem = {
  id: string; title: string; category: string | null; rationale: string; locked: boolean;
};

function stripFences(s: string): string {
  const t = s.trim();
  if (t.startsWith("```")) return t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return t;
}

export async function enhanceRationales(items: RationaleItem[]): Promise<Record<string, string> | null> {
  const endpoint = chatEndpoint();
  const { baseUrl: base, key, model } = endpoint;
  if (!key || items.length === 0) return null;

  const sys =
    "你是香港 KOC 平台的文案助手。每個任務有一句『建議理由』草稿，請改寫成更自然、簡潔的繁體中文書面語短句" +
    "（每句 20 字以內，不要使用廣東話口語），保留原意（包括 🔒 升級提示）。只回覆一個 JSON 物件：key 是任務 id，" +
    "value 是改寫後的句子，不要有其他文字。";
  const user = JSON.stringify(
    items.map((i) => ({ id: i.id, title: i.title, category: i.category, draft: i.rationale, locked: i.locked })),
  );

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RATIONALE_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: { ...openCodeHeaders(base), Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: sys }, { role: "user", content: user }],
        temperature: 0.4,
        stream: false,
      }),
    });
    if (!res.ok) { await logProviderFailure("chat", res, endpoint); return null; }
    const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string") return null;
    const parsed = JSON.parse(stripFences(content)) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string" && v.trim()) out[k] = v.trim();
    }
    return Object.keys(out).length ? out : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export type HookPlatform = "instagram" | "xiaohongshu" | "tiktok" | "youtube";

const PLATFORM_TONE: Record<HookPlatform, string> = {
  instagram: "Instagram：精緻、短句、可加 emoji",
  xiaohongshu: "小紅書：種草口吻、標題黨、實用感",
  tiktok: "TikTok：快節奏、頭三秒就要鈎住觀眾",
  youtube: "YouTube：似影片開場白、引起好奇",
};

/** Best-effort AI rewrite of the 5 template hooks, toned for the target platform. Returns the
 *  rewritten 5 (same angles, same order) or null on any problem (no key / non-2xx / timeout /
 *  parse / shape mismatch) so the caller keeps the deterministic templates. Never throws. */
export async function enhanceHooks(input: {
  hooks: Hook[];
  platform: HookPlatform;
  title: string;
  category: string | null;
  description: string | null;
}): Promise<Hook[] | null> {
  const endpoint = chatEndpoint();
  const { baseUrl: base, key, model } = endpoint;
  if (!key || input.hooks.length === 0) return null;

  const sys =
    "你是香港 KOC 平台的內容文案助手。下面有 5 句『內容鈎子』草稿，每句有一個 angle。" +
    `請按目標平台語氣改寫得更吸引，使用自然、簡潔的繁體中文書面語，不要使用廣東話口語（每句 30 字以內），平台語氣：${PLATFORM_TONE[input.platform]}。` +
    '必須保留同樣的 5 個 angle 及次序。只回覆一個 JSON 陣列，每個元素是 {"angle":..., "text":...}，不要有其他文字。';
  const user = JSON.stringify({ title: input.title, category: input.category, description: input.description, hooks: input.hooks });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: { ...openCodeHeaders(base), Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: sys }, { role: "user", content: user }],
        temperature: 0.7,
        stream: false,
      }),
    });
    if (!res.ok) { await logProviderFailure("chat", res, endpoint); return null; }
    const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string") return null;
    const parsed = JSON.parse(stripFences(content)) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== input.hooks.length) return null;
    const out: Hook[] = [];
    for (let i = 0; i < parsed.length; i++) {
      const item = parsed[i] as { angle?: unknown; text?: unknown };
      const angle = input.hooks[i].angle;
      if (item?.angle !== angle || typeof item.text !== "string" || !item.text.trim()) return null;
      out.push({ angle, text: item.text.trim() });
    }
    return out;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// --- assistant additions -------------------------------------------------

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?: string;
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
}
export interface ToolDef {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}
export interface ToolCall { id: string; name: string; arguments: string; }
export type ChatUsage = Readonly<{
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}>;

function tokenCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : undefined;
}

function parseChatUsage(value: unknown): ChatUsage | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const inputTokens = tokenCount(raw.prompt_tokens) ?? tokenCount(raw.input_tokens);
  const outputTokens = tokenCount(raw.completion_tokens) ?? tokenCount(raw.output_tokens);
  const totalTokens = tokenCount(raw.total_tokens);
  if (inputTokens === undefined && outputTokens === undefined && totalTokens === undefined) return undefined;
  return {
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
  };
}

function required(endpoint: AiEndpoint, what: string): AiEndpoint & { key: string } {
  if (!endpoint.key) throw new Error(`${what} is not configured: set AI_API_KEY (or AI_GATEWAY_API_KEY) and a valid AI_BASE_URL`);
  return endpoint as AiEndpoint & { key: string };
}

/** Embed texts via the configured provider. Throws on failure (callers decide how to degrade). */
export async function embedTexts(texts: string[], signal?: AbortSignal): Promise<number[][]> {
  const endpoint = required(embedEndpoint(), "AI embeddings");
  const { baseUrl: base, key, model } = endpoint;
  const res = await fetch(`${base}/embeddings`, {
    method: "POST",
    signal,
    headers: { ...openCodeHeaders(base), Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, input: texts }),
  });
  if (!res.ok) {
    await logProviderFailure("embeddings", res, endpoint);
    throw new Error(`embeddings failed: ${res.status}`);
  }
  const json = (await res.json()) as { data: Array<{ embedding: number[] }> };
  return json.data.map((d) => d.embedding);
}

export type ChatCompletionOptions = {
  signal?: AbortSignal;
  messages: ChatMessage[];
  tools?: ToolDef[];
  temperature?: number;
  onDelta?: (text: string) => void | Promise<void>;
  headers?: Readonly<Record<string, string>>;
  /** Stable conversation or request ID used by providers that route on a session header. */
  sessionId?: string;
};

/** Chat completion against one explicit endpoint. Callers control which provider receives the key. */
export async function chatCompleteAt(
  endpoint: AiEndpoint & { key: string },
  opts: ChatCompletionOptions,
): Promise<{ content: string | null; toolCalls: ToolCall[]; usage?: ChatUsage }> {
  const { baseUrl: base, key, model } = endpoint;
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    signal: opts.signal,
    headers: {
      ...openCodeHeaders(endpoint.baseUrl),
      ...(opts.headers ?? {}),
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: opts.messages,
      tools: opts.tools,
      temperature: opts.temperature ?? 0.3,
      stream: Boolean(opts.onDelta),
    }),
  });
  if (!res.ok) {
    await logProviderFailure("chat", res, endpoint);
    throw new Error(`chat failed: ${res.status}`);
  }
  if (!opts.onDelta) {
    const json = (await res.json()) as {
      choices: Array<{ message: { content: string | null; tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }> } }>;
      usage?: unknown;
    };
    const msg = json.choices[0]?.message;
    const usage = parseChatUsage(json.usage);
    return {
      content: msg?.content ?? null,
      toolCalls: (msg?.tool_calls ?? []).map((t) => ({ id: t.id, name: t.function.name, arguments: t.function.arguments })),
      ...(usage ? { usage } : {}),
    };
  }
  const body = res.body;
  if (!body) throw new Error("chat stream missing body");
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const toolCalls = new Map<number, { id: string; name: string; arguments: string }>();
  let content = "";
  let buffer = "";
  let usage: ChatUsage | undefined;
  let finished = false;
  for (let ended = false; !ended;) {
    const { done, value } = await reader.read();
    ended = done;
    // The closing newline flushes a final line the provider left unterminated.
    buffer += done ? `${decoder.decode()}\n` : decoder.decode(value, { stream: true });
    let index = buffer.indexOf("\n");
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf("\n");
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") finished = true;
      if (!data || data === "[DONE]") continue;
      const chunk = JSON.parse(data) as {
        error?: unknown;
        choices?: Array<{ finish_reason?: string | null; delta?: { content?: string | null; tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }> } }>;
        usage?: unknown;
      };
      if (chunk.error) throw new Error("chat stream failed");
      if (chunk.choices?.[0]?.finish_reason) finished = true;
      usage = parseChatUsage(chunk.usage) ?? usage;
      const delta = chunk.choices?.[0]?.delta;
      if (!delta) continue;
      if (delta.content) {
        content += delta.content;
        await opts.onDelta(delta.content);
      }
      for (const [position, call] of (delta.tool_calls ?? []).entries()) {
        const key = call.index ?? position;
        const current = toolCalls.get(key) ?? { id: "", name: "", arguments: "" };
        if (call.id) current.id = call.id;
        if (call.function?.name) current.name = call.function.name;
        if (call.function?.arguments) current.arguments += call.function.arguments;
        toolCalls.set(key, current);
      }
    }
  }
  if (!finished) throw new Error("chat stream ended early");
  return {
    content: content || null,
    toolCalls: [...toolCalls.entries()].sort(([a], [b]) => a - b).map(([, call]) => call).filter((call) => call.name),
    ...(usage ? { usage } : {}),
  };
}

/** Chat completion with optional tools. Streams text deltas when onDelta is provided. Throws on failure. */
export async function chatComplete(
  opts: ChatCompletionOptions,
): Promise<{ content: string | null; toolCalls: ToolCall[]; usage?: ChatUsage }> {
  const endpoint = required(chatEndpoint(), "AI chat");
  const { sessionId, ...request } = opts;
  if (endpoint.baseUrl === OPENCODE_GO_BASE_URL) {
    const session = sessionId?.trim();
    if (!session || session.length > 128 || /[\s\r\n]/.test(session)) {
      throw new Error("OpenCode Go requires a valid session ID in x-opencode-session.");
    }
    return chatCompleteAt(endpoint, {
      ...request,
      headers: {
        ...request.headers,
        ...openCodeHeaders(endpoint.baseUrl, session),
      },
    });
  }
  return chatCompleteAt(endpoint, request);
}
