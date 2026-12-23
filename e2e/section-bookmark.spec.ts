import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const SHOTS = process.env['LECTERN_E2E_SHOTS'];

let app: ElectronApplication;
let page: Page;
let work: string;
let wiki: string;

const filler = Array<string>(8).fill('Some text to read. '.repeat(40)).join('\n\n');
const guide = (heading: string): string =>
  `# Guide\n\n${filler}\n\n## ${heading}\n\n${filler}\n\n## Last\n\n${filler}\n`;

test.beforeAll(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-section-'));
  wiki = path.join(work, 'wiki');
  mkdirSync(wiki);
  writeFileSync(path.join(wiki, 'Home.md'), '# Home\n\nWelcome.\n');
  writeFileSync(path.join(wiki, 'Guide.md'), guide('Set up'));
  await launch();
});

test.afterAll(async () => {
  await app?.close();
  rmSync(work, { recursive: true, force: true });
});

async function launch(): Promise<void> {
  app = await electron.launch({
    args: ['.', wiki],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: path.join(work, 'profile'), LECTERN_NO_SAMPLE: '1' },
  });
  page = await app.firstWindow();
}

/** Menus are native, so the next one is answered in the main process: the item labelled `pick` is chosen. */
async function answerNextMenu(pick: string): Promise<void> {
  await app.evaluate(({ Menu }, choice) => {
    const original = Menu.prototype.popup;
    Menu.prototype.popup = function (this: Electron.Menu, opts?: Electron.PopupOptions): void {
      Menu.prototype.popup = original;
      this.items.find((i) => i.label === choice)?.click();
      opts?.callback?.();
    };
  }, pick);
}

const h1 = (): ReturnType<Page['locator']> => page.locator('.doc-body h1').first();
const heading = (name: string): ReturnType<Page['locator']> =>
  page.locator('.doc-body').getByRole('heading', { name, exact: true });
const tree = (): ReturnType<Page['locator']> => page.getByRole('navigation', { name: 'Pages and headings' });
const marks = (): ReturnType<Page['locator']> =>
  page.getByRole('navigation', { name: 'Bookmarked' }).locator('.row-label');

test('a heading is bookmarked from the page, the sidebar or the keyboard', async () => {
  await tree().getByRole('button', { name: 'Guide', exact: true }).click();
  await expect(h1()).toHaveText('Guide');
  await answerNextMenu('Bookmark This Section');
  await heading('Set up').click({ button: 'right' });
  await expect(marks()).toHaveText(['Guide › Set up']);
  // The page itself is not bookmarked, and can be as well.
  await page.getByRole('button', { name: 'Bookmark this page' }).click();
  await expect(marks()).toHaveText(['Guide › Set up', 'Guide']);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'section-bookmark.png') });

  await answerNextMenu('Bookmark This Section');
  await tree().getByRole('button', { name: 'Last' }).click({ button: 'right' });
  await expect(marks()).toHaveText(['Guide › Set up', 'Guide', 'Guide › Last']);

  // The menu command takes the section being read, and removes a bookmark it already has.
  await tree().getByRole('button', { name: 'Last' }).click();
  await expect(tree().getByRole('button', { name: 'Last' })).toHaveAttribute('aria-current', 'location');
  await app.evaluate(({ Menu }) => {
    const go = Menu.getApplicationMenu()?.items.find((i) => i.label === 'Go');
    go?.submenu?.items.find((i) => i.label === 'Bookmark Section')?.click();
  });
  await expect(marks()).toHaveText(['Guide › Set up', 'Guide']);
  await page.getByRole('button', { name: 'Remove bookmark', exact: true }).click();
  await expect(marks()).toHaveText(['Guide › Set up']);
});

test('it opens at the heading, from the sidebar and from the start screen after a restart', async () => {
  await tree().getByRole('button', { name: 'Home', exact: true }).click();
  await expect(h1()).toHaveText('Home');
  await marks().click();
  await expect(h1()).toHaveText('Guide');
  await expect(heading('Set up')).toBeInViewport();
  await expect(h1()).not.toBeInViewport();

  // In a new tab too, where the page is first shown later.
  await tree().getByRole('button', { name: 'Home', exact: true }).click();
  await expect(h1()).toHaveText('Home');
  await marks().click({ modifiers: ['ControlOrMeta'] });
  const tab = page.getByRole('tab', { name: 'Guide' });
  await expect(tab).toBeVisible();
  await expect(h1()).toHaveText('Home');
  await tab.click();
  await expect(heading('Set up')).toBeInViewport();
  await expect(h1()).not.toBeInViewport();

  await app.close();
  await launch();
  await expect(h1()).toBeVisible();
  await page.getByRole('button', { name: 'New tab' }).click();
  await page.getByRole('button', { name: 'Guide › Set up', exact: true }).last().click();
  await expect(heading('Set up')).toBeInViewport();
});

test('when the heading is gone, the page opens at the top and says so', async () => {
  await tree().getByRole('button', { name: 'Home', exact: true }).click();
  await expect(h1()).toHaveText('Home');
  writeFileSync(path.join(wiki, 'Guide.md'), guide('Installing'));
  await marks().click();
  await expect(heading('Installing')).toBeVisible();
  await expect(page.locator('.toast')).toContainText('The heading “Set up” is not on this page.');
  await expect(h1()).toBeInViewport();
  await answerNextMenu('Remove Bookmark');
  await marks().click({ button: 'right' });
  await expect(marks()).toHaveCount(0);
});
