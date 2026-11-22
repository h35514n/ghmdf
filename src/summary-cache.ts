export const SUMMARY_CACHE_STORAGE_KEY = 'gfm-fold:summary-cache:v1';
export const SUMMARY_CACHE_TTL_MS = 24 * 60 * 60 * 1_000;
export const SUMMARY_CACHE_MAX_ENTRIES = 100;
export const SUMMARY_CACHE_MAX_BYTES = 1024 * 1024;
// Bump this when the bridge's summarization instructions change.
const SUMMARY_PROMPT_VERSION = 1;

export type SummaryCacheEntry = { summary: string; createdAt: number; lastAccessed: number };
export type SummaryCache = Record<string, SummaryCacheEntry>;

export async function summaryCacheKey(input: {
  text: string; documentUrl: string; sectionId: string; model: string; bridgeUrl: string; bridgeToken: string;
}): Promise<string> {
  const values = [SUMMARY_PROMPT_VERSION, input.documentUrl, input.sectionId, input.text, input.model, input.bridgeUrl, input.bridgeToken];
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(values)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function pruneSummaryCache(raw: unknown, now: number): SummaryCache {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries = Object.entries(raw).filter(([key, value]) => {
    if (!/^[a-f0-9]{64}$/.test(key) || !value || typeof value !== 'object') return false;
    const entry = value as SummaryCacheEntry;
    return typeof entry.summary === 'string' && !!entry.summary.trim() &&
      Number.isFinite(entry.createdAt) && Number.isFinite(entry.lastAccessed) &&
      entry.createdAt <= now && now - entry.createdAt < SUMMARY_CACHE_TTL_MS;
  });
  entries.sort((a, b) => b[1].lastAccessed - a[1].lastAccessed);
  const kept: SummaryCache = {};
  for (const [key, entry] of entries) {
    if (Object.keys(kept).length >= SUMMARY_CACHE_MAX_ENTRIES) break;
    kept[key] = entry;
    if (new TextEncoder().encode(JSON.stringify(kept)).length > SUMMARY_CACHE_MAX_BYTES) delete kept[key];
  }
  return kept;
}
