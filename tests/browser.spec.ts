import { test, expect, chromium } from '@playwright/test';
import { resolve } from 'node:path';

const extensionPath = resolve('dist');
const html = `<!doctype html><html><body><div class="file-frame"><article class="markdown-body entry-content" itemprop="text"><div class="markdown-heading"><h1>One</h1><a id="one" class="anchor" href="#one">#</a></div><p>first</p><div class="markdown-heading"><h2>Two</h2><a id="two" class="anchor" href="#two">#</a></div><p>second</p><div class="markdown-heading"><h1>Three</h1><a id="three" class="anchor" href="#three">#</a></div><p>third</p></article></div></body></html>`;
const navigationHtml = `<!doctype html><html><body><input aria-label="Search notes"><dialog>Dialog</dialog><div role="dialog" aria-modal="true" hidden>Inactive dialog</div><article class="markdown-body entry-content" itemprop="text"><div class="markdown-heading"><h1>One</h1><a id="one" class="anchor" href="#one">#</a></div><p>first</p><div class="markdown-heading"><h2>Two</h2><a id="two" class="anchor" href="#two">#</a></div><p>second</p><div class="markdown-heading"><h3>Inner</h3><a id="inner" class="anchor" href="#inner">#</a></div><p>inner text</p><div class="markdown-heading"><h1>Three</h1><a id="three" class="anchor" href="#three">#</a></div><p>third</p></article></body></html>`;
const summaryHtml = `<!doctype html><html><body><article class="markdown-body entry-content" itemprop="text"><h1>One</h1><p>first <a href="https://secret.example">secret label</a> prose</p><h2>Nested</h2><p>nested text</p><img alt="secret image"><div class="mermaid">secret diagram</div><pre><code>secret code</code></pre><h1>Other</h1><p>outside text</p></article></body></html>`;
const mermaidHtml = `<!doctype html><html><body><article class="markdown-body entry-content" itemprop="text"><div class="markdown-heading"><h1>Diagram</h1></div><div id="mermaid-host"></div><div class="markdown-heading"><h1>Following section</h1></div><p>following text</p></article></body></html>`;
const readmeHtml = `<!doctype html><html><head><style>body{padding-top:160px;min-height:3000px}.readme-panel{width:1100px;border:1px solid #555}.readme-header{height:48px}.readme-content{overflow:auto;padding:32px}.markdown-body{min-height:1400px}.markdown-heading{margin-top:24px}</style></head><body><section id="readme" class="readme-panel"><div class="readme-header">README</div><div class="readme-content"><article class="markdown-body entry-content" itemprop="text"><div class="markdown-heading"><h1>One</h1></div><p>first</p><div class="markdown-heading"><h2>Two</h2></div><p>second</p></article></div></section></body></html>`;

