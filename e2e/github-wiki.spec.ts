import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');

let app: ElectronApplication;
let page: Page;
let work: string;
let wiki: string;

test.beforeAll(async () => {
  // A copy of the fixture, as one test edits the footer on disk, and a throwaway profile.
  work = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-gh-'));
  wiki = path.join(work, 'sample.wiki');
  cpSync(path.join(ROOT, 'fixtures', 'github-wiki'), wiki, { recursive: true });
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

const body = (): ReturnType<Page['locator']> => page.locator('.doc-body');
const crumbs = (): ReturnType<Page['locator']> => page.locator('.crumbs');

test('a GitHub wiki opens on Home, with its sidebar above the tree and its footer under the page', async () => {
  await expect(crumbs()).toContainText('Home');
  await expect(body()).toContainText('Welcome to the sample GitHub wiki');
  const tree = page.getByRole('tree', { name: 'Pages' });
  await expect(tree.locator(':scope > .row .row-label').first()).toHaveText('Home');
  await expect(tree).not.toContainText('_Sidebar');
  await expect(page.getByRole('navigation', { name: 'Wiki sidebar' })).toContainText('Deep Page');
  await expect(page.locator('.wiki-footer')).toContainText('Sample footer');
});

test('[[Page]] links in the page and in the sidebar open their pages, wherever they live', async () => {
  await body().getByRole('link', { name: 'deployment guide' }).click();
  await expect(body()).toContainText('A page in a subfolder');
  await expect(crumbs()).toContainText('Deep Page');

  await page.getByRole('navigation', { name: 'Wiki sidebar' }).getByRole('link', { name: 'Getting Started' }).click();
  await expect(body().locator('h2#install-the-tool')).toBeVisible();

  await expect(page.locator('.wiki-footer').getByRole('link', { name: 'Getting Started' })).toBeVisible();
  await body().getByRole('link', { name: 'Home' }).click();
  await expect(body()).toContainText('Welcome to the sample GitHub wiki');
  await expect(body().locator('a.broken', { hasText: 'Missing Page' })).toBeVisible();
});

test('editing _Footer.md updates the footer under the open page', async () => {
  const file = path.join(wiki, '_Footer.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace('Sample footer.', 'Updated footer.'));
  await expect(page.locator('.wiki-footer')).toContainText('Updated footer');
});
