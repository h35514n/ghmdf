import { applyVisibility, buildDocument, cleanupDocument, setAll, type FoldDocument, type Section } from './folding';
import { extractSummary, SummaryContentError } from './summary';
import { renderSummaryMarkdown } from './summary-markdown';

const active = new Map<HTMLElement, Controller>();
const memory = new Map<string, string[]>();
let navigationController: Controller | null = null;
let scanQueued = false;

class DisplayError extends Error {}

function isEntryShortcut(event: KeyboardEvent): boolean {
  return event.code === 'KeyF' && event.altKey && event.ctrlKey && !event.shiftKey && !event.metaKey;
}

function blocksEntry(target: EventTarget | null): boolean {
  if (target instanceof Element && target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="searchbox"],[role="combobox"]')) return true;
  return [...document.querySelectorAll<HTMLElement>('dialog[open],[aria-modal="true"]')].some(element =>
    element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden'
  );
}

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

function hasOverflowAncestor(root: HTMLElement): boolean {
  for (let ancestor = root.parentElement; ancestor && ancestor !== document.documentElement; ancestor = ancestor.parentElement) {
    const style = getComputedStyle(ancestor);
    if (/auto|scroll|hidden/.test(`${style.overflowX} ${style.overflowY}`)) return true;
  }
  return false;
}

async function loadState(key: string): Promise<string[]> {
  if (memory.has(key)) return memory.get(key)!;
  try {
    const response: { ok: boolean; ids?: string[] } = await chrome.runtime.sendMessage({ type: 'fold:get', key });
    const ids = response.ok && Array.isArray(response.ids) ? response.ids : [];
    memory.set(key, ids);
    return ids;
  } catch {
    return [];
  }
}

class Controller {
  private doc?: FoldDocument;
  private toolbar?: HTMLElement;
  private navigationButton?: HTMLButtonElement;
  private guideDialog?: HTMLDialogElement;
  private summaryDialog?: HTMLDialogElement;
  private summaryBody?: HTMLElement;
  private summaryOmission?: HTMLElement;
  private summaryRegenerate?: HTMLButtonElement;
  private summaryRequestId?: string;
  private summarySection?: Section;
  private currentSection?: Section;
  private pendingPrefix: 'z' | 'g' | null = null;
  private returnFocus: HTMLElement | null = null;
  private observer?: MutationObserver;
  private layoutObserver?: ResizeObserver;
  private fixedToolbar = false;
  private disposed = false;

