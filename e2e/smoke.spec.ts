import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const WIKI = path.join(ROOT, 'fixtures', 'sample-wiki');

let app: ElectronApplication;
let page: Page;
let profile: string;

test.beforeAll(async () => {
  // A throwaway profile, so the test never reads or writes the real settings, themes or recent list.
  profile = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-'));
  app = await electron.launch({
    args: ['.', WIKI],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: profile, LECTERN_NO_SAMPLE: '1' },
  });
  page = await app.firstWindow();
  // Record external-link requests instead of opening a browser.
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    (globalThis as unknown as { __opened: string[] }).__opened = opened;
    shell.openExternal = async (url: string): Promise<void> => {
      opened.push(url);
    };
  });
});

test.afterAll(async () => {
  await app?.close();
  rmSync(profile, { recursive: true, force: true });
});

const tree = (): ReturnType<Page['getByRole']> => page.getByRole('tree', { name: 'Pages' });
const h1 = (): ReturnType<Page['locator']> => page.locator('.doc-body h1').first();

test('opens the sample wiki on its first page, with the tree in .order order', async () => {
  await expect(h1()).toHaveText('Platform Wiki');
  const labels = tree().locator(':scope > .row .row-label');
  await expect(labels).toHaveText([
    'Home',
    'Getting Started',
    'Architecture',
    'Runbooks',
    'Decisions',
    'Appendix',
    'Glossary',
  ]);
});

test('the renderer has no Node access', async () => {
  const leaks = await page.evaluate(() => ({
    require: typeof (window as unknown as { require?: unknown }).require,
    process: typeof (window as unknown as { process?: unknown }).process,
    bridge: Object.keys((window as unknown as { lectern: object }).lectern).length > 0,
  }));
  expect(leaks).toEqual({ require: 'undefined', process: 'undefined', bridge: true });
});

test('navigates through the tree and a link, with decoded titles in the breadcrumb', async () => {
  await tree().getByRole('button', { name: 'Runbooks', exact: true }).click();
  await expect(h1()).toHaveText('Runbooks');
  await page.locator('.doc-body a', { hasText: 'Deploying a service' }).click();
  await expect(h1()).toHaveText('Deploying a service');
  await expect(page.locator('.crumbs')).toContainText('Runbooks');
  // The current page's headings are nested under it in the tree.
  await expect(tree().locator('.outline button').first()).toHaveText('Before you start');
  // ::: mermaid is drawn.
  await page.locator('.doc-body h2#how-a-release-flows').scrollIntoViewIfNeeded();
  await expect(page.locator('.mermaid svg').first()).toBeVisible();
});

test('external links go to the default browser, not the window', async () => {
  const before = page.url();
  await page.evaluate(() => {
    const a = document.createElement('a');
    a.href = 'https://example.com/docs';
    a.dataset['link'] = 'external';
    a.textContent = 'external';
    document.querySelector('.doc-body')?.append(a);
  });
  await page.locator('.doc-body a', { hasText: 'external' }).click();
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { __opened: string[] }).__opened))
    .toEqual(['https://example.com/docs']);
  expect(page.url()).toBe(before);
});

test('quick open finds a page and opens it', async () => {
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Search pages, headings and text' });
  await input.fill('rolling');
  const first = page.locator('.res').first();
  await expect(first.locator('.rk')).toHaveText('Page');
  await expect(first.locator('mark')).toHaveText('Rolling');
  await input.press('Enter');
  await expect(h1()).toHaveText('Rolling back');
  await expect(page.locator('.scrim')).toHaveCount(0);
});

test('switching themes changes the root class and the tokens', async () => {
  await page.getByRole('button', { name: /^Theme:/ }).click();
  await page.getByRole('button', { name: /Late Night/ }).click();
  const root = page.locator('.mdv');
  await expect(root).toHaveClass(/\bt-night\b/);
  const bg = await root.evaluate((el) => getComputedStyle(el).getPropertyValue('--bg').trim());
  expect(bg).toBe('#1A1C21');
  // Reading options apply as root classes too.
  await page.getByRole('group', { name: 'Content width' }).getByRole('button', { name: 'Wide' }).click();
  await expect(root).toHaveClass(/\bw-wide\b/);
  // Escape closes the panel (the topmost layer).
  await page.keyboard.press('Escape');
  await expect(page.getByRole('complementary', { name: 'Theme' })).toHaveCount(0);
});

