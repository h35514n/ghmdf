import { describe, expect, it } from 'vitest';
import { renderSummaryMarkdown } from '../src/summary-markdown';

describe('summary Markdown rendering', () => {
  it('renders headings, emphasis, lists, and tables', () => {
    const html = renderSummaryMarkdown('## Purpose\n\n**Does work**\n\n- First\n- Second\n\n| Item | Role |\n| --- | --- |\n| A | B |');
    expect(html).toContain('<h2>Purpose</h2>');
    expect(html).toContain('<strong>Does work</strong>');
    expect(html).toContain('<li>First</li>');
    expect(html).toContain('<table>');
  });

  it('does not activate raw HTML, links, or images', () => {
    const html = renderSummaryMarkdown('<script>alert(1)</script> [label](javascript:alert(1)) ![alt](https://example.com/a.png)');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('<img ');
  });
});
