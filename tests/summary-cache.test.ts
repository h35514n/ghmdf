import { describe, expect, it } from 'vitest';
import { pruneSummaryCache, summaryCacheKey, SUMMARY_CACHE_MAX_BYTES, SUMMARY_CACHE_MAX_ENTRIES, SUMMARY_CACHE_TTL_MS } from '../src/summary-cache';

const base = { text: '# Section\n\nBody', documentUrl: 'https://github.com/owner/repo', sectionId: 'github:section', model: 'model-a', bridgeUrl: 'http://127.0.0.1:43171', bridgeToken: 'token-a' };

describe('summary cache', () => {
  it('keys by exact filtered text, section, model, and bridge identity', async () => {
    const key = await summaryCacheKey(base);
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    expect(await summaryCacheKey({ ...base })).toBe(key);
    for (const field of ['text', 'documentUrl', 'sectionId', 'model', 'bridgeUrl', 'bridgeToken'] as const) {
      expect(await summaryCacheKey({ ...base, [field]: `${base[field]}-changed` })).not.toBe(key);
    }
  });

  it('expires old entries and keeps the 100 most recently used', () => {
    const now = 2_000_000_000;
    const raw = Object.fromEntries(Array.from({ length: SUMMARY_CACHE_MAX_ENTRIES + 2 }, (_, i) =>
      [i.toString(16).padStart(64, '0'), { summary: `Result ${i}`, createdAt: now - 1_000, lastAccessed: now - i }]
    ));
    raw['f'.repeat(64)] = { summary: 'Expired', createdAt: now - SUMMARY_CACHE_TTL_MS, lastAccessed: now };
    const cache = pruneSummaryCache(raw, now);
    expect(Object.keys(cache)).toHaveLength(SUMMARY_CACHE_MAX_ENTRIES);
    expect(cache['0'.repeat(64)]).toBeDefined();
    expect(cache[(SUMMARY_CACHE_MAX_ENTRIES + 1).toString(16).padStart(64, '0')]).toBeUndefined();
    expect(cache['f'.repeat(64)]).toBeUndefined();
  });

  it('enforces a byte bound and discards malformed entries', () => {
    const now = Date.now();
    const raw = {
      ['a'.repeat(64)]: { summary: 'A'.repeat(SUMMARY_CACHE_MAX_BYTES), createdAt: now, lastAccessed: now },
      ['b'.repeat(64)]: { summary: 'Useful', createdAt: now, lastAccessed: now - 1 },
      invalid: { summary: 'Bad', createdAt: now, lastAccessed: now },
    };
    const cache = pruneSummaryCache(raw, now);
    expect(cache['a'.repeat(64)]).toBeUndefined();
    expect(cache['b'.repeat(64)]?.summary).toBe('Useful');
    expect(cache.invalid).toBeUndefined();
  });
});
