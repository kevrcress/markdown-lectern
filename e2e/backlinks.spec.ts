import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');

let app: ElectronApplication;
let page: Page;
let work: string;
let wiki: string;

test.beforeAll(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-links-'));
  wiki = path.join(work, 'wiki');
  cpSync(path.join(ROOT, 'fixtures', 'sample-wiki'), wiki, { recursive: true });
  app = await electron.launch({
    args: ['.', wiki],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: path.join(work, 'profile'), LECTERN_NO_SAMPLE: '1' },
  });
  page = await app.firstWindow();
});

test.afterAll(async () => {
  await app?.close();
  rmSync(work, { recursive: true, force: true });
});

const h1 = (): ReturnType<Page['locator']> => page.locator('.doc-body h1').first();
const linkedFrom = (): ReturnType<Page['locator']> => page.getByRole('region', { name: 'Linked from' });
const titles = (): ReturnType<Page['locator']> => linkedFrom().locator('.backlink-title');

async function openFromTree(name: string): Promise<void> {
  const tree = page.getByRole('navigation', { name: 'Pages and headings' });
  await tree.getByRole('button', { name, exact: true }).click();
}

async function menu(label: string): Promise<void> {
  await app.evaluate(({ Menu }, l) => {
    const view = Menu.getApplicationMenu()?.items.find((i) => i.label === 'View');
    view?.submenu?.items.find((i) => i.label === l)?.click();
  }, label);
}

test('a page lists the pages that link to it, and follows edits and new pages', async () => {
  await expect(h1()).toHaveText('Platform Wiki');
  await openFromTree('Glossary');
  await expect(h1()).toHaveText('Glossary');
  await expect(titles()).toHaveText(['Getting Started', 'Home']);
  await expect(linkedFrom().locator('mark').nth(1)).toHaveText('Tooling');
  await expect(linkedFrom()).toContainText('(a link to a heading on another page)');

  // A new page, and a link taken away.
  writeFileSync(
    path.join(wiki, 'Notes.md'),
    '# Notes\n\nTerms are in [[Glossary]] and <a href="Glossary.md">here</a>.\n',
  );
  await expect(titles()).toHaveText(['Getting Started', 'Home', 'Notes']);
  await expect(linkedFrom().locator('.backlink').nth(2).locator('mark')).toHaveText(['Glossary', 'here']);
  writeFileSync(path.join(wiki, 'Getting-Started.md'), '# Getting started\n\nNo links now.\n');
  await expect(titles()).toHaveText(['Home', 'Notes']);

  // A new tab with ⌘/Ctrl, or in place.
  await titles()
    .nth(1)
    .click({ modifiers: ['ControlOrMeta'] });
  await expect(page.getByRole('tab')).toHaveCount(2);
  await titles().first().click();
  await expect(h1()).toHaveText('Platform Wiki');
  // Nothing links to Notes, so it has no list.
  await openFromTree('Notes');
  await expect(h1()).toHaveText('Notes');
  await expect(linkedFrom()).toHaveCount(0);
});

test('the link map shows the wiki, and opens the page clicked or searched for', async () => {
  await openFromTree('Glossary');
  await expect(h1()).toHaveText('Glossary');
  await page.getByRole('button', { name: 'Link map' }).click();
  const map = page.getByRole('dialog', { name: /^Link map of/ });
  const canvas = map.locator('canvas');
  await expect(map).toBeVisible();
  await expect(canvas).toHaveAttribute('data-settled', 'true');
  const summary = map.locator('.map-summary');
  const whole = Number.parseInt((await summary.textContent()) ?? '', 10);
  expect(whole).toBeGreaterThan(8);
  if (process.env['LECTERN_E2E_SHOTS'])
    await page.screenshot({ path: path.join(process.env['LECTERN_E2E_SHOTS'], 'map-whole.png') });

  // Around Glossary: itself, Home and Notes.
  await map.getByRole('button', { name: 'Around this page' }).click();
  await expect(summary).toContainText('3 pages, 2 links');
  await map.getByRole('button', { name: 'Whole wiki' }).click();
  await expect(summary).toContainText(`${whole} pages`);
  await expect(canvas).toHaveAttribute('data-settled', 'true');

  // Choosing a match brings its dot to the middle, where a click opens the page.
  await map.getByRole('searchbox', { name: 'Find a page' }).fill('rolling');
  await map.getByRole('button', { name: 'Rolling back' }).focus();
  const box = await map.locator('.map-stage').boundingBox();
  if (!box) throw new Error('no stage');
  await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2);
  await expect(map.locator('.map-stage')).toHaveClass(/over/);
  if (process.env['LECTERN_E2E_SHOTS'])
    await page.screenshot({ path: path.join(process.env['LECTERN_E2E_SHOTS'], 'map-find.png') });
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(map).toHaveCount(0);
  await expect(h1()).toHaveText('Rolling back');

  // From the menu; Enter opens the first match; Esc closes and leaves the page alone.
  await menu('Link Map');
  await map.getByRole('searchbox', { name: 'Find a page' }).fill('home');
  // The map fetches its pages each time it opens, and Enter does nothing until there is a match.
  await expect(map.getByRole('button', { name: 'Home', exact: true })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(h1()).toHaveText('Platform Wiki');
  await menu('Link Map');
  await expect(map).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(map).toHaveCount(0);
  await expect(h1()).toHaveText('Platform Wiki');
  if (process.env['LECTERN_E2E_SHOTS']) {
    await openFromTree('Glossary');
    await expect(linkedFrom()).toBeVisible();
    await page.screenshot({ path: path.join(process.env['LECTERN_E2E_SHOTS'], 'linked-from.png') });
  }
});

test('the link map opens again right after a page is opened from it', async () => {
  const map = page.getByRole('dialog', { name: /^Link map of/ });
  await menu('Link Map');
  await map.getByRole('searchbox', { name: 'Find a page' }).fill('rolling');
  await expect(map.getByRole('button', { name: 'Rolling back' })).toBeVisible();
  // The map is gone at once, not a frame later: on a slow computer the menu command can come before that frame.
  const gone = await map.getByRole('button', { name: 'Rolling back' }).evaluate(async (button) => {
    (button as HTMLElement).click();
    await Promise.resolve();
    return document.querySelector('.link-map') === null;
  });
  expect(gone).toBe(true);
  await menu('Link Map');
  await expect(h1()).toHaveText('Rolling back');
  await expect(map).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(map).toHaveCount(0);
});
