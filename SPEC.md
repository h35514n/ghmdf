# Specification: GitHub Markdown Folding Extension

## 1. Objective

Build a lightweight Chrome extension, using Manifest V3, that adds hierarchical, Org-mode-inspired folding to Markdown documents rendered on GitHub.

Users should be able to collapse or expand sections of a Markdown document by clicking a disclosure control beside any heading (`h1` through `h6`).

The extension must operate directly within GitHub's existing Markdown interface, preserving its styling, navigation, and functionality.

**Primary design principle:** Enhance the existing DOM rather than re-rendering Markdown.

## 2. Target Pages

Support GitHub pages displaying rendered Markdown, including:

- Markdown files (`.md`, `.markdown`) in repositories.
- Repository README files displayed beneath directory listings.
- Markdown documentation files viewed through GitHub's standard file viewer.

Do not modify Markdown source views, code editors, diffs, or unrelated GitHub UI.

The extension should detect Markdown containers based on DOM structure rather than relying exclusively on URL patterns, because GitHub can render Markdown in multiple contexts.

## 3. Folding Semantics

Implement hierarchical folding modeled on Emacs Org-mode.

### 3.1 Section boundaries

A section begins at a heading of level `N` and ends immediately before the next heading whose level is less than or equal to `N`, or at the end of the Markdown document.

For example:

```markdown
# Chapter One

Introduction.

## Section A

Content A.

### Subsection A.1

Content A.1.

## Section B

Content B.

# Chapter Two

Content C.
```

Collapsing `Chapter One` hides everything through the end of `Section B`, but leaves `Chapter Two` visible.

Collapsing `Section A` hides its body and `Subsection A.1`, but leaves `Section B` visible.

Collapsing `Subsection A.1` hides only its own body.

Heading levels may be skipped; the folding algorithm must still work correctly.

### 3.2 Folding states

Each heading has an independent expanded/collapsed state.

- Expanded: heading and section contents are visible, subject to ancestor visibility.
- Collapsed: heading remains visible; all subsequent content belonging to its section is hidden.
- Expanding a parent restores its descendants to their previous individual folding states.
- Hidden rich-display iframes remain measurable while folded so asynchronously rendered diagrams can finish rendering without occupying space or receiving focus.

Do not erase descendant state when a parent is collapsed.

All sections are expanded by default unless a persisted state exists.

### 3.3 Visual controls

Add a small disclosure triangle immediately before each heading's visible text.

- Triangle points downward when expanded.
- Triangle points rightward when collapsed.
- Clicking the triangle toggles the section.
- The control should have a sufficiently large clickable area while remaining visually unobtrusive.

Preserve existing heading anchors, link behavior, typography, and GitHub's native styling.

Do not hijack clicks on heading text or links.

Provide accessible button semantics, including `aria-expanded` and an appropriate accessible label.

### 3.4 Org-mode-style commands

Implement the following commands:

| Action | Behavior |
|---|---|
| Toggle section | Collapse or expand the current section |
| Collapse all | Collapse every section |
| Expand all | Expand every section |
Provide a small document-level toolbar with a button to enter keyboard navigation. Global commands are available in navigation mode.

Global commands must behave consistently even when some sections are hidden by collapsed ancestors.

## 4. Keyboard Interaction

Provide keyboard folding controls, inspired by Org-mode.

Required behavior:

- `Enter` or `Space` on a focused disclosure button toggles its section. In fold-navigation mode, plain `Tab` also toggles the selected section.
- `Alt+Ctrl+F` enters a dedicated fold-navigation mode at a visible heading near the reading position. The toolbar's **Nav ^⌥f** button enters the mode and changes to **Exit ⎋** while active.
- In the mode, `k`/`j` move among visible headings; `h`/`l` collapse or expand the current section, or move to its parent or first child. Plain arrow keys retain their browser behavior. `Home` and `g g` move to the first visible heading; `End` and `G` move to the last. A pending `g` prefix is cleared when the mode ends or another key is pressed. Navigation stops at the document boundaries.
- In the mode, `Shift+Left` collapses all sections and `Shift+Right` expands all sections. If a command hides the focused heading, focus moves to its visible ancestor.
- In the mode, Evil-style sequences `z o`, `z c`, and `z a` open, close, or toggle the current section without changing descendant states. `z r` opens all sections, `z m` closes all sections, and `z O` opens the current section and all its descendants without changing sections outside that subtree. A pending `z` prefix is cleared when the mode ends or another key is pressed.
- `z z` centers the selected heading vertically in the viewport without changing selection or folding state.
- `z t` places the selected heading at the top of the viewport without changing selection or folding state.
- `z b` places the selected heading at the bottom of the viewport without changing selection or folding state.
- `?` opens a modal shortcut guide while the mode is active. Its close button or `Escape` closes the guide and returns focus to the selected heading while leaving the mode active.
- `s` opens a modal summary for the selected section, including nested headings and text even when folded. Escape closes the summary and returns focus to the heading while leaving navigation active.
- Outside the guide, `Escape` leaves the mode and restores prior focus when possible. `Shift+Tab` leaves the mode and moves focus backward normally.
- The entry shortcut is inactive in editable fields and open dialogs; navigation mode ends on client-side navigation or document rerender.
- Place **Nav ^⌥f** at the padded right edge of the surrounding Markdown panel even when the Markdown body is narrower. The button stays visible while scrolling within the Markdown container, with clearance below GitHub's header, and leaves view at the container's end. Entering the mode does not display the guide or an inline key-sequence hint.

