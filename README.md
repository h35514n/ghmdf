# GitHub Markdown Folding

A lightweight Chrome extension that adds hierarchical folding to rendered Markdown on `github.com` and GitHub Enterprise Cloud (`*.ghe.com`).

## Install

1. On macOS, run `./scripts/setup-macos.sh` once from this repository. It installs dependencies, builds the extension, and registers a Copilot helper that Chrome starts on demand. Use Node 20.19.x or 22.12 and newer.
2. Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**.
3. Select `~/Library/Application Support/GFM Fold/extension`. If you installed an earlier unpacked version, remove it first: this release has a new fixed extension ID, so old folds, settings, and cached summaries are not transferred.

The extension uses local storage and Chrome native messaging for summaries. It does not use the GitHub repository API. Pressing `s` in nav mode sends filtered section text through the local helper to GitHub Copilot; ordinary folding never transmits document content.

## Use

Open a repository README or a rendered `.md` or `.markdown` file. Select the triangle beside a heading to collapse or expand its section. Focus the triangle and press Enter or Space for keyboard control. The current document's collapsed headings are restored on revisit.

Press **Alt+Ctrl+F** or choose **Navigate ⌃⌥F** to enter keyboard navigation. The button changes to **Exit ⎋** while the mode is active. The Navigate control sits at the right edge of the surrounding Markdown panel and stays visible while scrolling through the document, below GitHub's header. The mode starts at a visible heading near your reading position. Use `k`/`j` to move between visible headings. `h`/`l` collapse or expand the current section (or move to its parent or first child). Home/End or `g g`/`G` jump to the first or last visible heading. Shift+Left collapses all; Shift+Right expands all. Plain arrow keys retain their browser behavior. Tab, Enter, or Space toggles the focused section. Press `s` to summarize it, or `?` to open the shortcut guide. Escape closes a modal first, then leaves the mode on a second press. Shift+Tab leaves the mode and moves focus back. Tab keeps its normal behavior outside fold navigation and inside the guide. The entry shortcut does not activate while typing in an editable field or while a dialog is open.

Fold navigation also accepts Evil-style sequences: `z o` opens the current section, `z c` closes it, and `z a` toggles it. `z r` opens all sections, `z m` closes all, and `z O` (capital O) opens the current section and every descendant. `z z` centers the selected heading vertically in the viewport; `z t` places it at the top, and `z b` at the bottom. These scrolling commands do not change its fold state. The `z` sequences work only while fold navigation is active; no inline key-sequence hint appears in the controls.

## Copilot summaries

1. Sign in to GitHub Copilot with `copilot login` or authenticate the GitHub CLI with `gh auth login` as the same macOS user running the browser. The helper can use either CLI credential; signing in to GitHub in a browser or editor alone does not provide it. A Copilot account with SDK access is required. Setup records the installed `gh` directory in the helper's launch path, so rerun setup if you install or move `gh` later.
2. Open the extension's **Options** page and choose **Check connection**. You can load available Copilot models or leave the model blank for the SDK default. The local helper starts only when Chrome requests it; no bridge token, address, or running terminal is needed.
3. Focus a heading in nav mode and press `s`. The selected section and its nested sections are summarized, including text hidden by folding. Close the modal with Escape to return to the selected heading.

The summary input includes headings and prose, lists, blockquotes, tables, and inline code. Links (including labels), images, diagrams, and code blocks are omitted. The default 12,000-character limit can be changed in Options. When input exceeds the limit, body blocks in deeper subsections are omitted first; the modal reports omissions. Source text is not saved by the extension. Copilot requests may count toward your Copilot usage.
The model is asked to answer “What is this section doing?” in fewer than 500 words. Its Markdown response is rendered in the modal; links and images in the response are not activated.
The modal shows a spinner while summarizing. Successful summaries are cached locally for 24 hours using a hash of the filtered section text, section identity, model, and provider version. The cache holds at most 100 summaries or 1 MiB, whichever comes first. A cached summary shows **Regenerate** to request a fresh result. Errors and cancelled requests are never cached.

## Develop

Run `npm run typecheck`, `npm test`, and `npm run build`. Browser tests use Chromium and the built extension: run `npx playwright install chromium` once, then `npm run test:browser`.

The old HTTP bridge remains available for development with `npm run bridge`, but the extension uses the native helper. Rerun `./scripts/setup-macos.sh` after updating the repository or changing the installed Node path, then reload the extension in Chrome. To remove the helper and installed build, run `./scripts/uninstall-macos.sh`; remove the extension from Chrome separately.

## Limits

GitHub Enterprise Server custom domains, issues, pull requests, discussions, and source or diff views are outside the MVP. When unusual nested HTML cannot be hidden without damaging a later section, that fragment remains visible.