for (const host of ['github.com', 'tenant.ghe.com']) {
  test(`positions the toolbar above a README inside an overflow container on ${host}`, async ({}, testInfo) => {
    const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), {
      headless: true,
      channel: 'chromium',
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    });
    try {
      const page = await context.newPage();
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.route(`https://${host}/**`, route => route.fulfill({ status: 200, contentType: 'text/html', body: readmeHtml }));
      await page.goto(`https://${host}/owner/repo`);
      await expect(page.locator('.gfm-fold-toolbar-fixed')).toHaveCount(1);
      const geometry = await page.evaluate(() => {
        const toolbar = document.querySelector('.gfm-fold-toolbar')!.getBoundingClientRect();
        const root = document.querySelector('.markdown-body')!.getBoundingClientRect();
        const heading = document.querySelector('h1')!.getBoundingClientRect();
        const content = document.querySelector('.readme-content')!.getBoundingClientRect();
        return { toolbarTop: toolbar.top, toolbarBottom: toolbar.bottom, toolbarRight: toolbar.right, rootTop: root.top, headingTop: heading.top, contentRight: content.right };
      });
      expect(geometry.toolbarTop).toBeCloseTo(geometry.rootTop - 15, 0);
      expect(geometry.toolbarBottom).toBeLessThan(geometry.headingTop);
      expect(geometry.toolbarRight).toBeCloseTo(geometry.contentRight - 32, 0);
      await page.evaluate(() => window.scrollTo(0, 600));
      await expect.poll(() => page.locator('.gfm-fold-toolbar').evaluate(element => element.getBoundingClientRect().top)).toBeCloseTo(96, 0);
      await page.evaluate(() => window.scrollTo(0, 1900));
      await expect(page.locator('.gfm-fold-toolbar')).not.toBeInViewport();
    } finally {
      await context.close();
    }
  });

  test(`keeps a delayed Mermaid iframe renderable while folded on ${host}`, async ({}, testInfo) => {
    const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), {
      headless: true,
      channel: 'chromium',
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    });
    try {
      const page = await context.newPage();
      await page.route(`https://${host}/**`, route => route.fulfill({ status: 200, contentType: 'text/html', body: mermaidHtml }));
      await page.goto(`https://${host}/owner/repo`);
      const firstFold = page.locator('.gfm-fold-button').first();
      const diagram = page.locator('#mermaid-host');
      await expect(firstFold).toBeVisible();
      await firstFold.click();
      await expect(diagram).toBeHidden();
      const followingTop = await page.getByRole('heading', { name: 'Following section' }).evaluate(element => element.getBoundingClientRect().top);
      await diagram.evaluate(element => {
        const frame = document.createElement('iframe');
        frame.srcdoc = '<svg width="200" height="100"><rect width="120" height="50"></rect></svg>';
        element.append(frame);
      });
      await page.waitForFunction(() => !!document.querySelector<HTMLIFrameElement>('#mermaid-host iframe')?.contentDocument?.querySelector('rect'));
      const hiddenDiagram = await diagram.evaluate(element => {
        const frame = element.querySelector('iframe')!;
        const rect = frame.contentDocument!.querySelector<SVGRectElement>('rect')!;
        return {
          svgWidth: rect.getBBox().width,
          height: element.getBoundingClientRect().height,
          visibility: getComputedStyle(element).visibility,
        };
      });
      expect(hiddenDiagram).toEqual({ svgWidth: 120, height: 0, visibility: 'hidden' });
      const followingTopAfter = await page.getByRole('heading', { name: 'Following section' }).evaluate(element => element.getBoundingClientRect().top);
      expect(followingTopAfter).toBeCloseTo(followingTop, 0);
      await firstFold.focus();
      await page.keyboard.press('Tab');
      await expect(page.locator('.gfm-fold-button').nth(1)).toBeFocused();
      await firstFold.click();
      await expect(diagram).toBeVisible();
      const expandedDiagram = await diagram.evaluate(element => {
        const frame = element.querySelector('iframe')!;
        return {
          svgWidth: frame.contentDocument!.querySelector<SVGRectElement>('rect')!.getBBox().width,
          height: element.getBoundingClientRect().height,
        };
      });
      expect(expandedDiagram.svgWidth).toBe(120);
      expect(expandedDiagram.height).toBeGreaterThan(0);
    } finally {
      await context.close();
    }
  });

  test(`folds, persists, and navigates on ${host}`, async ({}, testInfo) => {
    const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), {
      headless: true,
      channel: 'chromium',
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    });
    try {
      const page = await context.newPage();
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.route(`https://${host}/**`, route => route.fulfill({ status: 200, contentType: 'text/html', body: html }));
      await page.goto(`https://${host}/owner/repo`);
      await expect(page.locator('.gfm-fold-button')).toHaveCount(3);
      await expect(page.locator('.markdown-body > .gfm-fold-toolbar')).toHaveCount(1);
      await page.addStyleTag({ content: 'body { padding-top: 160px; min-height: 3000px; } .file-frame { width: 1100px; padding: 32px; border: 1px solid transparent; box-sizing: border-box; } .markdown-body { width: 635px; min-height: 1600px; margin-left: 40px; } .markdown-body > .markdown-heading { margin-top: 24px; } .markdown-body > :first-child { margin-top: 0 !important; }' });
      const contentGap = await page.evaluate(() => {
        const toolbar = document.querySelector('.gfm-fold-toolbar')!.getBoundingClientRect();
        const root = document.querySelector('.markdown-body')!.getBoundingClientRect();
        const heading = document.querySelector('.markdown-heading')!.getBoundingClientRect();
        return { controlOffset: toolbar.top - root.top, headingGap: heading.top - toolbar.bottom };
      });
      expect(contentGap.controlOffset).toBeCloseTo(-15, 0);
      expect(contentGap.headingGap).toBeLessThan(8);
      await page.evaluate(() => window.scrollTo(0, 600));
      const toolbarTop = await page.locator('.gfm-fold-toolbar').evaluate(element => element.getBoundingClientRect().top);
      expect(toolbarTop).toBeCloseTo(96, 0);
      const rightOffset = async () => page.locator('.gfm-fold-toolbar').evaluate(element => {
        const toolbar = element.getBoundingClientRect();
        const parent = element.parentElement!.parentElement!;
        const style = getComputedStyle(parent);
        const targetRight = parent.getBoundingClientRect().right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
        return Math.abs(toolbar.right - targetRight);
      });
      await expect.poll(rightOffset).toBeLessThan(2);
      await expect(page.locator('.gfm-fold-nav-button')).toBeInViewport();
      await expect(page.locator('.gfm-fold-toolbar select')).toHaveCount(0);
      await page.evaluate(() => window.scrollTo(0, 1900));
      await expect(page.locator('.gfm-fold-nav-button')).not.toBeInViewport();
      await page.evaluate(() => window.scrollTo(0, 600));
      await page.locator('.gfm-fold-button').first().focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('h2')).toBeHidden();
      await expect(page.locator('#one')).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Three' })).toBeVisible();
      await page.reload();
      await expect(page.locator('h2')).toBeHidden();
      await page.locator('.gfm-fold-button').first().click();
      await expect(page.getByRole('heading', { name: 'Two' })).toBeVisible();
      await page.evaluate(() => {
        history.pushState({}, '', '/owner/repo/blob/main/file.md');
        document.body.innerHTML = '<article class="markdown-body"><h1>File</h1><p>text</p></article>';
      });
      await expect(page.locator('.gfm-fold-button')).toHaveCount(1);
      await page.evaluate(() => {
        history.pushState({}, '', '/owner/repo/blob/main/file.txt');
        document.body.innerHTML = '<pre>source</pre>';
      });
      await expect(page.locator('.gfm-fold-button')).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test(`navigates headings by keyboard on ${host}`, async ({}, testInfo) => {
    const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), {
      headless: true,
      channel: 'chromium',
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    });
    try {
      const page = await context.newPage();
      await page.route(`https://${host}/**`, route => route.fulfill({ status: 200, contentType: 'text/html', body: navigationHtml }));
      await page.goto(`https://${host}/owner/repo`);
      const current = page.locator('.gfm-fold-nav-current');
      const guide = page.getByRole('dialog', { name: 'Fold navigation shortcuts' });
      await expect(page.locator('.gfm-fold-button')).toHaveCount(4);

      const input = page.getByRole('textbox', { name: 'Search notes' });
      await input.focus();
      await page.keyboard.press('Alt+Control+f');
      await expect(guide).toBeHidden();
      await expect(input).toBeFocused();
      await page.evaluate(() => document.querySelector('dialog')!.showModal());
      await page.keyboard.press('Alt+Control+f');
      await expect(guide).toBeHidden();
      await page.evaluate(() => document.querySelector('dialog')!.close());

      const navigationButton = page.locator('.gfm-fold-nav-button');
      await navigationButton.focus();
      await expect(navigationButton).toHaveText('Navigate ⌃⌥F');
      await page.keyboard.press('Alt+Shift+f');
      await expect(navigationButton).toHaveAttribute('aria-pressed', 'false');
      await page.keyboard.press('Alt+Control+f');
      await expect(guide).toBeHidden();
      await expect(navigationButton).toHaveAttribute('aria-pressed', 'true');
      await expect(navigationButton).toHaveText('Exit ⎋');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: One');
      const currentStyle = await current.evaluate(button => {
        const bar = getComputedStyle(button, '::after');
        return {
          outline: getComputedStyle(button).outlineStyle,
          barContent: bar.content,
          barWidth: bar.width,
          barColor: bar.backgroundColor,
          textColor: getComputedStyle(button).color,
        };
      });
      expect(currentStyle).toEqual({
        outline: 'none',
        barContent: '""',
        barWidth: '3px',
        barColor: currentStyle.textColor,
        textColor: currentStyle.textColor,
      });
      await page.keyboard.press('?');
      await expect(guide).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(guide).toBeHidden();
      await expect(navigationButton).toHaveAttribute('aria-pressed', 'true');
      await expect(current).toBeFocused();
      await page.keyboard.press('j');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Two');
      expect(await page.locator('.gfm-fold-button').first().evaluate(button => getComputedStyle(button, '::after').content)).toBe('none');
      await page.keyboard.press('k');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: One');
      const plainArrowsAreUnmapped = await current.evaluate(button =>
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].every(key =>
          button.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
        )
      );
      expect(plainArrowsAreUnmapped).toBe(true);
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: One');
      await page.keyboard.press('l');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Two');
      await page.keyboard.press('h');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: Two');
      await expect(page.getByRole('heading', { name: 'Inner' })).toBeHidden();
      await page.keyboard.press('h');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: One');
      await page.keyboard.press('j');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: Two');
      await page.keyboard.press('l');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Two');
      await page.keyboard.press('k');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: One');
      await page.keyboard.press('j');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Two');
      await page.keyboard.press('l');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Inner');
      await page.keyboard.press('h');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: Inner');
      await page.keyboard.press('h');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Two');
      await page.keyboard.press('h');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: Two');
      await expect(page.getByRole('heading', { name: 'Inner' })).toBeHidden();
      await page.keyboard.press('l');
      await expect(page.getByRole('heading', { name: 'Inner' })).toBeVisible();
      await page.keyboard.press('l');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: Inner');
      await page.keyboard.press('Shift+ArrowLeft');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: One');
      await expect(page.getByRole('heading', { name: 'Two' })).toBeHidden();
      await page.keyboard.press('j');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: Three');
      await page.keyboard.press('Shift+ArrowRight');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Three');
      await expect(page.getByRole('heading', { name: 'Inner' })).toBeVisible();
      await page.keyboard.press('Home');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: One');
      await page.keyboard.press('End');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Three');
      await page.keyboard.press('g');
      await page.keyboard.press('g');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: One');
      await page.keyboard.press('Shift+G');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Three');
      await page.keyboard.press('g');
      await page.keyboard.press('j');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Three');
      await page.keyboard.press('g');
      await page.keyboard.press('g');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: One');
      await page.keyboard.press('End');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Three');
      await page.keyboard.press('j');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Three');
      await page.keyboard.press('Enter');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: Three');
      await page.keyboard.press('Space');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Three');
      await page.keyboard.press('Escape');
      await expect(navigationButton).toHaveAttribute('aria-pressed', 'false');
      await expect(navigationButton).toHaveText('Navigate ⌃⌥F');
      await expect(navigationButton).toBeFocused();

      await navigationButton.click();
      await expect(guide).toBeHidden();
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: One');
      await page.keyboard.press('Tab');
      await expect(navigationButton).toHaveAttribute('aria-pressed', 'true');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: One');
      await expect(current).toBeFocused();
      await expect(page.getByRole('heading', { name: 'Two' })).toBeHidden();
      await page.keyboard.press('Tab');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: One');
      await expect(page.getByRole('heading', { name: 'Two' })).toBeVisible();
      await page.keyboard.press('Shift+Tab');
      await expect(navigationButton).toHaveAttribute('aria-pressed', 'false');
      await expect(current).toHaveCount(0);
      await expect(navigationButton).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.locator('.gfm-fold-button').first()).toBeFocused();
      expect(await page.locator('.gfm-fold-button').first().evaluate(button => getComputedStyle(button).outlineStyle)).toBe('solid');

      await navigationButton.click();
      await page.keyboard.press('Shift+ArrowLeft');
      await page.keyboard.press('Escape');
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Two' })).toBeHidden();
      await navigationButton.click();
      await page.keyboard.press('Shift+ArrowRight');
      await page.evaluate(() => {
        history.pushState({}, '', '/owner/repo/blob/main/new.md');
        document.body.innerHTML = '<article class="markdown-body"><h1>New</h1></article>';
      });
      await expect(page.locator('.gfm-fold-button')).toHaveCount(1);
      await expect(page.locator('.gfm-fold-nav-current')).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test(`uses Evil fold keys and a modal guide on ${host}`, async ({}, testInfo) => {
    const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), {
      headless: true,
      channel: 'chromium',
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    });
    try {
      const page = await context.newPage();
      await page.route(`https://${host}/**`, route => route.fulfill({ status: 200, contentType: 'text/html', body: navigationHtml }));
      await page.goto(`https://${host}/owner/repo`);
      const navigationButton = page.locator('.gfm-fold-nav-button');
      const guide = page.getByRole('dialog', { name: 'Fold navigation shortcuts' });
      const current = page.locator('.gfm-fold-nav-current');
      const innerText = page.getByText('inner text');
      const thirdText = page.getByText('third');
      const fold = async (key: string) => {
        await page.keyboard.press('z');
        await page.keyboard.press(key === 'O' || key === 'R' ? `Shift+${key}` : key);
      };
      await expect(navigationButton).toBeVisible();
      await expect(page.locator('.gfm-fold-toolbar select')).toHaveCount(0);
      await navigationButton.click();
      await expect(guide).toBeHidden();
      await expect(navigationButton).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('?');
      await expect(guide).toBeVisible();
      await expect(guide.locator('.gfm-fold-nav-guide-row')).toHaveCount(21);
      await expect(guide).toContainText('Home / End');
      await expect(guide).toContainText('Close this guide');
      await guide.getByRole('button', { name: 'Close' }).click();
      await expect(guide).toBeHidden();
      await expect(navigationButton).toHaveAttribute('aria-pressed', 'true');
      await expect(current).toBeFocused();
      await navigationButton.click();
      await expect(navigationButton).toHaveAttribute('aria-pressed', 'false');
      await expect(navigationButton).toHaveText('Navigate ⌃⌥F');
      await expect(current).toHaveCount(0);
      await navigationButton.click();
      await expect(navigationButton).toHaveAttribute('aria-pressed', 'true');
      await expect(navigationButton).toHaveText('Exit ⎋');

      await page.keyboard.press('j');
      await page.keyboard.press('j');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Inner');
      await fold('c');
      await expect(innerText).toBeHidden();
      await fold('o');
      await expect(innerText).toBeVisible();
      await fold('a');
      await expect(innerText).toBeHidden();
      await fold('a');
      await expect(innerText).toBeVisible();
      await fold('m');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: One');
      await expect(page.getByRole('heading', { name: 'Two' })).toBeHidden();
      await fold('r');
      await expect(page.getByRole('heading', { name: 'Two' })).toBeVisible();
      await fold('m');
      await page.evaluate(() => {
        const testWindow = window as Window & { githubShortcutCount?: number };
        testWindow.githubShortcutCount = 0;
        window.addEventListener('keydown', event => {
          if (event.key === 'R') testWindow.githubShortcutCount = (testWindow.githubShortcutCount ?? 0) + 1;
        });
      });
      await fold('R');
      await expect(page.getByRole('heading', { name: 'Two' })).toBeVisible();
      await expect(navigationButton).toHaveAttribute('aria-pressed', 'true');
      expect(await page.evaluate(() => (window as Window & { githubShortcutCount?: number }).githubShortcutCount)).toBe(0);

      await page.keyboard.press('End');
      await fold('c');
      await expect(thirdText).toBeHidden();
      await page.keyboard.press('Home');
      await page.keyboard.press('j');
      await page.keyboard.press('j');
      await fold('c');
      await page.keyboard.press('k');
      await fold('c');
      await fold('o');
      await expect(page.getByRole('heading', { name: 'Inner' })).toBeVisible();
      await expect(innerText).toBeHidden();
      await fold('O');
      await expect(innerText).toBeVisible();
      await expect(thirdText).toBeHidden();

      await page.addStyleTag({ content: 'body { padding-top: 900px; padding-bottom: 1400px; }' });
      await page.evaluate(() => window.scrollTo(0, 0));
      const selected = await current.getAttribute('aria-label');
      const foldStates = await page.locator('.gfm-fold-button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-expanded')));
      await fold('z');
      const centerOffset = await current.evaluate(button => {
        const heading = button.closest('h1,h2,h3,h4,h5,h6')!;
        const rect = heading.getBoundingClientRect();
        return Math.abs(rect.top + rect.height / 2 - window.innerHeight / 2);
      });
      expect(centerOffset).toBeLessThan(2);
      await expect(current).toHaveAttribute('aria-label', selected!);
      expect(await page.locator('.gfm-fold-button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-expanded')))).toEqual(foldStates);
      await fold('t');
      const topOffset = await current.evaluate(button => button.closest('h1,h2,h3,h4,h5,h6')!.getBoundingClientRect().top);
      expect(Math.abs(topOffset - 112)).toBeLessThan(2);
      await expect(current).toHaveAttribute('aria-label', selected!);
      expect(await page.locator('.gfm-fold-button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-expanded')))).toEqual(foldStates);
      await fold('b');
      const bottomOffset = await current.evaluate(button => {
        const heading = button.closest('h1,h2,h3,h4,h5,h6')!;
        return heading.getBoundingClientRect().bottom - window.innerHeight;
      });
      expect(Math.abs(bottomOffset)).toBeLessThan(2);
      await expect(current).toHaveAttribute('aria-label', selected!);
      expect(await page.locator('.gfm-fold-button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-expanded')))).toEqual(foldStates);

      await page.keyboard.press('z');
      await expect(page.locator('.gfm-fold-nav-sequence')).toHaveCount(0);
      await page.keyboard.press('j');
      await expect(page.locator('.gfm-fold-nav-sequence')).toHaveCount(0);
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Inner');
      await page.keyboard.press('z');
      await page.keyboard.press('Escape');
      await expect(guide).toBeHidden();
      await expect(page.locator('.gfm-fold-nav-sequence')).toHaveCount(0);
      await expect(navigationButton).toBeFocused();
    } finally {
      await context.close();
    }
  });
}

