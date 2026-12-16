import { randomUUID } from "node:crypto";
import { chatCompleteAt } from "../llm.js";
import type { AssistantProvider } from "./chat.js";

export const OPENCODE_GO_BASE_URL = "https://opencode.ai/inference/go/openai/v1";
export const OPENCODE_GO_DEFAULT_MODEL = "deepseek-v4.1-flash";
export const OPENCODE_GO_USER_AGENT = "Adfocate-Studio-Shadow-Evaluation/1.0";
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;

function apiKey(value: string): string {
  const key = value.trim();
  if (!key || key.length > 512 || /\s/.test(key)) {
    throw new Error("OpenCode Go API key is missing or invalid.");
  }
  return key;
}

function modelName(value: string | undefined): string {
  const model = value?.trim() || OPENCODE_GO_DEFAULT_MODEL;
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/.test(model)) {
    throw new Error("OpenCode Go model is invalid.");
  }
  return model;
}

/**
 * Explicit transport for local planner evaluation. It uses the fixed OpenCode Go endpoint and
 * ignores Vercel Gateway settings. Production never imports this module.
 */
export function createOpenCodeGoProvider(input: { apiKey: string; model?: string; sessionId?: string }): AssistantProvider {
  const endpoint = {
    baseUrl: OPENCODE_GO_BASE_URL,
    key: apiKey(input.apiKey),
    model: modelName(input.model),
  };
  const configuredSession = input.sessionId?.trim();
  if (configuredSession !== undefined && !SESSION_ID.test(configuredSession)) {
    throw new Error("OpenCode Go session ID is invalid.");
  }
  const defaultSession = configuredSession || randomUUID();
  return {
    embed: async () => [],
    chat: ({ sessionId, ...opts }) => {
      const session = sessionId?.trim() || defaultSession;
      if (!SESSION_ID.test(session)) throw new Error("OpenCode Go session ID is invalid.");
      return chatCompleteAt(endpoint, {
        ...opts,
        headers: {
          "User-Agent": OPENCODE_GO_USER_AGENT,
          "x-opencode-session": session,
        },
      });
    },
  };
}

export function openCodeGoProviderFromEnv(env: NodeJS.ProcessEnv = process.env): AssistantProvider {
  const key = env.OPENCODE_GO_API_KEY?.trim() || env.OPENCODE_API_KEY?.trim() || "";
  if (!key) {
    throw new Error("OpenCode Go is not configured. Set OPENCODE_GO_API_KEY for this explicit evaluation.");
  }
  return createOpenCodeGoProvider({
    apiKey: key,
    model: env.OPENCODE_GO_MODEL,
    ...(env.OPENCODE_GO_SESSION_ID?.trim() ? { sessionId: env.OPENCODE_GO_SESSION_ID } : {}),
  });
}
