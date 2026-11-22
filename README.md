# GitHub Markdown Folding

A lightweight Chrome extension that adds hierarchical folding to rendered Markdown on `github.com` and GitHub Enterprise Cloud (`*.ghe.com`).

## Install

1. Run `npm install` and `npm run build`.
2. Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**.
3. Select this repository's `dist` directory.

The extension uses local storage and loopback access for summaries. It does not use the GitHub repository API. Pressing `s` in nav mode sends filtered section text through the local bridge to GitHub Copilot; ordinary folding never transmits document content.

## Use

Open a repository README or a rendered `.md` or `.markdown` file. Select the triangle beside a heading to collapse or expand its section. Focus the triangle and press Enter or Space for keyboard control. The current document's collapsed headings are restored on revisit.

Press **Alt+Ctrl+F** or choose **Nav ^⌥f** to enter keyboard navigation. The button changes to **Exit ⎋** while the mode is active. The Nav control sits at the right edge of the surrounding Markdown panel and stays visible while scrolling through the document, below GitHub's header. The mode starts at a visible heading near your reading position. Use `k`/`j` to move between visible headings. `h`/`l` collapse or expand the current section (or move to its parent or first child). Home/End or `g g`/`G` jump to the first or last visible heading. Shift+Left collapses all; Shift+Right expands all. Plain arrow keys retain their browser behavior. Tab, Enter, or Space toggles the focused section. Press `s` to summarize it, or `?` to open the shortcut guide. Escape closes a modal first, then leaves the mode on a second press. Shift+Tab leaves the mode and moves focus back. Tab keeps its normal behavior outside fold navigation and inside the guide. The entry shortcut does not activate while typing in an editable field or while a dialog is open.

Fold navigation also accepts Evil-style sequences: `z o` opens the current section, `z c` closes it, and `z a` toggles it. `z r` opens all sections, `z m` closes all, and `z O` (capital O) opens the current section and every descendant. `z z` centers the selected heading vertically in the viewport; `z t` places it at the top, and `z b` at the bottom. These scrolling commands do not change its fold state. The `z` sequences work only while fold navigation is active; no inline key-sequence hint appears in the controls.

## Copilot summaries

1. Sign in to GitHub Copilot with the Copilot CLI. A Copilot account with SDK access is required.
2. In this repository, run `npm run bridge` and keep the process running. The bridge binds only to `127.0.0.1` and prints a reusable token. It stores that token at `~/.gfm-fold/bridge-token`.
3. Open the extension's **Options** page and paste the bridge token. Save settings. The default address is `http://127.0.0.1:43171`; if you start the bridge with `GFM_FOLD_BRIDGE_PORT`, update the options address. You can load available Copilot models or leave the model blank for the SDK default.
4. Focus a heading in nav mode and press `s`. The selected section and its nested sections are summarized, including text hidden by folding. Close the modal with Escape to return to the selected heading.

The summary input includes headings and prose, lists, blockquotes, tables, and inline code. Links (including labels), images, diagrams, and code blocks are omitted. The default 12,000-character limit can be changed in Options. When input exceeds the limit, body blocks in deeper subsections are omitted first; the modal reports omissions. Summaries and source text are not saved by the extension. Copilot requests may count toward your Copilot usage.
The model is asked to answer “What is this section doing?” in fewer than 500 words. Its Markdown response is rendered in the modal; links and images in the response are not activated.
The modal shows a spinner while summarizing. Successful summaries are cached locally for 24 hours using a hash of the filtered section text, section identity, model, and bridge identity. The cache holds at most 100 summaries or 1 MiB, whichever comes first. A cached summary shows **Regenerate** to request a fresh result. Errors and cancelled requests are never cached.

## Develop

Run `npm run typecheck`, `npm test`, and `npm run build`. Browser tests use Chromium and the built extension: run `npx playwright install chromium` once, then `npm run test:browser`.

## Limits

GitHub Enterprise Server custom domains, issues, pull requests, discussions, and source or diff views are outside the MVP. When unusual nested HTML cannot be hidden without damaging a later section, that fragment remains visible.
