import { DEFAULT_SUMMARY_LIMIT, MAX_SUMMARY_LIMIT, MIN_SUMMARY_LIMIT } from './summary';
import { pruneSummaryCache, summaryCacheKey, SUMMARY_CACHE_STORAGE_KEY, type SummaryCache } from './summary-cache';

const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:43171';
const activeRequests = new Map<string, AbortController>();
const trustedStorage = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
let cacheQueue: Promise<unknown> = Promise.resolve();

function cacheTransaction<T>(update: (cache: SummaryCache) => T): Promise<T> {
  const run = async (): Promise<T> => {
    await trustedStorage;
    const stored = await chrome.storage.local.get(SUMMARY_CACHE_STORAGE_KEY);
    const cache = pruneSummaryCache(stored[SUMMARY_CACHE_STORAGE_KEY], Date.now());
    const result = update(cache);
    await chrome.storage.local.set({ [SUMMARY_CACHE_STORAGE_KEY]: pruneSummaryCache(cache, Date.now()) });
    return result;
  };
  const result = cacheQueue.then(run, run);
  cacheQueue = result.catch(() => {});
  return result;
}

type Settings = { bridgeUrl: string; bridgeToken: string; model: string; summaryLimit: number };

async function settings(): Promise<Settings> {
  await trustedStorage;
  const stored = await chrome.storage.local.get(['bridgeUrl', 'bridgeToken', 'model', 'summaryLimit']);
  const limit = stored.summaryLimit;
  return {
    bridgeUrl: typeof stored.bridgeUrl === 'string' ? stored.bridgeUrl : DEFAULT_BRIDGE_URL,
    bridgeToken: typeof stored.bridgeToken === 'string' ? stored.bridgeToken : '',
    model: typeof stored.model === 'string' ? stored.model : '',
    summaryLimit: typeof limit === 'number' && Number.isInteger(limit) && limit >= MIN_SUMMARY_LIMIT && limit <= MAX_SUMMARY_LIMIT
      ? limit : DEFAULT_SUMMARY_LIMIT,
  };
}

function bridgeUrl(raw: string, path: string): string {
  const url = new URL(raw);
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Bridge address must be an HTTP localhost URL, such as http://127.0.0.1:43171.');
  }
  return new URL(path, url).href;
}

async function bridgeRequest(path: string, config: Settings, signal?: AbortSignal, body?: object): Promise<unknown> {
  if (!config.bridgeToken) throw new Error('Enter the bridge token in extension options.');
  let response: Response;
  try {
    response = await fetch(bridgeUrl(config.bridgeUrl, path), {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${config.bridgeToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw new Error('Summary request cancelled.');
    throw new Error('Cannot reach the local bridge. Start it with npm run bridge and check the address in extension options.');
  }
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = result && typeof result === 'object' && 'error' in result && typeof result.error === 'string'
      ? result.error : `Bridge returned HTTP ${response.status}.`;
    throw new Error(message);
  }
  return result;
}

async function handle(message: unknown): Promise<unknown> {
  if (!message || typeof message !== 'object' || !('type' in message)) return { ok: false, error: 'Invalid message.' };
  if (message.type === 'fold:get' && 'key' in message && typeof message.key === 'string' && message.key.startsWith('gfm-fold:v1:')) {
    await trustedStorage;
    const value: unknown = (await chrome.storage.local.get(message.key))[message.key];
    return { ok: true, ids: Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [] };
  }
  if (message.type === 'fold:set' && 'key' in message && typeof message.key === 'string' && message.key.startsWith('gfm-fold:v1:') && 'ids' in message && Array.isArray(message.ids)) {
    await trustedStorage;
    await chrome.storage.local.set({ [message.key]: message.ids.filter((id): id is string => typeof id === 'string') });
    return { ok: true };
  }
  if (message.type === 'summary:settings') return { ok: true, limit: (await settings()).summaryLimit };
  if (message.type === 'summary:open-settings') {
    await chrome.runtime.openOptionsPage();
    return { ok: true };
  }
  if (message.type === 'models:list') {
    const result = await bridgeRequest('/models', await settings());
    return { ok: true, result };
  }
  if (message.type === 'summary:cancel' && 'requestId' in message && typeof message.requestId === 'string') {
    activeRequests.get(message.requestId)?.abort();
    return { ok: true };
  }
  if (message.type === 'summary:start' && 'requestId' in message && typeof message.requestId === 'string' && 'text' in message && typeof message.text === 'string' && 'documentUrl' in message && typeof message.documentUrl === 'string' && 'sectionId' in message && typeof message.sectionId === 'string') {
    const controller = new AbortController();
    activeRequests.set(message.requestId, controller);
    const timeout = setTimeout(() => controller.abort(), 120_000);
    try {
      const config = await settings();
      if (!message.text.trim() || message.text.length > config.summaryLimit) throw new Error('Summary text exceeds the configured limit.');
      const key = await summaryCacheKey({ text: message.text, documentUrl: message.documentUrl, sectionId: message.sectionId, model: config.model, bridgeUrl: config.bridgeUrl, bridgeToken: config.bridgeToken });
      if (controller.signal.aborted) throw new Error('Summary request cancelled.');
      if (!('force' in message && message.force === true)) {
        const cached = await cacheTransaction(cache => {
          const entry = cache[key];
          if (entry) entry.lastAccessed = Date.now();
          return entry?.summary;
        }).catch(() => undefined);
        if (controller.signal.aborted) throw new Error('Summary request cancelled.');
        if (cached) return { ok: true, summary: cached, cached: true };
      }
      const result = await bridgeRequest('/summarize', config, controller.signal, { text: message.text, model: config.model });
      if (!result || typeof result !== 'object' || !('summary' in result) || typeof result.summary !== 'string' || !result.summary.trim()) {
        throw new Error('Bridge returned an empty summary.');
      }
      const summary = result.summary;
      if (controller.signal.aborted) throw new Error('Summary request cancelled.');
      await cacheTransaction(cache => {
        if (!controller.signal.aborted) cache[key] = { summary, createdAt: Date.now(), lastAccessed: Date.now() };
      }).catch(() => {});
      if (controller.signal.aborted) throw new Error('Summary request cancelled.');
      return { ok: true, summary, cached: false };
    } finally {
      clearTimeout(timeout);
      activeRequests.delete(message.requestId);
    }
  }
  return { ok: false, error: 'Unknown message.' };
}

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  void handle(message).then(sendResponse, error => sendResponse({ ok: false, error: error instanceof Error ? error.message : 'Unexpected extension error.' }));
  return true;
});