test('the tree is keyboard navigable', async () => {
  const home = tree().getByRole('button', { name: 'Home', exact: true });
  await home.focus();
  await page.keyboard.press('ArrowDown');
  await expect(tree().getByRole('button', { name: 'Getting Started', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(tree().getByRole('button', { name: 'Architecture', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(tree().getByRole('button', { name: 'Message bus', exact: true })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(tree().getByRole('button', { name: 'Message bus', exact: true })).toHaveCount(0);
});

test('below 820px the rail becomes a drawer', async () => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(520, 860));
  const rail = page.locator('.rail');
  await expect(rail).toBeHidden();
  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await expect(rail).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(rail).toBeHidden();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 860));
  await expect(rail).toBeVisible();
});

test('duplicating a theme and saving a colour writes a user theme that applies live', async () => {
  await page.getByRole('button', { name: /^Theme:/ }).click();
  await page.getByRole('button', { name: 'Duplicate as custom theme' }).click();
  const panel = page.getByRole('complementary', { name: 'Theme' });
  const copy = panel.getByRole('button', { name: /^Late Night copy/ });
  await expect(copy).toHaveAttribute('aria-pressed', 'true');
  // The colour rows call this when the native picker closes.
  const result = await page.evaluate(async () => {
    const id = (await window.lectern.getState()).theme;
    return window.lectern.setThemeToken(id, 'accent', '#ff00aa');
  });
  expect(result).toEqual({ ok: true });
  const root = page.locator('.mdv');
  await expect
    .poll(() => root.evaluate((el) => getComputedStyle(el).getPropertyValue('--accent').trim().toLowerCase()))
    .toBe('#ff00aa');
  // Presets cannot be written to.
  const refused = await page.evaluate(() => window.lectern.setThemeToken('paper', 'accent', '#000000'));
  expect(refused.ok).toBe(false);
});

test('a wiki can keep its own theme', async () => {
  await page.getByRole('checkbox', { name: /Use this theme only for/ }).check();
  await page
    .getByRole('complementary', { name: 'Theme' })
    .getByRole('button', { name: /^Aa\s*Paper/ })
    .click();
  const state = await page.evaluate(() => window.lectern.getState());
  expect(Object.values(state.wikiTheme)).toEqual(['paper']);
  expect(state.theme).toMatch(/^user:late-night-copy/);
  await expect(page.locator('.mdv')).toHaveClass(/\bt-paper\b/);
  await page.keyboard.press('Escape');
});

test('Show Hidden Folders adds hidden folders to the tree, live', async () => {
  const toggle = (): Promise<void> =>
    app.evaluate(({ Menu }) => {
      const find = (items: Electron.MenuItem[]): Electron.MenuItem | undefined => {
        for (const item of items) {
          if (item.label === 'Show Hidden Folders') return item;
          const inner = item.submenu ? find(item.submenu.items) : undefined;
          if (inner) return inner;
        }
        return undefined;
      };
      const item = find(Menu.getApplicationMenu()?.items ?? []);
      if (!item) throw new Error('menu item missing');
      item.click();
    });
  const hiddenPage = tree().getByText('Team Skills');
  await expect(hiddenPage).toHaveCount(0);
  await toggle();
  await expect(tree().getByText('.notes')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.lectern.getSettings().then((s) => s.showHiddenFolders)))
    .toBe(true);
  await toggle();
  await expect(tree().getByText('.notes')).toHaveCount(0);
});

test('bookmarks: toggle on a page, listed in the sidebar and grouped on the start screen', async () => {
  const bookmark = page.getByRole('button', { name: 'Bookmark this page' });
  const current = await page.locator('.doc-body h1').first().textContent();
  await bookmark.click();
  await expect(page.getByRole('button', { name: 'Remove bookmark', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // The sidebar lists it under "Bookmarked".
  const sideList = page.getByRole('navigation', { name: 'Bookmarked' });
  await expect(sideList.getByRole('button')).toHaveCount(1);

  // A new tab shows the start screen with the bookmark grouped under the wiki.
  const [saved] = (await page.evaluate(() => window.lectern.getState())).bookmarks;
  expect(saved?.wikiRoot).toBeTruthy();
  await page.getByRole('button', { name: 'New tab' }).click();
  const group = page.getByRole('group', { name: saved?.folderTitle ?? '' });
  await expect(group).toBeVisible();
  await group.getByRole('button').first().click();
  await expect(page.locator('.doc-body h1').first()).toHaveText(current ?? '');

  // Removing it from the top bar clears both lists.
  await page.getByRole('button', { name: 'Remove bookmark', exact: true }).click();
  await expect(sideList).toHaveCount(0);
  const state = await page.evaluate(() => window.lectern.getState());
  expect(state.bookmarks).toEqual([]);
});

test('nested pages and folders are indented under their parent', async () => {
  await tree().getByRole('button', { name: 'Expand Architecture' }).click();
  const parent = tree().getByRole('button', { name: 'Architecture', exact: true });
  const child = tree().getByRole('button', { name: 'Data stores', exact: true });
  await expect(child).toBeVisible();
  const [p, c] = await Promise.all([parent.boundingBox(), child.boundingBox()]);
  expect((c?.x ?? 0) - (p?.x ?? 0)).toBeGreaterThanOrEqual(14);
  await tree().getByRole('button', { name: 'Collapse Architecture' }).click();
});
