/** Provider-neutral growth evidence. Raw provider output is normalized before display. */
export const GROWTH_SIGNAL_LOCALES = ["zh-HK", "en-HK"] as const;
export type GrowthSignalLocale = (typeof GROWTH_SIGNAL_LOCALES)[number];
export type GrowthSignalKind = "topic" | "keyword" | "question";
export type GrowthSignalDirection = "rising" | "steady" | "falling";

export type GrowthSignalMeasure =
  | Readonly<{ name: "search_volume"; value: number; unit: "queries" }>
  | Readonly<{ name: "relative_interest"; value: number; unit: "index" }>
  | Readonly<{ name: "rank"; value: number; unit: "position" }>
  | Readonly<{ name: "mention_count"; value: number; unit: "mentions" }>;

export type GrowthSignalSource = Readonly<{
  provider: string;
  dataset: string;
  query: string;
  url: string | null;
}>;

export type GrowthSignalItem = Readonly<{
  kind: GrowthSignalKind;
  label: string;
  locale: GrowthSignalLocale;
  region: string;
  windowStart: string;
  windowEnd: string;
  observedAt: string;
  source: GrowthSignalSource;
  measure: GrowthSignalMeasure;
  direction: GrowthSignalDirection | null;
  sampleSize: number | null;
  limitation: string | null;
  stale: boolean;
}>;

export type CreatorGrowthSignals = Readonly<
  | { state: "unavailable" }
  | { state: "available"; items: readonly GrowthSignalItem[] }
>;

export type GrowthSignalAudience = Readonly<{
  locale: GrowthSignalLocale;
  region: string;
  interests: readonly string[];
}>;

type NormalizedSignal = GrowthSignalItem & Readonly<{ topics: readonly string[]; dedupe: string }>;
type Row = Record<string, unknown>;

const KINDS: readonly GrowthSignalKind[] = ["topic", "keyword", "question"];
const DIRECTIONS: readonly GrowthSignalDirection[] = ["rising", "steady", "falling"];
const LOCALES = new Set<string>(GROWTH_SIGNAL_LOCALES);
const COUNT_LIMIT = 1_000_000_000_000;
const WINDOW_LIMIT_MS = 366 * 24 * 60 * 60 * 1000;
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;
const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_OBSERVATIONS = 100;
const MAX_ITEMS_PER_AUDIENCE = 3;