test('summarizes the selected subtree through native messaging', async ({}, testInfo) => {
  const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), {
    headless: true, channel: 'chromium',
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    expect(await worker.evaluate(() => chrome.runtime.id)).toBe('baceblclnkaoahccecfaehagbjmnhenc');
    await worker.evaluate(() => {
      type State = { requests: string[]; delayResponse: boolean; closedEarly: boolean; fail: boolean; missing: boolean };
      const state: State = { requests: [], delayResponse: false, closedEarly: false, fail: false, missing: false };
      (globalThis as typeof globalThis & { fakeHost: State }).fakeHost = state;
      Object.defineProperty(chrome.runtime, 'connectNative', { configurable: true, value: () => {
        if (state.missing) throw new Error('Native host missing.');
        let disconnected = false;
        let completed = false;
        let requestType = '';
        const messages: Array<(value: unknown) => void> = [];
        const disconnects: Array<() => void> = [];
        const port = {
          onMessage: { addListener: (listener: (value: unknown) => void) => { messages.push(listener); } },
          onDisconnect: { addListener: (listener: () => void) => { disconnects.push(listener); } },
          postMessage: (request: { type: string; text?: string }) => {
            requestType = request.type;
            if (request.type === 'summarize') state.requests.push(request.text ?? '');
            setTimeout(() => {
              if (disconnected) return;
              completed = true;
              const response = request.type === 'models' ? { ok: true, models: ['test-model'] }
                : request.type === 'health' ? { ok: true, models: 1 }
                : state.fail ? { ok: false, error: 'Copilot provider failed.' }
                  : { ok: true, summary: '## Local summary\n\n**Purpose:** Explains the section.\n\n- First point\n\n| Item | Role |\n| --- | --- |\n| A | B |' };
              messages.forEach(listener => listener(response));
            }, state.delayResponse && request.type === 'summarize' ? 500 : 0);
          },
          disconnect: () => {
            if (!completed && requestType === 'summarize') state.closedEarly = true;
            disconnected = true;
            disconnects.forEach(listener => listener());
          },
        };
        return port;
      } });
    });
    const hostState = () => worker.evaluate(() => (globalThis as typeof globalThis & { fakeHost: { requests: string[]; closedEarly: boolean } }).fakeHost);
    const setHost = (values: Record<string, unknown>) => worker.evaluate(values => Object.assign((globalThis as typeof globalThis & { fakeHost: object }).fakeHost, values), values);
    const options = await context.newPage();
    await options.goto(await worker.evaluate(() => chrome.runtime.getURL('options.html')));
    await expect(options.getByText('Summaries send the selected section')).toBeVisible();
    await options.getByLabel('Maximum text sent to Copilot (characters)').fill('1000');
    await options.getByRole('button', { name: 'Save settings' }).click();
    await expect(options.getByRole('status')).toHaveText('Enter a text limit from 2,000 to 50,000.');
    await options.getByLabel('Maximum text sent to Copilot (characters)').fill('12000');
    await options.getByLabel('Copilot model').fill('test-model');
    await options.getByRole('button', { name: 'Save settings' }).click();
    await expect(options.getByRole('status')).toHaveText('Settings saved.');
    await options.getByRole('button', { name: 'Check connection' }).click();
    await expect(options.getByRole('status')).toHaveText('Copilot is ready.');
    await options.getByRole('button', { name: 'Load available models' }).click();
    await expect(options.getByRole('status')).toHaveText('1 model available.');
    await expect(options.locator('#models option')).toHaveAttribute('value', 'test-model');
    await options.close();
    const page = await context.newPage();
    await page.route('https://github.com/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: summaryHtml }));
    await page.goto('https://github.com/owner/repo');
    await expect(page.locator('.gfm-fold-button')).toHaveCount(3);
    await page.locator('.gfm-fold-nav-button').click();
    await page.keyboard.press('h');
    await expect(page.getByRole('heading', { name: 'Nested' })).toBeHidden();
    await setHost({ delayResponse: true });
    await page.keyboard.press('s');
    const dialog = page.getByRole('dialog', { name: 'Section summary' });
    await expect(dialog.getByRole('status')).toHaveText('Summarizing…');
    await expect(dialog.locator('.gfm-fold-summary-spinner')).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Local summary' })).toBeVisible();
    await expect(dialog.locator('.gfm-fold-summary-spinner')).toHaveCount(0);
    await setHost({ delayResponse: false });
    await expect(dialog.locator('.gfm-fold-summary-body strong')).toContainText('Purpose:');
    await expect(dialog.locator('li')).toContainText('First point');
    await expect(dialog.locator('table')).toContainText('Item');
    const openedOptions = context.waitForEvent('page');
    await dialog.getByRole('button', { name: 'Summary settings' }).click();
    const settingsPage = await openedOptions;
    await settingsPage.waitForLoadState();
    await expect(settingsPage).toHaveURL(await worker.evaluate(() => chrome.runtime.getURL('options.html')));
    await expect(settingsPage.getByRole('button', { name: 'Check connection' })).toBeVisible();
    await settingsPage.close();
    expect((await hostState()).requests).toHaveLength(1);
    expect((await hostState()).requests[0]).toContain('Nested');
    expect((await hostState()).requests[0]).toContain('nested text');
    for (const absent of ['Other', 'outside text', 'secret label', 'secret image', 'secret diagram', 'secret code']) expect((await hostState()).requests[0]).not.toContain(absent);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.locator('.gfm-fold-nav-current')).toBeFocused();
    await expect(page.locator('.gfm-fold-nav-button')).toHaveAttribute('aria-pressed', 'true');

    await page.keyboard.press('s');
    await expect(dialog.getByRole('heading', { name: 'Local summary' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Regenerate' })).toBeVisible();
    expect((await hostState()).requests).toHaveLength(1);
    await setHost({ delayResponse: true });
    await dialog.getByRole('button', { name: 'Regenerate' }).click();
    await expect(dialog.getByRole('status')).toHaveText('Summarizing…');
    await expect.poll(async () => (await hostState()).requests.length).toBe(2);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await hostState()).closedEarly).toBe(true);
    await setHost({ delayResponse: false });

    await page.keyboard.press('s');
    await expect(dialog.getByRole('button', { name: 'Regenerate' })).toBeVisible();
    expect((await hostState()).requests).toHaveLength(2);
    await page.keyboard.press('Escape');

    await page.locator('img').evaluate(element => element.setAttribute('alt', 'different excluded image'));
    await page.keyboard.press('s');
    await expect(dialog.getByRole('button', { name: 'Regenerate' })).toBeVisible();
    expect((await hostState()).requests).toHaveLength(2);
    await page.keyboard.press('Escape');

    await worker.evaluate(async () => chrome.storage.local.set({ model: 'another-model' }));
    await page.keyboard.press('s');
    await expect(dialog.getByRole('heading', { name: 'Local summary' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Regenerate' })).toBeHidden();
    expect((await hostState()).requests).toHaveLength(3);
    await page.keyboard.press('Escape');
    await worker.evaluate(async () => chrome.storage.local.set({ model: 'test-model' }));

    await page.locator('article.markdown-body > p').first().evaluate(element => { element.textContent = 'updated prose'; });
    await expect(page.locator('.gfm-fold-button')).toHaveCount(3);
    await expect(page.locator('.gfm-fold-nav-button')).toHaveAttribute('aria-pressed', 'false');
    await page.locator('.gfm-fold-nav-button').click();
    await page.keyboard.press('s');
    await expect(dialog.getByRole('heading', { name: 'Local summary' })).toBeVisible();
    expect((await hostState()).requests).toHaveLength(4);
    expect((await hostState()).requests[3]).toContain('updated prose');
    await page.keyboard.press('Escape');

    await worker.evaluate(async () => {
      const key = 'gfm-fold:summary-cache:v1';
      const cache = (await chrome.storage.local.get(key))[key] as Record<string, { createdAt: number }>;
      for (const entry of Object.values(cache)) entry.createdAt -= 24 * 60 * 60 * 1000;
      await chrome.storage.local.set({ [key]: cache });
    });
    await page.keyboard.press('s');
    await expect(dialog.getByRole('heading', { name: 'Local summary' })).toBeVisible();
    expect((await hostState()).requests).toHaveLength(5);
    await page.keyboard.press('Escape');

    await page.reload();
    await expect(page.locator('.gfm-fold-button')).toHaveCount(3);
    await page.locator('article.markdown-body > p').first().evaluate(element => { element.textContent = 'updated prose'; });
    await expect(page.locator('.gfm-fold-button')).toHaveCount(3);
    await page.locator('.gfm-fold-nav-button').click();
    await page.keyboard.press('s');
    await expect(dialog.getByRole('button', { name: 'Regenerate' })).toBeVisible();
    expect((await hostState()).requests).toHaveLength(5);
    await page.keyboard.press('Escape');

    await setHost({ fail: true });
    await worker.evaluate(async () => chrome.storage.local.set({ model: 'provider-error' }));
    await page.keyboard.press('s');
    await expect(dialog).toContainText('Could not create a summary. Check your Copilot sign-in and try again.');
    await expect(dialog.locator('.gfm-fold-summary-spinner')).toHaveCount(0);
    await page.keyboard.press('Escape');

    await setHost({ fail: false, missing: true });
    await worker.evaluate(async () => chrome.storage.local.set({ model: 'missing-helper' }));
    await page.keyboard.press('s');
    await expect(dialog).toContainText('Could not connect to Copilot. Run ./scripts/setup-macos.sh and check your Copilot sign-in.');
    await page.keyboard.press('Escape');
    const missingOptions = await context.newPage();
    await missingOptions.goto(await worker.evaluate(() => chrome.runtime.getURL('options.html')));
    await missingOptions.getByRole('button', { name: 'Check connection' }).click();
    await expect(missingOptions.getByRole('status')).toContainText('Could not connect to Copilot. Run ./scripts/setup-macos.sh and check your Copilot sign-in.');
    await missingOptions.close();
    await page.keyboard.press('Escape');
    await expect(page.locator('.gfm-fold-nav-button')).toHaveAttribute('aria-pressed', 'false');
  } finally {
    await context.close();
  }
});
