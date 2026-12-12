import { createContext, useContext } from "react";
import type { apiFetch } from "../api";
import type { assistantChatWithFallback } from "../assistantStream";

// Only the independent review router supplies this client. It has no session,
// access token, platform accounts, or access to the application query cache.
export type StudioReviewClient = {
  request: typeof apiFetch;
  reply: typeof assistantChatWithFallback;
};
export const StudioReview = createContext<StudioReviewClient | null>(null);
export function useStudioReview() {
  return useContext(StudioReview);
}
