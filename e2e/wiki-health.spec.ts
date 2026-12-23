import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const SHOTS = process.env['LECTERN_E2E_SHOTS'];

let app: ElectronApplication;
let page: Page;
let work: string;
let wiki: string;

test.beforeAll(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-health-'));
  wiki = path.join(work, 'wiki');
  mkdirSync(path.join(wiki, 'Guides'), { recursive: true });
  const filler = Array<string>(12).fill('Some text to read. '.repeat(40));
  const write = (rel: string, ...parts: string[]): void => writeFileSync(path.join(wiki, rel), parts.join('\n\n'));
  writeFileSync(path.join(wiki, '.order'), 'Home\nListed\n');
  write(
    'Home.md',
    '# Home',
    '[linked](Guides/Linked.md)',
    ...filler,
    'See the [old plan](Old-plan.md) first.',
    ...filler,
  );
  write('Listed.md', '# Listed', ...filler, '![A chart](img/chart.png)', ...filler);
  write('Loose.md', '# Loose', 'Nothing leads here. [Home](Home.md)');
  write('Guides/Linked.md', '# Linked', 'Text.');
  const old = new Date(Date.now() - 800 * 24 * 3600 * 1000);
  utimesSync(path.join(wiki, 'Guides', 'Linked.md'), old, old);
  app = await electron.launch({
    args: ['.', wiki],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: path.join(work, 'profile'), LECTERN_NO_SAMPLE: '1' },
  });
  page = await app.firstWindow();
  await expect(h1()).toHaveText('Home');
});

test.afterAll(async () => {
  await app?.close();
  rmSync(work, { recursive: true, force: true });
});

const h1 = (): ReturnType<Page['locator']> => page.locator('.doc-body h1').first();
const report = (): ReturnType<Page['locator']> => page.getByRole('dialog', { name: 'Health of wiki' });
const section = (name: string): ReturnType<Page['locator']> =>
  report().getByRole('group', { name: 'What to show' }).getByRole('button', { name });

async function menu(label: string): Promise<void> {
  await app.evaluate(({ Menu }, l) => {
    const view = Menu.getApplicationMenu()?.items.find((i) => i.label === 'View');
    view?.submenu?.items.find((i) => i.label === l)?.click();
  }, label);
}

test('lists broken links, missing images and orphans, and opens the page at the problem', async () => {
  await menu('Wiki Health');
  await expect(section('Broken links')).toHaveText(/Broken links\s*1$/);
  await expect(section('Missing images')).toHaveText(/Missing images\s*1$/);
  await expect(section('Orphan pages')).toHaveText(/Orphan pages\s*1$/);
  const item = report().locator('.health-item');
  await expect(item).toHaveText(/See the old plan first\.\s*\/Old-plan\.md/);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'health-links.png') });

  // Far down the page, so opening it has to scroll.
  await item.click();
  await expect(report()).toHaveCount(0);
  await expect(h1()).toHaveText('Home');
  const link = page.locator('.doc-body a.broken');
  await expect(link).toBeInViewport();
  await expect(link).toHaveClass(/changed/);

  await page.getByRole('button', { name: 'Wiki health' }).click();
  await section('Missing images').click();
  await expect(report().locator('.health-title')).toHaveText('Listed');
  await report().locator('.health-item').click();
  await expect(h1()).toHaveText('Listed');
  await expect(page.locator('.doc-body .missing')).toBeInViewport();

  // It opens where it was left.
  await menu('Wiki Health');
  await expect(section('Missing images')).toHaveAttribute('aria-pressed', 'true');
  await section('Orphan pages').click();
  await expect(report().locator('.health-title')).toHaveText(['Loose']);
});

test('sorts pages by last change, marks old ones, and follows edits', async () => {
  await section('Last updated').click();
  const names = report().locator('tbody .health-title');
  await expect(names).toHaveCount(4);
  await expect(names.first()).toHaveText('Linked');
  await expect(report().locator('tbody tr').first()).toContainText('old');
  await expect(report().locator('.health-old')).toHaveCount(1);
  await expect(report()).toContainText('1 page has not changed in the last 12 months.');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'health-changed.png') });
  await report().getByRole('button', { name: 'Last changed' }).click();
  await expect(names.last()).toHaveText('Linked');
  await report().getByRole('button', { name: 'Page', exact: true }).click();
  await expect(names).toHaveText(['Home', 'Linked', 'Listed', 'Loose']);

  // Fixing things on disk shows without reopening the report.
  writeFileSync(path.join(wiki, 'Old-plan.md'), '# Old plan\n\n[Loose](Loose.md)\n');
  await expect(section('Broken links')).toHaveText(/0$/);
  await expect(section('Orphan pages')).toHaveText(/0$/);
  await expect(section('Last updated')).toHaveText(/5$/);
  await section('Broken links').click();
  await expect(report()).toContainText('No broken links.');
});

test('the link map can show health', async () => {
  await menu('Link Map');
  await expect(report()).toHaveCount(0);
  const map = page.getByRole('dialog', { name: 'Link map of wiki' });
  await expect(map.getByRole('list', { name: 'Health' })).toHaveCount(0);
  await map.getByRole('button', { name: 'Show health' }).click();
  await expect(map.getByRole('list', { name: 'Health' }).getByRole('listitem')).toHaveText([
    /Broken links or images\s*1/,
    /Orphan pages\s*0/,
    /Not changed lately\s*1/,
  ]);
  await expect(map.locator('canvas')).toHaveAttribute('data-settled', 'true');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'health-map.png') });
  // A new page shows on the open map.
  writeFileSync(path.join(wiki, 'Newcomer.md'), '# Newcomer');
  await expect(map.locator('.map-summary')).toContainText('6 pages');
  await expect(map.getByRole('listitem').filter({ hasText: 'Orphan pages' })).toContainText('1');
  await page.keyboard.press('Escape');
  await expect(map).toHaveCount(0);
});

test('the way back is a button that can be clicked, clear of the window’s own buttons', async () => {
  const views = [
    ['Wiki health', report()],
    ['Link map', page.getByRole('dialog', { name: 'Link map of wiki' })],
  ] as const;
  for (const [button, view] of views) {
    await page.getByRole('button', { name: button, exact: true }).click();
    const back = view.getByRole('button', { name: 'Back to page' });
    await expect(back).toBeVisible();
    // The Mac's window buttons take up the first 68px or so.
    const box = await back.boundingBox();
    if (process.platform === 'darwin') expect(box?.x).toBeGreaterThan(72);
    // Level with them: their middle is 20px down.
    expect(Math.abs((box?.y ?? 0) + (box?.height ?? 0) / 2 - 20)).toBeLessThanOrEqual(3);
    // A spot that drags the window never gets the click, which a test's own clicks would not show.
    const regions = await view
      .locator('.zoom-bar button')
      .evaluateAll((all) => [...new Set(all.map((el) => getComputedStyle(el).getPropertyValue('-webkit-app-region')))]);
    expect(regions).toEqual(['no-drag']);
    // Every button fits, down to the smallest window.
    for (const w of [480, 620, 1280]) {
      await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0]?.setSize(width, 860), w);
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(w);
      for (const b of await view.locator('.zoom-bar button').all()) await expect(b).toBeInViewport({ ratio: 1 });
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `back-${button.slice(0, 4)}-${w}.png`) });
    }
    await back.click();
    await expect(view).toHaveCount(0);
  }
});
