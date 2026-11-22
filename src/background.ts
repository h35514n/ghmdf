import { DEFAULT_SUMMARY_LIMIT, MAX_SUMMARY_LIMIT, MIN_SUMMARY_LIMIT } from './summary';
import { pruneSummaryCache, summaryCacheKey, SUMMARY_CACHE_STORAGE_KEY, type SummaryCache } from './summary-cache';

const NATIVE_HOST = 'com.gfm_fold.host';
const activeRequests = new Map<string, AbortController>();
const trustedStorage = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
void trustedStorage.then(() => chrome.storage.local.remove(['bridgeUrl', 'bridgeToken'])).catch(() => {});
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

type Settings = { model: string; summaryLimit: number };

async function settings(): Promise<Settings> {
  await trustedStorage;
  const stored = await chrome.storage.local.get(['model', 'summaryLimit']);
  const limit = stored.summaryLimit;
  return {
    model: typeof stored.model === 'string' ? stored.model : '',
    summaryLimit: typeof limit === 'number' && Number.isInteger(limit) && limit >= MIN_SUMMARY_LIMIT && limit <= MAX_SUMMARY_LIMIT
      ? limit : DEFAULT_SUMMARY_LIMIT,
  };
}

function nativeRequest(message: object, signal?: AbortSignal): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason); return; }
    let port: chrome.runtime.Port;
    try { port = chrome.runtime.connectNative(NATIVE_HOST); }
    catch { reject(new Error('Copilot helper is unavailable. Run the macOS setup command.')); return; }
    let settled = false;
    const finish = (error?: Error, result?: Record<string, unknown>) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      clearTimeout(timeout);
      port.disconnect();
      if (error) reject(error);
      else resolve(result!);
    };
    const onAbort = () => finish(signal?.reason instanceof Error ? signal.reason : new Error('Summary request cancelled.'));
    const timeout = signal ? undefined : setTimeout(() => finish(new Error('Copilot helper timed out.')), 30_000);
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) { onAbort(); return; }
    port.onMessage.addListener((value: unknown) => {
      if (!value || typeof value !== 'object' || !('ok' in value) || typeof value.ok !== 'boolean') {
        finish(new Error('Copilot helper returned an invalid response.'));
        return;
      }
      const result = value as Record<string, unknown>;
      if (result.ok) finish(undefined, result);
      else finish(new Error(typeof result.error === 'string' ? result.error : 'Copilot request failed.'));
    });
    port.onDisconnect.addListener(() => {
      if (!settled) finish(new Error('Copilot helper is unavailable. Run the macOS setup command and check Copilot sign-in.'));
    });
    try { port.postMessage(message); }
    catch { finish(new Error('Could not send a request to the Copilot helper.')); }
  });
}

function trustedSender(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id || !sender.url) return false;
  if (sender.url.startsWith(chrome.runtime.getURL(''))) return true;
  try {
    const url = new URL(sender.url);
    return url.protocol === 'https:' && (url.hostname === 'github.com' || /^[^.]+\.ghe\.com$/.test(url.hostname));
  } catch { return false; }
}

async function handle(message: unknown, sender: chrome.runtime.MessageSender): Promise<unknown> {
  if (!trustedSender(sender)) return { ok: false, error: 'Untrusted message sender.' };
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
    const result = await nativeRequest({ type: 'models' });
    return { ok: true, result: { models: result.models } };
  }
  if (message.type === 'summary:check-connection') {
    const result = await nativeRequest({ type: 'health' });
    return { ok: true, models: result.models };
  }
  if (message.type === 'summary:cancel' && 'requestId' in message && typeof message.requestId === 'string') {
    activeRequests.get(message.requestId)?.abort();
    return { ok: true };
  }
  if (message.type === 'summary:start' && 'requestId' in message && typeof message.requestId === 'string' && 'text' in message && typeof message.text === 'string' && 'documentUrl' in message && typeof message.documentUrl === 'string' && 'sectionId' in message && typeof message.sectionId === 'string') {
    const controller = new AbortController();
    activeRequests.set(message.requestId, controller);
    const timeout = setTimeout(() => controller.abort(new Error('Summary request timed out.')), 120_000);
    try {
      const config = await settings();
      if (!message.text.trim() || message.text.length > config.summaryLimit) throw new Error('Summary text exceeds the configured limit.');
      const key = await summaryCacheKey({ text: message.text, documentUrl: message.documentUrl, sectionId: message.sectionId, model: config.model });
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
      const result = await nativeRequest({ type: 'summarize', text: message.text, model: config.model }, controller.signal);
      if (!result || typeof result !== 'object' || !('summary' in result) || typeof result.summary !== 'string' || !result.summary.trim()) {
        throw new Error('Copilot helper returned an empty summary.');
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
  void handle(message, _sender).then(sendResponse, error => sendResponse({ ok: false, error: error instanceof Error ? error.message : 'Unexpected extension error.' }));
  return true;
});
