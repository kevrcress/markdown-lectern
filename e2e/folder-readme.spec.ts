import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');

let app: ElectronApplication;
let page: Page;
let work: string;

test.beforeAll(async () => {
  // A small docs folder in the GitHub style: a README at the root and one per folder.
  work = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-readme-'));
  const docs = path.join(work, 'docs');
  mkdirSync(path.join(docs, 'guides'), { recursive: true });
  writeFileSync(path.join(docs, 'README.md'), '# Docs home\n\nSee the [guides](guides/).\n');
  writeFileSync(path.join(docs, 'guides', 'README.md'), '# Guides overview\n\nStart with [setup](setup.md).\n');
  writeFileSync(path.join(docs, 'guides', 'setup.md'), '# Setup\n');
  app = await electron.launch({
    args: ['.', docs],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: path.join(work, 'profile'), LECTERN_NO_SAMPLE: '1' },
  });
  page = await app.firstWindow();
});

test.afterAll(async () => {
  await app?.close();
  rmSync(work, { recursive: true, force: true });
});

const tree = (): ReturnType<Page['getByRole']> => page.getByRole('tree', { name: 'Pages' });
const labels = (): ReturnType<Page['locator']> => tree().locator('.row .row-label');

/** Click View › Use README as Folder Page, as the menu would. */
async function toggleSetting(): Promise<void> {
  await app.evaluate(({ Menu }) => {
    const find = (items: Electron.MenuItem[]): Electron.MenuItem | undefined => {
      for (const item of items) {
        if (item.label === 'Use README as Folder Page') return item;
        const sub = item.submenu ? find(item.submenu.items) : undefined;
        if (sub) return sub;
      }
      return undefined;
    };
    const item = find(Menu.getApplicationMenu()?.items ?? []);
    if (!item) throw new Error('No "Use README as Folder Page" menu item');
    item.click();
  });
}

test('by default a folder’s README is its page, and the root README opens first', async () => {
  await expect(page.locator('.doc-body h1').first()).toHaveText('Docs home');
  await expect(labels()).toHaveText(['README', 'guides']);
  await page.locator('.doc-body a', { hasText: 'guides' }).click();
  await expect(page.locator('.doc-body h1').first()).toHaveText('Guides overview');
  await expect(page.locator('.crumbs')).not.toContainText('README');
});

test('turning the setting off lists each README as a page of its own again, and back', async () => {
  await toggleSetting();
  await tree().getByRole('button', { name: 'Expand guides' }).click();
  await expect(labels()).toHaveText(['guides', 'README', 'setup', 'README']);
  await toggleSetting();
  await expect(labels().first()).toHaveText('README');
  await expect(tree().getByRole('button', { name: 'guides', exact: true })).toBeVisible();
});