function isRow(value: unknown): value is Row {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function clean(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const visible = value.normalize("NFC").replace(/\p{C}/gu, " ").replace(/\s+/g, " ").trim();
  return Array.from(visible).slice(0, max).join("").trim();
}
function when(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}
function boundedInteger(value: unknown, minimum: number, maximum: number): number | null {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value) && value >= minimum && value <= maximum
    ? value : null;
}
function normalizedRegion(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const region = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(region) ? region : null;
}
function normalizeTopic(value: unknown): string | null {
  const topic = clean(value, 40).toLocaleLowerCase("en");
  return topic || null;
}
function uniqueTopics(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const output: string[] = [];
  for (const entry of value.slice(0, 24)) {
    const topic = normalizeTopic(entry);
    if (topic && !output.includes(topic)) output.push(topic);
  }
  return output.slice(0, 12);
}
function publicSourceUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim() || value.length > 2048) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    const normalized = parsed.origin + parsed.pathname;
    return normalized.length <= 2048 ? normalized : null;
  } catch { return null; }
}
function normalizeSource(value: unknown): GrowthSignalSource | null {
  if (!isRow(value)) return null;
  const provider = clean(value.provider, 80);
  const dataset = clean(value.dataset, 100);
  const query = clean(value.query, 160);
  if (!provider || !dataset || !query) return null;
  return { provider, dataset, query, url: publicSourceUrl(value.url) };
}
function normalizeMeasure(value: unknown): GrowthSignalMeasure | null {
  if (!isRow(value) || typeof value.name !== "string" || typeof value.unit !== "string") return null;
  if (value.name === "search_volume" && value.unit === "queries") {
    const amount = boundedInteger(value.value, 0, COUNT_LIMIT);
    return amount === null ? null : { name: "search_volume", value: amount, unit: "queries" };
  }
  if (value.name === "mention_count" && value.unit === "mentions") {
    const amount = boundedInteger(value.value, 0, COUNT_LIMIT);
    return amount === null ? null : { name: "mention_count", value: amount, unit: "mentions" };
  }
  if (value.name === "rank" && value.unit === "position") {
    const amount = boundedInteger(value.value, 1, 1_000_000_000);
    return amount === null ? null : { name: "rank", value: amount, unit: "position" };
  }
  if (value.name === "relative_interest" && value.unit === "index" &&
    typeof value.value === "number" && Number.isFinite(value.value) && value.value >= 0 && value.value <= 100) {
    return { name: "relative_interest", value: value.value, unit: "index" };
  }
  return null;
}
function normalizeObservation(value: unknown, now: number): NormalizedSignal | null {
  if (!isRow(value) || typeof value.kind !== "string" || !KINDS.includes(value.kind as GrowthSignalKind)) return null;
  if (typeof value.locale !== "string" || !LOCALES.has(value.locale)) return null;
  const label = clean(value.label, 100);
  const topics = uniqueTopics(value.topics);
  const region = normalizedRegion(value.region);
  const source = normalizeSource(value.source);
  const measure = normalizeMeasure(value.measure);
  const windowStart = when(value.windowStart);
  const windowEnd = when(value.windowEnd);
  const observedAt = when(value.observedAt);
  if (!label || !topics.length || !region || !source || !measure || windowStart === null || windowEnd === null || observedAt === null) return null;
  if (windowStart > windowEnd || windowEnd > observedAt || observedAt - windowStart > WINDOW_LIMIT_MS || observedAt > now + FUTURE_TOLERANCE_MS) return null;
  const hasSample = value.sampleSize !== undefined && value.sampleSize !== null;
  const sampleSize = hasSample ? boundedInteger(value.sampleSize, 0, COUNT_LIMIT) : null;
  if (hasSample && sampleSize === null) return null;
  const direction = typeof value.direction === "string" && DIRECTIONS.includes(value.direction as GrowthSignalDirection)
    ? value.direction as GrowthSignalDirection : null;
  const limitation = clean(value.limitation, 320) || null;
  const locale = value.locale as GrowthSignalLocale;
  const sourceValue = source;
  const normalized: GrowthSignalItem = {
    kind: value.kind as GrowthSignalKind, label, locale, region,
    windowStart: new Date(windowStart).toISOString(), windowEnd: new Date(windowEnd).toISOString(), observedAt: new Date(observedAt).toISOString(),
    source: sourceValue, measure, direction, sampleSize, limitation, stale: now - observedAt > STALE_AFTER_MS,
  };
  const dedupe = [normalized.kind, normalized.locale, normalized.region, normalized.label.toLocaleLowerCase("en"),
    sourceValue.provider.toLocaleLowerCase("en"), sourceValue.dataset.toLocaleLowerCase("en"), measure.name].join("|");
  return { ...normalized, topics, dedupe };
}

/**
 * Normalizes untrusted observations, then keeps only bounded evidence that matches
 * the requested locale, region and stated creator interests. Provider order is preserved.
 */
export function buildCreatorGrowthSignals(
  observations: unknown,
  audiences: readonly GrowthSignalAudience[],
  generatedAt: string,
): CreatorGrowthSignals {
  const now = when(generatedAt);
  if (now === null || !Array.isArray(observations) || !Array.isArray(audiences) || !audiences.length) return { state: "unavailable" };
  const normalized = observations.slice(0, MAX_OBSERVATIONS)
    .map(value => normalizeObservation(value, now))
    .filter((value): value is NormalizedSignal => value !== null);
  if (!normalized.length) return { state: "unavailable" };

  const selected: GrowthSignalItem[] = [];
  const seen = new Set<string>();
  const coveredAudiences = new Set<string>();
  for (const audience of audiences) {
    if (!isRow(audience) || !LOCALES.has(String(audience.locale))) continue;
    const region = normalizedRegion(audience.region);
    if (!region) continue;
    const audienceKey = String(audience.locale) + "|" + region;
    if (coveredAudiences.has(audienceKey)) continue;
    coveredAudiences.add(audienceKey);
    const interests = uniqueTopics(audience.interests);
    if (!interests.length) continue;
    let kept = 0;
    for (const item of normalized) {
      if (kept >= MAX_ITEMS_PER_AUDIENCE) break;
      if (item.locale !== audience.locale || item.region !== region || !item.topics.some(topic => interests.includes(topic))) continue;
      const selectionKey = audienceKey + "|" + item.dedupe;
      if (seen.has(selectionKey)) continue;
      seen.add(selectionKey);
      selected.push({
        kind: item.kind, label: item.label, locale: item.locale, region: item.region,
        windowStart: item.windowStart, windowEnd: item.windowEnd, observedAt: item.observedAt, source: item.source,
        measure: item.measure, direction: item.direction, sampleSize: item.sampleSize, limitation: item.limitation, stale: item.stale,
      });
      kept += 1;
    }
  }
  return selected.length ? { state: "available", items: selected } : { state: "unavailable" };
}