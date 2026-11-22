# GitHub Markdown Folding

A lightweight Chrome extension that adds hierarchical folding to rendered Markdown on `github.com` and GitHub Enterprise Cloud (`*.ghe.com`).

## Install

1. Run `npm install` and `npm run build`.
2. Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**.
3. Select this repository's `dist` directory.

The extension requests local storage access. It does not use the GitHub API or transmit document content.

## Use

Open a repository README or a rendered `.md` or `.markdown` file. Select the triangle beside a heading to collapse or expand its section. Focus the triangle and press Enter or Space for keyboard control. The **Folding** menu can collapse or expand all headings and set a heading depth. The current document's collapsed headings are restored on revisit.

Press **Alt+Ctrl+F** or choose **Nav ^⌥f** to enter keyboard navigation. The button changes to **Exit ⎋** while the mode is active. The Nav and Folding controls sit at the right edge of the surrounding Markdown panel and stay visible while scrolling through the document, below GitHub's header. The mode starts at a visible heading near your reading position. Use `k`/`j` to move between visible headings. `h`/`l` collapse or expand the current section (or move to its parent or first child). Home/End or `g g`/`G` jump to the first or last visible heading. Shift+Left collapses all; Shift+Right expands all. Plain arrow keys retain their browser behavior. Tab, Enter, or Space toggles the focused section. Press `?` in the mode to open the shortcut guide; Escape closes the guide first, then leaves the mode on a second press. Shift+Tab leaves the mode and moves focus back. Tab keeps its normal behavior outside fold navigation and inside the guide. The entry shortcut does not activate while typing in an editable field or while a dialog is open.

Fold navigation also accepts Evil-style sequences: `z o` opens the current section, `z c` closes it, and `z a` toggles it. `z r` opens all sections, `z m` closes all, and `z O` (capital O) opens the current section and every descendant. `z z` centers the selected heading vertically in the viewport; `z t` places it at the top, and `z b` at the bottom. These scrolling commands do not change its fold state. The `z` sequences work only while fold navigation is active; no inline key-sequence hint appears in the controls.

## Develop

Run `npm run typecheck`, `npm test`, and `npm run build`. Browser tests use Chromium and the built extension: run `npx playwright install chromium` once, then `npm run test:browser`.

## Limits

GitHub Enterprise Server custom domains, issues, pull requests, discussions, and source or diff views are outside the MVP. When unusual nested HTML cannot be hidden without damaging a later section, that fragment remains visible.