Intercept plain `Tab` only while fold-navigation mode is active and a disclosure button is selected. Keep native `Tab` behavior elsewhere, including inside the shortcut guide.

Avoid keyboard shortcuts that conflict with GitHub or Chrome. Make nonstandard shortcuts configurable in a future release.

## 5. DOM Architecture

### 5.1 Content script

Use a Manifest V3 content script that operates on GitHub pages.

The content script should:

1. Identify eligible rendered Markdown containers.
2. Discover headings within each container.
3. Construct a hierarchical section model.
4. Add folding controls.
5. Apply visibility changes without replacing Markdown content.
6. Observe GitHub navigation and document updates.

Avoid modifying unrelated content.

### 5.2 Section model

Represent headings internally as a tree.

Suggested structure:

```ts
interface Section {
  id: string;
  heading: HTMLElement;
  level: number;
  parent: Section | null;
  children: Section[];
  collapsed: boolean;
  contentNodes: Node[];
}
```

The precise representation may differ if another structure provides simpler and more reliable behavior.

### 5.3 DOM ranges and visibility

GitHub's rendered Markdown may contain headings, paragraphs, lists, tables, code blocks, nested elements, and generated wrappers.

The implementation must not assume that every heading is followed exclusively by simple sibling paragraphs.

Prefer a section-aware DOM traversal algorithm that identifies each section's boundaries without destroying existing markup.

Do not move, clone, or re-render GitHub's content unnecessarily.

Use reversible DOM visibility changes so expanding sections restores the original document.

**Important implementation constraint:** Hiding a complete element must never inadvertently hide content belonging to a subsequent section.

If an element contains content spanning multiple sections and cannot safely be hidden as a unit, use an appropriate fallback rather than corrupting the document.

### 5.4 Nested section visibility

Maintain a distinction between a section's own collapsed state and its effective visibility.

Effective visibility depends on whether any ancestor is collapsed.

When expanding a parent, recalculate descendant visibility without resetting their individual states.

### 5.5 GitHub client-side navigation

GitHub uses dynamic navigation and may replace rendered Markdown containers without a full page reload.

The extension must respond correctly to:

- Navigation between repository files.
- Switching between Markdown preview and source/code views.
- Browser back and forward navigation.
- Re-rendering of README content.

Use a scoped `MutationObserver` or another appropriate event mechanism.

Avoid duplicate controls, repeated DOM transformations, and observer loops.

Dispose of event handlers and stale section references when a Markdown container is replaced.

## 6. State Persistence

Persist folding state per document.

Use `chrome.storage.local` or an equivalent Manifest V3-compatible storage mechanism.

Summary options include Copilot model and a 2,000–50,000 character text limit defaulting to 12,000, plus a connection check. Only `s` sends filtered section text through Chrome native messaging to the local Copilot helper. The input excludes links and their labels, images, diagrams, and code blocks. If it exceeds the limit, remove body blocks from deepest subsections first, retaining headings, and report omissions. The helper uses a short-lived Copilot SDK session with no tools and returns a Markdown summary. A one-time macOS setup command builds the extension and registers an on-demand native messaging host for the extension's fixed ID.
Show an indeterminate progress indicator while summarizing. Cache successful summaries for 24 hours in trusted local extension storage, keyed by a hash of the filtered text, document and section identity, model, provider identity, and prompt version. Limit the cache to 100 entries and 1 MiB with least recently used eviction. A cached result offers Regenerate; errors and cancelled results are not cached.
The summary prompt asks what the section is doing and calls for fewer than 500 words. Render the response as Markdown in the modal without activating its links, images, or raw HTML.

Persist:

- Repository identity.
- File path or canonical Markdown document identity.
- Collapsed heading identifiers.

Prefer GitHub heading IDs where stable.

If IDs are missing or duplicated, construct deterministic identifiers using heading hierarchy and positional information.

Restore state when the same document is revisited.

State persistence must tolerate ordinary content edits without causing exceptions.

Do not persist unrelated page content.

## 7. UI and Styling

The extension should feel native to GitHub.

Requirements:

