# GitHub Markdown Folding

A lightweight Chrome extension that adds hierarchical folding to rendered Markdown on `github.com` and GitHub Enterprise Cloud (`*.ghe.com`).

## Install

1. Run `npm install` and `npm run build`.
2. Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**.
3. Select this repository's `dist` directory.

The extension requests local storage access. It does not use the GitHub API or transmit document content.

## Use

Open a repository README or a rendered `.md` or `.markdown` file. Select the triangle beside a heading to collapse or expand its section. Focus the triangle and press Enter or Space for keyboard control. The **Folding commands** menu can collapse or expand all headings and set a heading depth. The current document's collapsed headings are restored on revisit.

## Develop

Run `npm run typecheck`, `npm test`, and `npm run build`. Browser tests use Chromium and the built extension: run `npx playwright install chromium` once, then `npm run test:browser`.

## Limits

GitHub Enterprise Server custom domains, issues, pull requests, discussions, and source or diff views are outside the MVP. When unusual nested HTML cannot be hidden without damaging a later section, that fragment remains visible.
