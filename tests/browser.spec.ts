import { test, expect, chromium } from '@playwright/test';
import { resolve } from 'node:path';

const extensionPath = resolve('dist');
const html = `<!doctype html><html><body><article class="markdown-body entry-content" itemprop="text"><div class="markdown-heading"><h1>One</h1><a id="one" class="anchor" href="#one">#</a></div><p>first</p><div class="markdown-heading"><h2>Two</h2><a id="two" class="anchor" href="#two">#</a></div><p>second</p><div class="markdown-heading"><h1>Three</h1><a id="three" class="anchor" href="#three">#</a></div><p>third</p></article></body></html>`;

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
}
