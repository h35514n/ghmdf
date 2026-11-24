// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { applyVisibility, buildDocument, cleanupDocument } from '../src/folding';
import { extractSummary, SummaryContentError } from '../src/summary';

afterEach(() => { document.body.innerHTML = ''; });

function fixture(markup: string) {
  document.body.innerHTML = `<article class="markdown-body">${markup}</article>`;
  const doc = buildDocument(document.querySelector<HTMLElement>('article')!);
  return doc;
}

describe('summary extraction', () => {
  it('includes collapsed descendants and stops at the next sibling', () => {
    const doc = fixture('<h1>Parent</h1><p>intro</p><h2>Nested</h2><p>child text</p><h1>Next</h1><p>outside</p>');
    doc.sections[0].collapsed = true;
    applyVisibility(doc);
    const result = extractSummary(doc.sections[0]);
    expect(result.text).toContain('# Parent');
    expect(result.text).toContain('## Nested');
    expect(result.text).toContain('child text');
    expect(result.text).not.toContain('Next');
    expect(result.text).not.toContain('outside');
    cleanupDocument(doc);
  });

  it('keeps prose and structure while removing links, images, diagrams, and code blocks', () => {
    const doc = fixture('<h1>Topic</h1><p>read <a href="https://secret.example">secret label</a> now <code>inline</code></p><ul><li>item</li></ul><blockquote><p>quote</p></blockquote><table><tr><td>cell</td></tr></table><img alt="image secret"><div class="mermaid">diagram secret</div><svg><text>svg secret</text></svg><pre><code>code secret</code></pre>');
    const text = extractSummary(doc.sections[0]).text;
    for (const included of ['Topic', 'read', 'now inline', 'item', 'quote', 'cell']) expect(text).toContain(included);
    for (const excluded of ['secret label', 'secret.example', 'image secret', 'diagram secret', 'svg secret', 'code secret']) expect(text).not.toContain(excluded);
    cleanupDocument(doc);
  });

  it('drops deepest bodies first and retains headings', () => {
    const doc = fixture(`<h1>Root</h1><p>intro</p><h2>Child A</h2><p>${'A'.repeat(900)}</p><h3>Grandchild</h3><p>${'G'.repeat(900)}</p><h2>Child B</h2><p>${'B'.repeat(900)}</p>`);
    const result = extractSummary(doc.sections[0], 2_000);
    expect(result.text).toContain('### Grandchild');
    expect(result.text).not.toContain('G'.repeat(900));
    expect(result.text).toContain('A'.repeat(900));
    expect(result.text).toContain('B'.repeat(900));
    expect(result.omittedBlocks).toBe(1);
    cleanupDocument(doc);
  });

  it('rejects heading-only or otherwise empty input', () => {
    const empty = fixture('<h1>Only heading</h1>');
    expect(() => extractSummary(empty.sections[0])).toThrow(SummaryContentError);
    cleanupDocument(empty);
    const hugeHeading = fixture(`<h1>${'H'.repeat(2_100)}</h1><p>body</p>`);
    expect(() => extractSummary(hugeHeading.sections[0], 2_000)).toThrow('Section headings exceed');
    cleanupDocument(hugeHeading);
    const hugeBody = fixture(`<h1>Root</h1><p>${'B'.repeat(2_100)}</p>`);
    expect(() => extractSummary(hugeBody.sections[0], 2_000)).toThrow('No section text fits');
    cleanupDocument(hugeBody);
  });
});
