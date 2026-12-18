import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const WIKI = path.join(ROOT, 'fixtures', 'sample-wiki');

let app: ElectronApplication;
let page: Page;
let profile: string;

test.beforeAll(async () => {
  profile = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-book-'));
  app = await electron.launch({
    args: ['.', WIKI],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: profile, LECTERN_NO_SAMPLE: '1' },
  });
  page = await app.firstWindow();
  await expect(page.locator('.doc-body h1').first()).toHaveText('Platform Wiki');
});

test.afterAll(async () => {
  await app?.close();
  rmSync(profile, { recursive: true, force: true });
});

/** Answer the next save dialog with `file`. */
async function saveTo(file: string): Promise<void> {
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog;
  }, file);
}

/** Pages and bookmark entries in a PDF Chromium wrote. */
function pdfStats(file: string): { pages: number; bookmarks: number } {
  const text = readFileSync(file).toString('latin1');
  return {
    pages: (text.match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length,
    bookmarks: (text.match(/\/Title\s*[(<]/g) ?? []).length,
  };
}

test('File › Export Wiki as PDF saves every page of the wiki in one PDF, with bookmarks', async () => {
  const out = path.join(profile, 'wiki.pdf');
  await saveTo(out);
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.webContents.send('lectern:menu', 'export-wiki-pdf');
  });
  await expect(page.getByRole('status').filter({ hasText: 'Saved “wiki.pdf”' })).toBeVisible({ timeout: 30_000 });
  expect(readFileSync(out).subarray(0, 5).toString()).toBe('%PDF-');
  const { pages, bookmarks } = pdfStats(out);
  // Title, contents, and 13 pages each on a new sheet (one page follows its folder's title on the same sheet).
  expect(pages).toBeGreaterThanOrEqual(13);
  expect(bookmarks).toBeGreaterThanOrEqual(13);
  // The book is gone again and the open page is untouched.
  await expect(page.locator('.book-print')).toHaveCount(0);
  await expect(page.locator('.doc-body h1').first()).toHaveText('Platform Wiki');
});

test('right-click › Export Folder as PDF saves just that folder', async () => {
  const out = path.join(profile, 'runbooks.pdf');
  await saveTo(out);
  // Choose the export item from the native context menu as soon as it is shown.
  await app.evaluate(({ Menu }) => {
    const build = Menu.buildFromTemplate.bind(Menu);
    Menu.buildFromTemplate = ((template: Electron.MenuItemConstructorOptions[]) => {
      const menu = build(template);
      const item = template.find(
        (t) => t.label === 'Export with Sub-pages as PDF…' || t.label === 'Export Folder as PDF…',
      );
      if (item?.click)
        menu.popup = (() => item.click?.(undefined as never, undefined, undefined as never)) as typeof menu.popup;
      return menu;
    }) as typeof Menu.buildFromTemplate;
  });
  await page
    .getByRole('tree', { name: 'Pages' })
    .getByRole('button', { name: 'Runbooks', exact: true })
    .click({ button: 'right' });
  await expect(page.getByRole('status').filter({ hasText: 'Saved “runbooks.pdf”' })).toBeVisible({ timeout: 30_000 });
  const whole = pdfStats(path.join(profile, 'wiki.pdf'));
  const part = pdfStats(out);
  // Runbooks and its three pages: fewer pages than the whole wiki, more than one.
  expect(part.pages).toBeGreaterThanOrEqual(4);
  expect(part.pages).toBeLessThan(whole.pages);
});
