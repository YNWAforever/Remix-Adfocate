/** Local DEV fixture routes only. Production API entrypoints never import this helper. */
export function isLocalStudioPlanRequest(url: string): boolean {
  return url.startsWith("/api/assistant/plans/")
    || /^\/api\/assistant\/chat(?:\/stream)?(?:[?#]|$)/.test(url)
    || /^\/api\/studio\/threads\/[^/?#]+\/context-version(?:[?#]|$)/.test(url);
}
