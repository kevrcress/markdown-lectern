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
const LINK = '[Set-up guide › Roll back](/Run%20books/Set%2Dup-guide.md#roll-back)';

test.beforeAll(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-link-'));
  wiki = path.join(work, 'wiki');
  mkdirSync(path.join(wiki, 'Run books'), { recursive: true });
  writeFileSync(path.join(wiki, 'Home.md'), '# Home\n\nWelcome.\n');
  writeFileSync(
    path.join(wiki, 'Run books', 'Set%2Dup-guide.md'),
    `# Guide\n\n${filler}\n\n## Roll back\n\n${filler}\n\n## Last\n\n${filler}\n`,
  );
  writeFileSync(path.join(work, 'single.md'), '# Single\n\nText.\n\n## Part one\n\nText.\n');
  await launch(wiki);
});

test.afterAll(async () => {
  await app?.close();
  rmSync(work, { recursive: true, force: true });
});

async function launch(target: string): Promise<void> {
  app = await electron.launch({
    args: ['.', target],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: path.join(work, 'profile'), LECTERN_NO_SAMPLE: '1' },
  });
  page = await app.firstWindow();
  // Record what is copied instead of touching the real clipboard.
  await app.evaluate(({ clipboard }) => {
    const g = globalThis as unknown as { __copied: string[] };
    g.__copied = [];
    clipboard.writeText = ((text: string): void => {
      g.__copied.push(text);
    }) as typeof clipboard.writeText;
  });
}

const copied = (): Promise<string[]> => app.evaluate(() => (globalThis as unknown as { __copied: string[] }).__copied);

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
const palette = (): ReturnType<Page['locator']> => page.getByRole('dialog', { name: 'Quick open' });

/** Put `text` in Quick Open the way a paste does, all at once. */
async function paste(text: string): Promise<void> {
  if (!(await palette().isVisible())) await page.getByRole('button', { name: /Jump to/ }).click();
  await palette().getByRole('textbox').or(palette().getByRole('combobox')).fill(text);
}

test('the link is copied from the page, the sidebar or the menu', async () => {
  await paste('guide');
  await palette().getByRole('option').first().click();
  await expect(h1()).toHaveText('Guide');

  await answerNextMenu('Copy Link to Section');
  await heading('Roll back').click({ button: 'right' });
  await expect.poll(copied).toEqual([LINK]);
  await expect(page.locator('.toast')).toContainText('Link copied.');

  await answerNextMenu('Copy Link to Section');
  await tree().getByRole('button', { name: 'Roll back' }).click({ button: 'right' });
  await expect.poll(copied).toEqual([LINK, LINK]);

  await tree().getByRole('button', { name: 'Roll back' }).click();
  await expect(tree().getByRole('button', { name: 'Roll back' })).toHaveAttribute('aria-current', 'location');
  await app.evaluate(({ Menu }) => {
    const go = Menu.getApplicationMenu()?.items.find((i) => i.label === 'Go');
    go?.submenu?.items.find((i) => i.label === 'Copy Link to Section')?.click();
  });
  await expect.poll(copied).toEqual([LINK, LINK, LINK]);
});

test('written into another page, it opens the page at the heading', async () => {
  writeFileSync(path.join(wiki, 'Home.md'), `# Home\n\nSee ${LINK}.\n`);
  await tree().getByRole('button', { name: 'Home', exact: true }).click();
  await page.locator('.doc-body').getByRole('link', { name: 'Set-up guide › Roll back' }).click();
  await expect(heading('Roll back')).toBeInViewport();
  await expect(h1()).not.toBeInViewport();
});

test('pasted into Quick Open, it opens the page at the heading, here or in a new tab', async () => {
  await tree().getByRole('button', { name: 'Home', exact: true }).click();
  await expect(h1()).toHaveText('Home');
  await paste(LINK);
  await expect(palette().getByRole('option')).toHaveCount(1);
  await expect(palette().getByRole('option')).toContainText('Roll back');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'section-link.png') });
  await page.keyboard.press('Enter');
  await expect(palette()).toHaveCount(0);
  await expect(heading('Roll back')).toBeInViewport();
  await expect(h1()).not.toBeInViewport();

  await tree().getByRole('button', { name: 'Home', exact: true }).click();
  await expect(h1()).toHaveText('Home');
  await paste(LINK);
  await expect(palette().getByRole('option')).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+Enter');
  const tab = page.getByRole('tab', { name: 'Set-up guide' });
  await expect(tab).toBeVisible();
  await expect(h1()).toHaveText('Home');
  await tab.click();
  await expect(heading('Roll back')).toBeInViewport();
});

test('a link to a page or heading that is not there says so', async () => {
  await paste('[Gone › Part](/Gone.md#part)');
  await expect(palette()).toContainText('That link leads to a page that is not in this folder.');
  await expect(palette().getByRole('option')).toHaveCount(0);
  await paste('[Home › Old name](/Home.md#old-name)');
  await expect(palette().getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(h1()).toHaveText('Home');
  await expect(page.locator('.toast')).toContainText('The heading “old-name” is not on this page.');
});

test('a file opened on its own links by its name, and knows only itself', async () => {
  await app.close();
  rmSync(path.join(work, 'profile'), { recursive: true, force: true });
  await launch(path.join(work, 'single.md'));
  await expect(h1()).toHaveText('Single');
  await answerNextMenu('Copy Link to Section');
  await heading('Part one').click({ button: 'right' });
  await expect.poll(copied).toEqual(['[Part one](single.md#part-one)']);
  await paste('[Part one](single.md#part-one)');
  await expect(palette().getByRole('option')).toHaveText(/Part one/);
  await paste(LINK);
  await expect(palette()).toContainText('Open the folder it is in, then paste the link again.');
});
