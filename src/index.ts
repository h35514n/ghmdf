import { applyVisibility, buildDocument, cleanupDocument, setAll, setDepth, type FoldDocument } from './folding';

const active = new Map<HTMLElement, Controller>();
const memory = new Map<string, string[]>();
let scanQueued = false;

function pageKind(url: URL): 'readme' | 'file' | null {
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length < 2 || ['settings', 'orgs', 'topics', 'features', 'marketplace'].includes(parts[0])) return null;
  if (parts.length === 2 || parts[2] === 'tree') return 'readme';
  if (parts[2] === 'blob' && /\.(?:md|markdown)$/i.test(parts.at(-1) ?? '')) return 'file';
  return null;
}

export function eligibleRoot(root: HTMLElement, url = new URL(location.href)): boolean {
  const host = url.hostname.toLowerCase();
  if (host !== 'github.com' && !/^[^.]+\.ghe\.com$/.test(host)) return false;
  if (url.protocol !== 'https:') return false;
  if (!root.matches('.markdown-body') || root.parentElement?.closest('.markdown-body')) return false;
  if (root.closest('.comment-body,.js-comment-body,.timeline-comment,[data-testid="issue-body"]')) return false;
  const kind = pageKind(url);
  if (kind === 'readme') return !!root.closest('#readme,[data-testid="readme"]') || root.matches('article.markdown-body[itemprop="text"]');
  return kind === 'file';
}

function keyFor(root: HTMLElement, url: URL): string {
  return `gfm-fold:v1:${url.origin}${url.pathname}:${pageKind(url)}:${Array.from(document.querySelectorAll('.markdown-body')).indexOf(root)}`;
}

async function loadState(key: string): Promise<string[]> {
  if (memory.has(key)) return memory.get(key)!;
  try {
    const stored: unknown = (await chrome.storage.local.get(key))[key];
    const ids = Array.isArray(stored) ? stored.filter((value): value is string => typeof value === 'string') : [];
    memory.set(key, ids);
    return ids;
  } catch {
    return [];
  }
}

class Controller {
  private doc?: FoldDocument;
  private toolbar?: HTMLElement;
  private observer?: MutationObserver;
  private disposed = false;

  constructor(readonly root: HTMLElement, readonly key: string) {}

  async start(): Promise<void> {
    const saved = await loadState(this.key);
    if (this.disposed || !this.root.isConnected || active.get(this.root) !== this) return;
    const doc = buildDocument(this.root);
    this.doc = doc;
    if (!doc.sections.length) {
      cleanupDocument(doc);
      this.doc = undefined;
      this.observe();
      return;
    }
    const collapsed = new Set(saved);
    for (const section of doc.sections) section.collapsed = collapsed.has(section.id);
    for (const section of doc.sections) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'gfm-fold-button';
      button.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        section.collapsed = !section.collapsed;
        applyVisibility(doc);
        this.save();
      });
      section.heading.insertBefore(button, section.heading.firstChild);
      section.button = button;
    }
    this.toolbar = this.makeToolbar(doc);
    this.root.before(this.toolbar);
    applyVisibility(doc);
    this.observe();
  }

  private makeToolbar(doc: FoldDocument): HTMLElement {
    const toolbar = document.createElement('div');
    toolbar.className = 'gfm-fold-toolbar';
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Markdown folding commands');
    const options: [string, string][] = [['', 'Folding commands'], ['collapse-all', 'Collapse all'], ['expand-all', 'Expand all']];
    for (let level = 1; level <= 6; level++) options.push([`collapse-${level}`, `Collapse at level ${level}`]);
    for (let level = 1; level <= 6; level++) options.push([`expand-${level}`, `Expand through level ${level}`]);
    for (const [value, label] of options) select.add(new Option(label, value));
    select.addEventListener('change', () => {
      const action = select.value;
      if (action === 'collapse-all') setAll(doc, true);
      else if (action === 'expand-all') setAll(doc, false);
      else if (action.startsWith('collapse-')) setDepth(doc, Number(action.slice(9)));
      else if (action.startsWith('expand-')) setDepth(doc, Number(action.slice(7)) + 1);
      select.value = '';
      this.save();
    });
    toolbar.append(select);
    return toolbar;
  }

  private save(): void {
    if (!this.doc) return;
    const ids = this.doc.sections.filter(section => section.collapsed).map(section => section.id);
    memory.set(this.key, ids);
    void chrome.storage.local.set({ [this.key]: ids }).catch(() => {});
  }

  private observe(): void {
    this.observer = new MutationObserver(records => {
      const changed = records.some(record => {
        if (record.type === 'characterData') return !record.target.parentElement?.closest('.gfm-fold-button');
        return [...record.addedNodes, ...record.removedNodes].some(node =>
          !(node instanceof HTMLElement && (node.matches('.gfm-fold-button,.gfm-fold-text') || node.closest('.gfm-fold-button')))
        );
      });
      if (changed) queueMicrotask(() => {
        if (this.disposed || active.get(this.root) !== this) return;
        this.dispose();
        active.delete(this.root);
        scheduleScan();
      });
    });
    this.observer.observe(this.root, { childList: true, characterData: true, subtree: true });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.observer?.disconnect();
    this.toolbar?.remove();
    if (this.doc) cleanupDocument(this.doc);
  }
}

function scan(): void {
  scanQueued = false;
  const url = new URL(location.href);
  for (const [root, controller] of active) {
    if (!root.isConnected || !eligibleRoot(root, url) || controller.key !== keyFor(root, url)) {
      controller.dispose();
      active.delete(root);
    }
  }
  for (const root of document.querySelectorAll<HTMLElement>('.markdown-body')) {
    if (!eligibleRoot(root, url) || active.has(root)) continue;
    const controller = new Controller(root, keyFor(root, url));
    active.set(root, controller);
    void controller.start();
  }
}

function scheduleScan(): void {
  if (scanQueued) return;
  scanQueued = true;
  queueMicrotask(scan);
}

export function startExtension(): void {
  if (!document.body) return;
  new MutationObserver(scheduleScan).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('popstate', scheduleScan);
  window.addEventListener('pageshow', scheduleScan);
  document.addEventListener('turbo:load', scheduleScan);
  scheduleScan();
}

if (typeof chrome !== 'undefined' && chrome.storage?.local) startExtension();
