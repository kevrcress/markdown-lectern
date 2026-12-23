import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const SHOTS = process.env['LECTERN_E2E_SHOTS'];

let app: ElectronApplication;
let page: Page;
let work: string;
let wiki: string;

test.beforeAll(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-preview-'));
  wiki = path.join(work, 'wiki');
  cpSync(path.join(ROOT, 'fixtures', 'sample-wiki'), wiki, { recursive: true });
  const filler = 'Some text to read. '.repeat(60);
  writeFileSync(
    path.join(wiki, 'Home.md'),
    [
      '# Previews',
      'The [plan](Plan.md), its [steps](Plan.md#steps), a [lost page](Nowhere.md) and a [site](https://example.com/a?b=1).',
      'A claim[^1].',
      ...Array<string>(8).fill(filler),
      'The [last link](Glossary.md).',
      '[^1]: The **source** of the claim.',
    ].join('\n\n'),
  );
  writeFileSync(
    path.join(wiki, 'Plan.md'),
    [
      '# The plan',
      '![chart](https://example.com/chart.png)',
      'We ship on **Friday**, see [the glossary](Glossary.md). <img src=x onerror="document.title=\'owned\'">',
      '## Steps',
      '1. Build\n2. Ship',
      '## Later',
      'Not in the steps.',
    ].join('\n\n'),
  );
  app = await electron.launch({
    args: ['.', wiki],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: path.join(work, 'profile'), LECTERN_NO_SAMPLE: '1' },
  });
  page = await app.firstWindow();
  await expect(page.locator('.doc-body h1')).toHaveText('Previews');
});

test.afterAll(async () => {
  await app?.close();
  rmSync(work, { recursive: true, force: true });
});

const card = (): ReturnType<Page['locator']> => page.getByRole('tooltip');
const link = (name: string): ReturnType<Page['locator']> =>
  page.locator('.doc-body').getByRole('link', { name, exact: true });

/**
 * Point at a link until its card shows `text`. When another window opens under the computer's real pointer, the
 * page is told that the pointer left, which rightly closes the card; so point again.
 */
async function pointAt(target: ReturnType<Page['locator']>, text: string): Promise<void> {
  await expect(async () => {
    await page.mouse.move(2, 2);
    await target.hover();
    await expect(card()).toContainText(text, { timeout: 1500 });
  }).toPass();
}

test('hovering a link shows the start of its page or section', async () => {
  await pointAt(link('plan'), 'Plan');
  await expect(card().locator('.linkcard-title')).toHaveText('Plan');
  await expect(card()).toContainText('We ship on Friday, see the glossary.');
  await expect(card()).not.toContainText('Build');
  // Words only: nothing to load, follow or run.
  await expect(card().locator('img, a, button, [id]')).toHaveCount(0);
  expect(await page.title()).not.toContain('owned');
  await expect(link('plan')).toHaveAttribute('aria-describedby', /.+/);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'preview-page.png') });

  await pointAt(link('steps'), 'Steps');
  await expect(card().locator('.linkcard-title')).toHaveText('Steps');
  await expect(card().locator('.linkcard-page')).toHaveText('Plan');
  await expect(card().locator('li')).toHaveText(['Build', 'Ship']);
  await expect(card()).not.toContainText('Later');

  // The pointer can move onto the card; leaving it closes the card.
  await expect(async () => {
    await pointAt(link('steps'), 'Steps');
    await card().hover();
    await page.waitForTimeout(400);
    await expect(card()).toBeVisible({ timeout: 100 });
  }).toPass();
  await page.mouse.move(5, 400);
  await expect(card()).toHaveCount(0);

  // An edit shows the next time.
  writeFileSync(path.join(wiki, 'Plan.md'), '# The plan\n\nNow on Monday.\n\n## Steps\n\n1. Build\n');
  await pointAt(link('plan'), 'Now on Monday.');
  await expect(card()).toContainText('Now on Monday.');
});

test('footnotes, websites and missing pages have cards too', async () => {
  await pointAt(page.locator('.footnote-ref a'), 'The source of the claim.');
  await expect(card()).toHaveText('The source of the claim.');
  await pointAt(link('site'), 'https://example.com/a?b=1');
  await expect(card()).toHaveText('https://example.com/a?b=1');
  await pointAt(link('lost page'), 'Page not found');
  await expect(card()).toContainText('Page not found');
  await expect(card()).toContainText('/Nowhere.md');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'preview-broken.png') });
  // Clicking still explains, and offers to search.
  await link('lost page').click();
  await expect(page.getByRole('dialog', { name: 'Broken link' })).toBeVisible();
  await expect(card()).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('the keyboard shows a card on focus, and Esc closes it', async () => {
  await page.mouse.move(5, 400);
  await page.locator('main').focus();
  await page.keyboard.press('Tab');
  await expect(link('plan')).toBeFocused();
  await expect(card().locator('.linkcard-title')).toHaveText('Plan');
  await page.keyboard.press('Escape');
  await expect(card()).toHaveCount(0);
  await expect(link('plan')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(card().locator('.linkcard-title')).toHaveText('Steps');
  // Also when focus has to scroll to the link.
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  await expect(link('last link')).toBeFocused();
  await expect(card().locator('.linkcard-title')).toHaveText('Glossary');
  await expect(card()).toBeInViewport({ ratio: 1 });
  // Following the link takes the card away.
  await page.keyboard.press('Enter');
  await expect(page.locator('.doc-body h1')).toHaveText('Glossary');
  await expect(card()).toHaveCount(0);
});
