import MarkdownIt from 'markdown-it';

const markdown = new MarkdownIt({ html: false, linkify: false });

// A model response is untrusted text. Keep formatting, without activating links or images.
markdown.renderer.rules.link_open = () => '<span>';
markdown.renderer.rules.link_close = () => '</span>';
markdown.renderer.rules.image = () => '';

export function renderSummaryMarkdown(source: string): string {
  return markdown.render(source);
}