- Minimal disclosure controls.
- Compatibility with GitHub light and dark themes.
- No excessive spacing or layout shifts.
- No custom Markdown renderer.
- No floating overlay obstructing content.
- No changes to GitHub's navigation or document structure beyond what folding requires.

Use scoped CSS classes, preferably with a distinctive prefix, to avoid conflicts with GitHub styles.

Avoid hard-coded colors where GitHub's existing design tokens can be used.

## 8. Extension Structure

Use TypeScript and a minimal build system.

Suggested project structure:

```text
github-markdown-folding/
├── manifest.json
├── package.json
├── tsconfig.json
├── src/
│   ├── content/
│   │   ├── index.ts
│   │   ├── detector.ts
│   │   ├── parser.ts
│   │   ├── folding.ts
│   │   ├── controls.ts
│   │   ├── navigation.ts
│   │   └── styles.css
│   ├── storage/
│   │   └── persistence.ts
│   └── shared/
│       └── types.ts
├── tests/
│   ├── parser.test.ts
│   ├── folding.test.ts
│   ├── persistence.test.ts
│   └── fixtures/
└── README.md
```

The structure is illustrative, not prescriptive.

Use a lightweight stack. Do not introduce React, a frontend application framework, or unnecessary dependencies.

## 9. Security and Permissions

Follow least-privilege extension design.

- Restrict host access to GitHub domains required for the MVP.
- No remote code execution.
- No analytics or telemetry.
- No collection or transmission of repository content.
- No backend service.
- No network requests required for folding functionality.
- Use local storage only for folding preferences.

The extension should function with private repository pages already accessible to the authenticated user, without requiring GitHub API access or additional authentication.

## 10. Testing

### Unit tests

Test section-boundary construction and folding behavior for:

- Sequential headings at the same level.
- Deeply nested headings.
- Skipped heading levels.
- Documents without headings.
- Empty sections.
- Nested collapsed sections.
- Repeated heading text.
- Non-heading elements between sections.

### DOM integration tests

Use realistic HTML fixtures approximating GitHub's rendered Markdown.

Verify:

- Disclosure controls are inserted exactly once.
- Section boundaries are correct.
- Collapsing a parent hides all descendants.
- Expanding a parent preserves descendant states.
- Original DOM content remains intact.
- Existing heading anchors remain functional.
- Tables, code blocks, lists, and blockquotes render correctly after folding and unfolding.

### Browser tests

Use Playwright with Chromium where feasible.

Verify behavior on representative GitHub README and Markdown file pages.

Test client-side navigation, persistence, light/dark themes, and keyboard accessibility.

Tests must not depend exclusively on GitHub's live DOM remaining unchanged. Maintain local fixtures for deterministic testing.

## 11. Acceptance Criteria

The MVP is complete when:

1. A user can install the unpacked extension in Chrome.
2. Opening a GitHub README or rendered Markdown file displays disclosure triangles beside its headings.
3. Clicking a triangle collapses the correct section.
4. Nested sections follow the specified hierarchical semantics.
5. Expanding a parent preserves independently collapsed child sections.
6. Navigation mode can collapse or expand all sections.
7. A user can move between visible headings and toggle sections by keyboard.
8. Folding state survives reloading and revisiting a document.
9. GitHub's links, anchors, navigation, and normal Markdown presentation continue to work.
10. No controls appear in unsupported content areas.
11. The implementation works on public and private repository pages without GitHub API permissions.
12. Tests pass and the project builds without errors.

## 12. Non-Goals

Exclude the following from the initial release:

- Editing Markdown content.
- Re-rendering Markdown.
- GitHub API integration.
- Synchronizing folding state across devices.
- Folding arbitrary GitHub pages such as issues, pull requests, or discussions.
- A full Org-mode clone.
- Complex keyboard modes or command sequences.
- User accounts or server-side state.
- Chrome Web Store publication automation.

## 13. Implementation Instructions for Codex

Implement a working MVP rather than a prototype or visual mockup.

Proceed in this order:

1. Inspect the repository and establish the minimal TypeScript/Manifest V3 project.
2. Implement Markdown container discovery and hierarchical section modeling.
3. Implement folding and visibility restoration, with tests.
4. Add disclosure controls and document-level commands.
5. Implement local persistence.
6. Add GitHub dynamic-navigation handling.
7. Add integration tests, browser tests, and installation instructions.

Make reasonable technical decisions independently.

Favor correctness and simplicity over architectural abstraction.

Use test fixtures to validate DOM behavior; do not rely on unverified assumptions about GitHub's current markup.

**Deliverables:**

- Complete extension source code.
- Build and test scripts.
- Loadable unpacked Chrome extension.
- README with installation and usage instructions.
- Automated tests covering the core folding semantics.
- A short explanation of implementation decisions and any remaining limitations.

Do not stop after planning. Implement, test, and build the extension.
