import type { Section } from './folding';

export const DEFAULT_SUMMARY_LIMIT = 12_000;
export const MIN_SUMMARY_LIMIT = 2_000;
export const MAX_SUMMARY_LIMIT = 50_000;

export class SummaryContentError extends Error {}

type Part = { text: string; depth: number; heading: boolean; order: number; kept: boolean };

const EXCLUDED = 'a,img,picture,svg,canvas,iframe,pre,script,style,textarea,select,button,video,audio,object,embed,math,.mermaid,[data-type="mermaid"],[aria-hidden="true"],.gfm-fold-toolbar';
const BLOCKS = new Set(['P', 'DIV', 'LI', 'BLOCKQUOTE', 'TR', 'UL', 'OL', 'TABLE', 'SECTION', 'ARTICLE', 'HR', 'BR']);

function textBlocks(element: Element): string[] {
  const blocks: string[] = [];
  let current = '';
  const flush = (): void => {
    const text = current.replace(/\s+/g, ' ').trim();
    if (text) blocks.push(text);
    current = '';
  };
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      current += node.textContent ?? '';
      return;
    }
    if (!(node instanceof Element) || node.matches(EXCLUDED)) return;
    const block = BLOCKS.has(node.tagName);
    if (block) flush();
    for (const child of node.childNodes) visit(child);
    if (block) flush();
  };
  visit(element);
  flush();
  return blocks;
}

function render(parts: Part[]): string {
  return parts.filter(part => part.kept).map(part => part.text).join('\n\n');
}

export interface SummaryPayload {
  text: string;
  omittedBlocks: number;
  omittedCharacters: number;
}

export function extractSummary(section: Section, limit = DEFAULT_SUMMARY_LIMIT): SummaryPayload {
  if (!Number.isInteger(limit) || limit < MIN_SUMMARY_LIMIT || limit > MAX_SUMMARY_LIMIT) {
    throw new SummaryContentError(`Text limit must be between ${MIN_SUMMARY_LIMIT.toLocaleString()} and ${MAX_SUMMARY_LIMIT.toLocaleString()} characters.`);
  }
  const parts: Part[] = [];
  const visit = (item: Section, depth: number): void => {
    const heading = textBlocks(item.heading).join(' ') || '[Linked heading omitted]';
    parts.push({ text: `${'#'.repeat(item.level)} ${heading}`, depth, heading: true, order: parts.length, kept: true });
    for (const element of item.content) {
      for (const text of textBlocks(element)) {
        parts.push({ text, depth, heading: false, order: parts.length, kept: true });
      }
    }
    for (const child of item.children) visit(child, depth + 1);
  };
  visit(section, 0);
  const body = parts.filter(part => !part.heading);
  if (!body.length) throw new SummaryContentError('This section has no eligible prose to summarize.');
  const headingsLength = render(parts.filter(part => part.heading)).length;
  if (headingsLength > limit) throw new SummaryContentError('The headings alone exceed the text limit. Increase it in extension options.');
  const removable = [...body].sort((a, b) => b.depth - a.depth || b.order - a.order);
  let text = render(parts);
  let omittedBlocks = 0;
  let omittedCharacters = 0;
  for (const part of removable) {
    if (text.length <= limit) break;
    part.kept = false;
    omittedBlocks++;
    omittedCharacters += part.text.length;
    text = render(parts);
  }
  if (!body.some(part => part.kept)) throw new SummaryContentError('No prose fits within the text limit. Increase it in extension options.');
  return { text, omittedBlocks, omittedCharacters };
}
