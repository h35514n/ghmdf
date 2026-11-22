// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { applyVisibility, buildDocument, cleanupDocument, setAll } from '../src/folding';
import { eligibleRoot } from '../src/index';

afterEach(() => { document.body.innerHTML = ''; });

function fixture(markup: string) {
  document.body.innerHTML = `<div id="readme"><article class="markdown-body">${markup}</article></div>`;
  const root = document.querySelector<HTMLElement>('.markdown-body')!;
  return { root, doc: buildDocument(root) };
}

describe('section model', () => {
  it('handles same-level headings, skipped levels, and empty sections', () => {
    const { doc } = fixture('<h1>A</h1><p>a</p><h3>B</h3><p>b</p><h3>C</h3><h1>D</h1><p>d</p>');
    expect(doc.sections.map(s => [s.title, s.parent?.title ?? null])).toEqual([['A', null], ['B', 'A'], ['C', 'A'], ['D', null]]);
    doc.sections[0].collapsed = true;
    applyVisibility(doc);
    expect(doc.sections[1].heading.classList.contains('gfm-fold-hidden')).toBe(true);
    expect(doc.sections[3].heading.classList.contains('gfm-fold-hidden')).toBe(false);
    cleanupDocument(doc);
  });

  it('preserves child state when parent expands', () => {
    const { root, doc } = fixture('<h1>Parent</h1><p>intro</p><h2>Child</h2><p>child</p><h1>Next</h1><p>next</p>');
    doc.sections[1].collapsed = true;
    doc.sections[0].collapsed = true;
    applyVisibility(doc);
    doc.sections[0].collapsed = false;
    applyVisibility(doc);
    expect(doc.sections[1].heading.classList.contains('gfm-fold-hidden')).toBe(false);
    expect(root.querySelectorAll('p')[1].classList.contains('gfm-fold-hidden')).toBe(true);
    expect(root.querySelectorAll('p')[2].classList.contains('gfm-fold-hidden')).toBe(false);
    cleanupDocument(doc);
  });

  it('recurses through mixed wrappers without hiding a later section', () => {
    const { root, doc } = fixture('<div><h1>A</h1><p>A text <a href="#x">link</a></p><h1>B</h1><table><tbody><tr><td>B text</td></tr></tbody></table></div>');
    const originalLink = root.querySelector('a');
    doc.sections[0].collapsed = true;
    applyVisibility(doc);
    expect(root.querySelector('div')?.classList.contains('gfm-fold-hidden')).toBe(false);
    expect(root.querySelector('p')?.classList.contains('gfm-fold-hidden')).toBe(true);
    expect(doc.sections[1].heading.classList.contains('gfm-fold-hidden')).toBe(false);
    expect(root.querySelector('table')?.classList.contains('gfm-fold-hidden')).toBe(false);
    cleanupDocument(doc);
    expect(root.querySelector('a')).toBe(originalLink);
  });

  it('uses deterministic IDs for duplicate or missing heading IDs', () => {
    const { doc } = fixture('<h2 id="same">Repeat</h2><h2 id="same">Repeat</h2><h2>Repeat</h2>');
    expect(new Set(doc.sections.map(s => s.id)).size).toBe(3);
    expect(doc.sections.every(s => s.id.startsWith('fallback:'))).toBe(true);
    cleanupDocument(doc);
  });

  it('keeps GitHub permalink anchors visible with collapsed headings', () => {
    const { root, doc } = fixture('<div class="markdown-heading"><h1>One</h1><a id="user-content-one" href="#user-content-one">#</a></div><p>text</p><div class="markdown-heading"><h1>Two</h1><a id="user-content-two" href="#user-content-two">#</a></div>');
    expect(doc.sections[0].id).toBe('github:user-content-one');
    doc.sections[0].collapsed = true;
    applyVisibility(doc);
    expect(root.querySelector('#user-content-one')?.closest('.gfm-fold-hidden')).toBeNull();
    expect(root.querySelector('p')?.classList.contains('gfm-fold-hidden')).toBe(true);
    expect(doc.sections[1].visibilityElement.classList.contains('gfm-fold-hidden')).toBe(false);
    cleanupDocument(doc);
  });

  it('applies document-wide commands to hidden descendants', () => {
    const { doc } = fixture('<h1>A</h1><h2>B</h2><h3>C</h3>');
    setAll(doc, true);
    expect(doc.sections.map(s => s.collapsed)).toEqual([true, true, true]);
    setAll(doc, false);
    expect(doc.sections.map(s => s.collapsed)).toEqual([false, false, false]);
    cleanupDocument(doc);
  });

  it('handles a document with no headings', () => {
    const { doc } = fixture('<p>hello</p>');
    expect(doc.sections).toHaveLength(0);
    cleanupDocument(doc);
  });
});

describe('eligibility', () => {
  it('supports GitHub and GHE.com repository README pages only', () => {
    const { root, doc } = fixture('<h1>A</h1>');
    expect(eligibleRoot(root, new URL('https://github.com/a/b'))).toBe(true);
    expect(eligibleRoot(root, new URL('https://tenant.ghe.com/a/b'))).toBe(true);
    expect(eligibleRoot(root, new URL('https://api.tenant.ghe.com/a/b'))).toBe(false);
    expect(eligibleRoot(root, new URL('https://example.com/a/b'))).toBe(false);
    expect(eligibleRoot(root, new URL('https://github.com/a/b/issues/1'))).toBe(false);
    cleanupDocument(doc);
  });
});