  private readonly alignToolbar = (): void => {
    const parent = this.root.parentElement;
    if (!this.toolbar || !parent) return;
    const parentStyle = getComputedStyle(parent);
    const parentRight = parent.getBoundingClientRect().right -
      (parseFloat(parentStyle.paddingRight) || 0) - (parseFloat(parentStyle.borderRightWidth) || 0);
    if (this.fixedToolbar) {
      const toolbarHeight = this.toolbar.getBoundingClientRect().height;
      const space = toolbarHeight + (parseFloat(getComputedStyle(this.toolbar).marginBottom) || 0);
      if (this.root.style.getPropertyValue('--gfm-fold-toolbar-space') !== `${space}px`) {
        this.root.style.setProperty('--gfm-fold-toolbar-space', `${space}px`);
      }
      const rootRect = this.root.getBoundingClientRect();
      const top = Math.min(Math.max(rootRect.top - 15, 96), rootRect.bottom - toolbarHeight);
      this.toolbar.style.top = `${top}px`;
      this.toolbar.style.right = `${Math.max(16, innerWidth - parentRight)}px`;
      return;
    }
    const overhang = Math.max(0, parentRight - this.root.getBoundingClientRect().right);
    this.toolbar.style.marginRight = `${-overhang}px`;
  };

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
    this.toolbar = this.makeToolbar();
    this.fixedToolbar = hasOverflowAncestor(this.root);
    if (this.fixedToolbar) {
      this.root.classList.add('gfm-fold-fixed-toolbar');
      this.toolbar.classList.add('gfm-fold-toolbar-fixed');
      window.addEventListener('scroll', this.alignToolbar, true);
    }
    this.root.prepend(this.toolbar);
    this.alignToolbar();
    this.layoutObserver = new ResizeObserver(this.alignToolbar);
    this.layoutObserver.observe(this.root);
    this.layoutObserver.observe(this.root.parentElement!);
    window.addEventListener('resize', this.alignToolbar);
    applyVisibility(doc);
    this.observe();
  }

  private makeToolbar(): HTMLElement {
    const toolbar = document.createElement('div');
    toolbar.className = 'gfm-fold-toolbar';
    const navigationButton = document.createElement('button');
    navigationButton.type = 'button';
    navigationButton.className = 'gfm-fold-nav-button';
    navigationButton.textContent = 'Navigate ⌃⌥F';
    navigationButton.title = 'Navigate headings (Ctrl+Alt+F)';
    navigationButton.setAttribute('aria-pressed', 'false');
    navigationButton.addEventListener('click', () => {
      if (navigationController === this) this.exitNavigation(true);
      else this.enterNavigation();
    });
    this.navigationButton = navigationButton;
    const dialog = document.createElement('dialog');
    dialog.className = 'gfm-fold-guide';
    dialog.setAttribute('aria-label', 'Fold navigation shortcuts');
    const header = document.createElement('div');
    header.className = 'gfm-fold-guide-header';
    const title = document.createElement('strong');
    title.textContent = 'Fold navigation shortcuts';
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.textContent = 'Close';
    closeButton.addEventListener('click', () => this.closeGuide());
    header.append(title, closeButton);
    const rows = document.createElement('div');
    rows.className = 'gfm-fold-guide-rows';
    const guide: [string, string][] = [
      ['j / k', 'Next / previous heading'],
      ['g g / G', 'First / last heading'],
      ['Home / End', 'First / last heading'],
      ['h', 'Collapse section or move to parent'],
      ['l', 'Expand section or move to first child'],
      ['Shift+←', 'Collapse all sections'],
      ['Shift+→', 'Expand all sections'],
      ['Enter / Space / Tab', 'Toggle section'],
      ['z o', 'Open section'],
      ['z c', 'Close section'],
      ['z r', 'Open all sections'],
      ['z m', 'Close all sections'],
      ['z a', 'Toggle section'],
      ['z O', 'Open section and descendants'],
      ['z z', 'Center selected heading'],
      ['z t', 'Place selected heading at top'],
      ['z b', 'Place selected heading at bottom'],
      ['s', 'Summarize selected section with Copilot'],
      ['?', 'Show this guide'],
      ['Esc', 'Close this guide'],
      ['Shift+Tab', 'Leave and move focus back'],
    ];
    for (const [keys, description] of guide) {
      const row = document.createElement('div');
      row.className = 'gfm-fold-nav-guide-row';
      const key = document.createElement('kbd');
      key.textContent = keys;
      const label = document.createElement('span');
      label.textContent = description;
      row.append(key, label);
      rows.append(row);
    }
    dialog.append(header, rows);
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      this.closeGuide();
    });
    this.guideDialog = dialog;
    const summaryDialog = document.createElement('dialog');
    summaryDialog.className = 'gfm-fold-summary';
    summaryDialog.setAttribute('aria-label', 'Section summary');
    const summaryHeader = document.createElement('div');
    summaryHeader.className = 'gfm-fold-summary-header';
    const summaryTitle = document.createElement('strong');
    summaryTitle.textContent = 'Section summary';
    const summaryClose = document.createElement('button');
    summaryClose.type = 'button';
    summaryClose.textContent = 'Close';
    summaryClose.addEventListener('click', () => this.closeSummary());
    summaryHeader.append(summaryTitle, summaryClose);
    const summaryOmission = document.createElement('p');
    summaryOmission.className = 'gfm-fold-summary-omission';
    const summaryBody = document.createElement('div');
    summaryBody.className = 'gfm-fold-summary-body';
    summaryBody.setAttribute('aria-live', 'polite');
    const regenerateButton = document.createElement('button');
    regenerateButton.type = 'button';
    regenerateButton.textContent = 'Regenerate';
    regenerateButton.hidden = true;
    regenerateButton.addEventListener('click', () => {
      if (this.summarySection) void this.summarize(this.summarySection, true);
    });
    const settingsButton = document.createElement('button');
    settingsButton.type = 'button';
    settingsButton.textContent = 'Summary settings';
    settingsButton.addEventListener('click', () => {
      void chrome.runtime.sendMessage({ type: 'summary:open-settings' }).then(
        (response: { ok: boolean; error?: string } | undefined) => {
          if (!response?.ok && this.summaryBody) this.summaryBody.textContent = response?.error || 'Could not open Summary settings.';
        },
        () => { if (this.summaryBody) this.summaryBody.textContent = 'Could not open Summary settings.'; },
      );
    });
    summaryDialog.append(summaryHeader, summaryOmission, summaryBody, regenerateButton, settingsButton);
    summaryDialog.addEventListener('cancel', event => { event.preventDefault(); this.closeSummary(); });
    this.summaryDialog = summaryDialog;
    this.summaryBody = summaryBody;
    this.summaryOmission = summaryOmission;
    this.summaryRegenerate = regenerateButton;
    toolbar.append(navigationButton, dialog, summaryDialog);
    return toolbar;
  }

  private closeSummary(): void {
    if (this.summaryRequestId) {
      void chrome.runtime.sendMessage({ type: 'summary:cancel', requestId: this.summaryRequestId }).catch(() => {});
      this.summaryRequestId = undefined;
    }
    if (!this.summaryDialog?.open) return;
    this.summaryDialog.close();
    this.summarySection = undefined;
    if (navigationController === this) this.currentSection?.button?.focus();
  }

  private async summarize(section: Section, force = false): Promise<void> {
    if (!this.summaryDialog || !this.summaryBody || !this.summaryOmission || !this.summaryRegenerate) return;
    const requestId = crypto.randomUUID();
    this.summaryRequestId = requestId;
    this.summarySection = section;
    this.summaryRegenerate.hidden = true;
    const spinner = document.createElement('span');
    spinner.className = 'gfm-fold-summary-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    const loading = document.createElement('span');
    loading.setAttribute('role', 'status');
    loading.textContent = 'Summarizing…';
    const progress = document.createElement('div');
    progress.className = 'gfm-fold-summary-progress';
    progress.append(spinner, loading);
    this.summaryBody.replaceChildren(progress);
    this.summaryOmission.textContent = '';
    if (!this.summaryDialog.open) this.summaryDialog.showModal();
    try {
      const settings: { ok: boolean; limit?: number; error?: string } = await chrome.runtime.sendMessage({ type: 'summary:settings' });
      if (!settings.ok || !settings.limit) throw new DisplayError(settings.error || 'Could not read Summary settings.');
      if (this.summaryRequestId !== requestId) return;
      const payload = extractSummary(section, settings.limit);
      if (payload.omittedBlocks) this.summaryOmission.textContent = `To fit your text limit, ${payload.omittedBlocks} text block${payload.omittedBlocks === 1 ? ' was' : 's were'} omitted (${payload.omittedCharacters.toLocaleString()} characters).`;
      const response: { ok: boolean; summary?: string; cached?: boolean; error?: string } = await chrome.runtime.sendMessage({ type: 'summary:start', requestId, text: payload.text, documentUrl: `${location.origin}${location.pathname}`, sectionId: section.id, force });
      if (this.summaryRequestId !== requestId) return;
      if (!response.ok || !response.summary) throw new DisplayError(response.error || 'Copilot returned no summary. Try again.');
      this.summaryBody.innerHTML = renderSummaryMarkdown(response.summary);
      this.summaryRegenerate.hidden = !response.cached;
    } catch (error) {
      if (this.summaryRequestId === requestId) this.summaryBody.textContent = error instanceof SummaryContentError || error instanceof DisplayError ? error.message : 'Could not create a summary. Try again.';
    } finally {
      if (this.summaryRequestId === requestId) this.summaryRequestId = undefined;
    }
  }

  private closeGuide(): void {
    if (!this.guideDialog?.open) return;
    this.guideDialog.close();
    if (navigationController === this) this.currentSection?.button?.focus();
  }

  private setNavigationButton(active: boolean): void {
    if (!this.navigationButton) return;
    this.navigationButton.textContent = active ? 'Exit ⎋' : 'Navigate ⌃⌥F';
    this.navigationButton.title = active ? 'Exit heading navigation' : 'Navigate headings (Ctrl+Alt+F)';
    this.navigationButton.setAttribute('aria-pressed', String(active));
  }

  get ready(): boolean {
    return !this.disposed && !!this.doc?.sections.length && this.root.isConnected;
  }

  contains(element: Element): boolean {
    return this.root.contains(element) || !!this.toolbar?.contains(element);
  }

  private visibleSections(): Section[] {
    return this.doc?.sections.filter(section =>
      section.button?.isConnected && !section.visibilityElement.classList.contains('gfm-fold-hidden')
    ) ?? [];
  }

  private startingSection(): Section | undefined {
    const visible = this.visibleSections();
    const focused = document.activeElement;
    const focusedSection = visible.find(section => section.button === focused);
    if (focusedSection) return focusedSection;
    if (focused && this.root.contains(focused)) {
      let preceding: Section | undefined;
      for (const section of visible) {
        if (section.heading === focused || !!(section.heading.compareDocumentPosition(focused) & Node.DOCUMENT_POSITION_FOLLOWING)) preceding = section;
        else break;
      }
      return preceding ?? visible[0];
    }
    return visible.find(section => section.heading.getBoundingClientRect().bottom > 0) ?? visible.at(-1);
  }

  private focusSection(section: Section): void {
    this.currentSection?.button?.classList.remove('gfm-fold-nav-current');
    this.currentSection = section;
    section.button?.classList.add('gfm-fold-nav-current');
    section.button?.focus();
  }

  private runFoldCommand(key: string, current: Section): void {
    if (!this.doc) return;
    if (key === 'o') current.collapsed = false;
    else if (key === 'c') current.collapsed = true;
    else if (key === 'a') current.collapsed = !current.collapsed;
    else if (key === 'r') for (const section of this.doc.sections) section.collapsed = false;
    else if (key === 'm') for (const section of this.doc.sections) section.collapsed = true;
    else if (key === 'O') {
      const stack = [current];
      while (stack.length) {
        const section = stack.pop()!;
        section.collapsed = false;
        stack.push(...section.children);
      }
    }
    applyVisibility(this.doc);
    this.save();
    const visible = this.visibleSections();
    let target = current;
    while (target.parent && !visible.includes(target)) target = target.parent;
    if (target !== current) this.focusSection(target);
  }

  enterNavigation(): void {
    if (!this.ready) return;
    if (navigationController && navigationController !== this) navigationController.exitNavigation(false);
    const starting = this.startingSection();
    if (!starting) return;
    if (navigationController !== this) this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    navigationController = this;
    this.setNavigationButton(true);
    this.focusSection(starting);
  }

  exitNavigation(restoreFocus: boolean): void {
    if (navigationController !== this) return;
    navigationController = null;
    this.pendingPrefix = null;
    this.setNavigationButton(false);
    this.closeGuide();
    this.closeSummary();
    this.currentSection?.button?.classList.remove('gfm-fold-nav-current');
    this.currentSection = undefined;
    const prior = this.returnFocus;
    this.returnFocus = null;
    if (restoreFocus && prior?.isConnected && !prior.closest('.gfm-fold-hidden')) prior.focus();
  }

  handleFocus(target: EventTarget | null): void {
    if (navigationController !== this) return;
    if (target instanceof Node && this.guideDialog?.contains(target)) return;
    if (target instanceof Node && this.summaryDialog?.contains(target)) return;
    if (target === this.navigationButton) return;
    const section = this.visibleSections().find(item => item.button === target);
    if (section) {
      this.currentSection?.button?.classList.remove('gfm-fold-nav-current');
      this.currentSection = section;
      section.button?.classList.add('gfm-fold-nav-current');
    } else this.exitNavigation(false);
  }

  handleNavigationKey(event: KeyboardEvent): void {
    if (navigationController !== this) return;
    if (this.guideDialog?.open) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.closeGuide();
      }
      return;
    }
    if (this.summaryDialog?.open) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.closeSummary();
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.exitNavigation(true);
      return;
    }
    if (event.key === 'Tab') {
      if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) {
        this.exitNavigation(false);
        return;
      }
      const selected = this.currentSection;
      if (!selected || document.activeElement !== selected.button) {
        this.exitNavigation(false);
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.pendingPrefix = null;
      if (!event.repeat) selected.button.click();
      return;
    }
    const current = this.currentSection;
    if (!current || document.activeElement !== current.button || !this.doc) return;
    if (event.key === '?' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.repeat) {
      event.preventDefault();
      event.stopPropagation();
      this.pendingPrefix = null;
      this.guideDialog?.showModal();
      return;
    }
    if (this.pendingPrefix === 'g') {
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
      this.pendingPrefix = null;
      if (event.key === 'g' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && !event.repeat) {
        event.preventDefault();
        event.stopPropagation();
        const first = this.visibleSections()[0];
        if (first) this.focusSection(first);
        return;
      }
    }
    if (this.pendingPrefix === 'z') {
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
      this.pendingPrefix = null;
      if (!event.altKey && !event.ctrlKey && !event.metaKey && !event.repeat && ['o', 'c', 'r', 'R', 'm', 'a', 'O', 'z', 't', 'b'].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'z') current.heading.scrollIntoView({ block: 'center', inline: 'nearest' });
        else if (event.key === 't') {
          const heading = current.heading;
          const previousMargin = heading.style.scrollMarginTop;
          heading.style.scrollMarginTop = '7rem';
          heading.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
          heading.style.scrollMarginTop = previousMargin;
        }
        else if (event.key === 'b') current.heading.scrollIntoView({ block: 'end', inline: 'nearest' });
        else this.runFoldCommand(event.key === 'R' ? 'r' : event.key, current);
        return;
      }
    }
    if (!event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.repeat && (event.key === 'z' || event.key === 'g')) {
      event.preventDefault();
      event.stopPropagation();
      this.pendingPrefix = event.key;
      return;
    }
    if (event.key === 's' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.repeat) {
      event.preventDefault();
      event.stopPropagation();
      this.pendingPrefix = null;
      void this.summarize(current);
      return;
    }
    const visible = this.visibleSections();
    const position = visible.indexOf(current);
    const key = event.key;
    let next: Section | undefined;
    if (event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && event.key === 'ArrowLeft') {
      setAll(this.doc, true);
      this.save();
      next = current;
      while (next.parent && !this.visibleSections().includes(next)) next = next.parent;
    } else if (event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && event.key === 'ArrowRight') {
      setAll(this.doc, false);
      this.save();
      next = current;
    } else if (event.key === 'G' && event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
      next = visible.at(-1);
    } else if (!event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
      if (key === 'k') next = visible[position - 1];
      else if (key === 'j') next = visible[position + 1];
      else if (key === 'Home') next = visible[0];
      else if (key === 'End') next = visible.at(-1);
      else if (key === 'h') {
        if (!current.collapsed) {
          current.collapsed = true;
          applyVisibility(this.doc);
          this.save();
        } else next = current.parent ?? undefined;
      } else if (key === 'l') {
        if (current.collapsed) {
          current.collapsed = false;
          applyVisibility(this.doc);
          this.save();
        } else next = current.children[0];
      } else return;
    } else return;
    event.preventDefault();
    event.stopPropagation();
    if (next) this.focusSection(next);
  }

  private save(): void {
    if (!this.doc) return;
    const ids = this.doc.sections.filter(section => section.collapsed).map(section => section.id);
    memory.set(this.key, ids);
    void chrome.runtime.sendMessage({ type: 'fold:set', key: this.key, ids }).catch(() => {});
  }

  private observe(): void {
    this.observer = new MutationObserver(records => {
      const changed = records.some(record => {
        if (record.type === 'childList' && this.toolbar && [...record.removedNodes].includes(this.toolbar)) return true;
        if (record.target instanceof Element && record.target.closest('.gfm-fold-toolbar')) return false;
        if (record.type === 'characterData') return !record.target.parentElement?.closest('.gfm-fold-button,.gfm-fold-toolbar');
        return [...record.addedNodes, ...record.removedNodes].some(node =>
          !(node instanceof HTMLElement && (node.matches('.gfm-fold-button,.gfm-fold-text,.gfm-fold-toolbar') || node.closest('.gfm-fold-button,.gfm-fold-toolbar')))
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
    this.exitNavigation(false);
    this.disposed = true;
    this.observer?.disconnect();
    this.layoutObserver?.disconnect();
    window.removeEventListener('resize', this.alignToolbar);
    if (this.fixedToolbar) {
      window.removeEventListener('scroll', this.alignToolbar, true);
      this.root.classList.remove('gfm-fold-fixed-toolbar');
      this.root.style.removeProperty('--gfm-fold-toolbar-space');
    }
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
  document.addEventListener('focusin', event => navigationController?.handleFocus(event.target));
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing) return;
    if (navigationController) {
      navigationController.handleNavigationKey(event);
      return;
    }
    if (!isEntryShortcut(event) || event.repeat || blocksEntry(event.target)) return;
    const focused = document.activeElement;
    const controllers = [...active.values()].filter(controller => controller.ready);
    const controller = controllers.find(item => focused instanceof Element && item.contains(focused)) ??
      controllers.find(item => item.root.getBoundingClientRect().bottom > 0) ?? controllers.at(-1);
    if (!controller) return;
    event.preventDefault();
    event.stopPropagation();
    controller.enterNavigation();
  }, true);
  scheduleScan();
}

if (typeof chrome !== 'undefined' && chrome.storage?.local) startExtension();
