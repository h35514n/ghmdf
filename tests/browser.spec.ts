import { test, expect, chromium } from '@playwright/test';
import { resolve } from 'node:path';

const extensionPath = resolve('dist');
const html = `<!doctype html><html><body><article class="markdown-body entry-content" itemprop="text"><div class="markdown-heading"><h1>One</h1><a id="one" class="anchor" href="#one">#</a></div><p>first</p><div class="markdown-heading"><h2>Two</h2><a id="two" class="anchor" href="#two">#</a></div><p>second</p><div class="markdown-heading"><h1>Three</h1><a id="three" class="anchor" href="#three">#</a></div><p>third</p></article></body></html>`;
const navigationHtml = `<!doctype html><html><body><input aria-label="Search notes"><dialog>Dialog</dialog><div role="dialog" aria-modal="true" hidden>Inactive dialog</div><article class="markdown-body entry-content" itemprop="text"><div class="markdown-heading"><h1>One</h1><a id="one" class="anchor" href="#one">#</a></div><p>first</p><div class="markdown-heading"><h2>Two</h2><a id="two" class="anchor" href="#two">#</a></div><p>second</p><div class="markdown-heading"><h3>Inner</h3><a id="inner" class="anchor" href="#inner">#</a></div><p>inner text</p><div class="markdown-heading"><h1>Three</h1><a id="three" class="anchor" href="#three">#</a></div><p>third</p></article></body></html>`;

for (const host of ['github.com', 'tenant.ghe.com']) {
  test(`folds, persists, and navigates on ${host}`, async ({}, testInfo) => {
    const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), {
      headless: true,
      channel: 'chromium',
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    });
    try {
      const page = await context.newPage();
      await page.route(`https://${host}/**`, route => route.fulfill({ status: 200, contentType: 'text/html', body: html }));
      await page.goto(`https://${host}/owner/repo`);
      await expect(page.locator('.gfm-fold-button')).toHaveCount(3);
      await page.locator('.gfm-fold-button').first().focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('h2')).toBeHidden();
      await expect(page.locator('#one')).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Three' })).toBeVisible();
      await page.reload();
      await expect(page.locator('h2')).toBeHidden();
      await page.locator('.gfm-fold-toolbar select').selectOption('expand-all');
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
      const hint = page.locator('.gfm-fold-nav-hint');
      await expect(page.locator('.gfm-fold-button')).toHaveCount(4);

      const input = page.getByRole('textbox', { name: 'Search notes' });
      await input.focus();
      await page.keyboard.press('Alt+Shift+f');
      await expect(hint).toBeHidden();
      await expect(input).toBeFocused();
      await page.evaluate(() => document.querySelector('dialog')!.showModal());
      await page.keyboard.press('Alt+Shift+f');
      await expect(hint).toBeHidden();
      await page.evaluate(() => document.querySelector('dialog')!.close());

      const navigationButton = page.getByRole('button', { name: 'Navigate headings' });
      await navigationButton.focus();
      await page.keyboard.press('Alt+Shift+f');
      await expect(hint).toBeVisible();
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: One');
      await page.keyboard.press('ArrowDown');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Two');
      await page.keyboard.press('ArrowRight');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Inner');
      await page.keyboard.press('ArrowLeft');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: Inner');
      await page.keyboard.press('ArrowLeft');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Two');
      await page.keyboard.press('ArrowLeft');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: Two');
      await expect(page.getByRole('heading', { name: 'Inner' })).toBeHidden();
      await page.keyboard.press('ArrowRight');
      await expect(page.getByRole('heading', { name: 'Inner' })).toBeVisible();
      await page.keyboard.press('ArrowRight');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: Inner');
      await page.keyboard.press('Shift+ArrowLeft');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: One');
      await expect(page.getByRole('heading', { name: 'Two' })).toBeHidden();
      await page.keyboard.press('ArrowDown');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: Three');
      await page.keyboard.press('Shift+ArrowRight');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Three');
      await expect(page.getByRole('heading', { name: 'Inner' })).toBeVisible();
      await page.keyboard.press('Home');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: One');
      await page.keyboard.press('End');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Three');
      await page.keyboard.press('ArrowDown');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Three');
      await page.keyboard.press('Enter');
      await expect(current).toHaveAttribute('aria-label', 'Expand section: Three');
      await page.keyboard.press('Space');
      await expect(current).toHaveAttribute('aria-label', 'Collapse section: Three');
      await page.keyboard.press('Escape');
      await expect(hint).toBeHidden();
      await expect(navigationButton).toBeFocused();

      await navigationButton.click();
      await expect(hint).toBeVisible();
      await page.keyboard.press('Tab');
      await expect(hint).toBeHidden();
      await expect(current).toHaveCount(0);
      await expect(page.locator('#one')).toBeFocused();

      await navigationButton.click();
      await page.keyboard.press('Shift+ArrowLeft');
      await page.keyboard.press('Escape');
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Two' })).toBeHidden();
      await page.locator('.gfm-fold-toolbar select').selectOption('expand-all');
      await navigationButton.click();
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
}
