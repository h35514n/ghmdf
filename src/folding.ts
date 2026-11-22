export const HEADING_SELECTOR = 'h1,h2,h3,h4,h5,h6';
const HIDDEN = 'gfm-fold-hidden';
const DIRECT_HEADING_SELECTOR = HEADING_SELECTOR.split(',').map(tag => `:scope > ${tag}`).join(',');
const UNSAFE_TEXT_PARENTS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'SELECT', 'OPTION', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'COLGROUP', 'UL', 'OL']);

export interface Section {
  id: string;
  heading: HTMLElement;
  visibilityElement: HTMLElement;
  title: string;
  level: number;
  parent: Section | null;
  children: Section[];
  content: HTMLElement[];
  collapsed: boolean;
  button?: HTMLButtonElement;
}

export interface FoldDocument {
  root: HTMLElement;
  sections: Section[];
  wrappers: HTMLElement[];
}

type Token = { kind: 'heading'; element: HTMLElement; visibilityElement: HTMLElement } | { kind: 'content'; element: HTMLElement };

function tokensIn(root: HTMLElement, wrappers: HTMLElement[]): Token[] {
  const tokens: Token[] = [];
  function visit(node: Node): void {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.textContent?.trim()) return;
      const parent = node.parentElement;
      if (!parent || UNSAFE_TEXT_PARENTS.has(parent.tagName)) return;
      const span = document.createElement('span');
      span.className = 'gfm-fold-text';
      parent.replaceChild(span, node);
      span.appendChild(node);
      wrappers.push(span);
      tokens.push({ kind: 'content', element: span });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.matches(HEADING_SELECTOR)) {
      tokens.push({ kind: 'heading', element: node, visibilityElement: node });
    } else if (node.matches('.markdown-heading') && node.querySelector(DIRECT_HEADING_SELECTOR)) {
      const heading = node.querySelector<HTMLElement>(DIRECT_HEADING_SELECTOR)!;
      tokens.push({ kind: 'heading', element: heading, visibilityElement: node });
    } else if (!node.querySelector(HEADING_SELECTOR)) {
      tokens.push({ kind: 'content', element: node });
    } else {
      for (const child of Array.from(node.childNodes)) visit(child);
    }
  }
  for (const child of Array.from(root.childNodes)) visit(child);
  return tokens;
}

function headingId(heading: HTMLElement): string | null {
  const wrapper = heading.parentElement?.matches('.markdown-heading') ? heading.parentElement : null;
  return heading.id || heading.querySelector<HTMLElement>('a[id]')?.id || wrapper?.querySelector<HTMLElement>('a[id]')?.id || null;
}

function slug(text: string): string {
  return text.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, '') || 'heading';
}

export function buildDocument(root: HTMLElement): FoldDocument {
  const wrappers: HTMLElement[] = [];
  const tokens = tokensIn(root, wrappers);
  const counts = new Map<string, number>();
  for (const token of tokens) if (token.kind === 'heading') {
    const id = headingId(token.element);
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const sections: Section[] = [];
  const stack: Section[] = [];
  const siblingCounts = new Map<string, number>();
  for (const token of tokens) {
    if (token.kind === 'content') {
      stack.at(-1)?.content.push(token.element);
      continue;
    }
    const heading = token.element;
    const level = Number(heading.tagName[1]);
    while (stack.length && stack.at(-1)!.level >= level) stack.pop();
    const parent = stack.at(-1) ?? null;
    const title = heading.textContent?.trim() || 'Untitled heading';
    const nativeId = headingId(heading);
    const base = `${parent?.id ?? 'root'}/${slug(title)}`;
    const position = (siblingCounts.get(base) ?? 0) + 1;
    siblingCounts.set(base, position);
    const id = nativeId && counts.get(nativeId) === 1 ? `github:${nativeId}` : `fallback:${base}:${position}`;
    const section: Section = { id, heading, visibilityElement: token.visibilityElement, title, level, parent, children: [], content: [], collapsed: false };
    parent?.children.push(section);
    sections.push(section);
    stack.push(section);
  }
  return { root, sections, wrappers };
}

export function applyVisibility(doc: FoldDocument): void {
  for (const section of doc.sections) {
    let ancestor = section.parent;
    let ancestorCollapsed = false;
    while (ancestor) {
      if (ancestor.collapsed) { ancestorCollapsed = true; break; }
      ancestor = ancestor.parent;
    }
    section.visibilityElement.classList.toggle(HIDDEN, ancestorCollapsed);
    for (const element of section.content) element.classList.toggle(HIDDEN, ancestorCollapsed || section.collapsed);
    if (section.button) {
      section.button.setAttribute('aria-expanded', String(!section.collapsed));
      section.button.setAttribute('aria-label', `${section.collapsed ? 'Expand' : 'Collapse'} section: ${section.title}`);
    }
  }
}

export function setAll(doc: FoldDocument, collapsed: boolean): void {
  for (const section of doc.sections) section.collapsed = collapsed;
  applyVisibility(doc);
}

export function setDepth(doc: FoldDocument, firstCollapsedLevel: number): void {
  for (const section of doc.sections) section.collapsed = section.level >= firstCollapsedLevel;
  applyVisibility(doc);
}

export function cleanupDocument(doc: FoldDocument): void {
  for (const section of doc.sections) {
    section.visibilityElement.classList.remove(HIDDEN);
    section.button?.remove();
    for (const element of section.content) element.classList.remove(HIDDEN);
  }
  for (const wrapper of doc.wrappers) if (wrapper.isConnected) wrapper.replaceWith(...Array.from(wrapper.childNodes));
}
