import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const SHOTS = process.env['LECTERN_E2E_SHOTS'];

let app: ElectronApplication | undefined;
let page: Page;
let work: string;
let wiki: string;

test.beforeEach(async () => {
  work = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-split-'));
  wiki = path.join(work, 'wiki');
  cpSync(path.join(ROOT, 'fixtures', 'sample-wiki'), wiki, { recursive: true });
  const parts = Array.from({ length: 30 }, (_, i) => `## Part ${i}\n\n${'Some text to read. '.repeat(40)}\n`);
  writeFileSync(
    path.join(wiki, 'Long.md'),
    `# Long page\n\nBack to [the glossary](Glossary.md).\n\n${parts.join('\n')}`,
  );
  await launch(wiki);
  await expect(title('main')).toHaveText('Platform Wiki');
});

test.afterEach(async () => {
  await app?.close();
  rmSync(work, { recursive: true, force: true });
});

async function launch(...args: string[]): Promise<void> {
  app = await electron.launch({
    args: ['.', ...args],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: path.join(work, 'profile'), LECTERN_NO_SAMPLE: '1' },
  });
  page = await app.firstWindow();
}

type Loc = ReturnType<Page['locator']>;
const panes = (): Loc => page.locator('.pane');
const pane = (which: 'main' | 'side'): Loc => panes().nth(which === 'main' ? 0 : 1);
const title = (which: 'main' | 'side'): Loc => pane(which).locator('.doc-body h1').first();
const inTree = (name: string): Loc =>
  page.getByRole('navigation', { name: 'Pages and headings' }).getByRole('button', { name, exact: true });
const width = async (which: 'main' | 'side'): Promise<number> => (await pane(which).boundingBox())?.width ?? 0;

async function menu(top: string, label: string): Promise<void> {
  await app?.evaluate(
    ({ Menu }, [t, l]) => {
      const item = Menu.getApplicationMenu()?.items.find((i) => i.label === t);
      item?.submenu?.items.find((i) => i.label === l)?.click();
    },
    [top, label],
  );
}

/** Answer the next native right-click menu with the item called `label`, and return what the menu offered. */
async function chooseNext(label: string): Promise<void> {
  await app?.evaluate(({ Menu }, l) => {
    const original = Menu.prototype.popup;
    Menu.prototype.popup = function (options) {
      Menu.prototype.popup = original;
      this.items.find((i) => i.label === l)?.click();
      options?.callback?.();
    };
  }, label);
}

test('a link opens to the side, and each page keeps its own history', async () => {
  const link = pane('main').getByRole('link', { name: 'Tooling' });
  await link.click({ modifiers: ['Alt'] });
  await expect(panes()).toHaveCount(2);
  await expect(title('main')).toHaveText('Platform Wiki');
  await expect(title('side')).toHaveText('Glossary');
  await expect(page.getByRole('tab')).toHaveText(['Home | Glossary']);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'split.png') });

  // Reading stays on the left; another page for the side replaces the one there.
  await expect(pane('main')).toHaveClass(/reading/);
  await inTree('Long').click({ modifiers: ['Alt'] });
  await expect(title('side')).toHaveText('Long page');
  await expect(title('main')).toHaveText('Platform Wiki');

  // Links, Back and the sidebar act on the pane being read.
  await pane('side').getByRole('link', { name: 'the glossary' }).click();
  await expect(title('side')).toHaveText('Glossary');
  await expect(inTree('Glossary')).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(title('side')).toHaveText('Long page');
  await expect(title('main')).toHaveText('Platform Wiki');
  await title('main').click();
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeDisabled();
  await expect(inTree('Home')).toHaveAttribute('aria-current', 'page');

  // An edit shows in the pane that has the page.
  writeFileSync(path.join(wiki, 'Long.md'), '# Long page, edited\n');
  await expect(title('side')).toHaveText('Long page, edited');

  // Closing the first page leaves the other as the tab.
  await pane('main').getByRole('button', { name: 'Close Home pane' }).click();
  await expect(panes()).toHaveCount(1);
  await expect(title('main')).toHaveText('Long page, edited');
  await expect(page.getByRole('tab')).toHaveText(['Long']);
});

test('the right-click menus open a link or a sidebar page to the side', async () => {
  await chooseNext('Open Link to the Side');
  await pane('main').getByRole('link', { name: 'Tooling' }).click({ button: 'right' });
  await expect(title('side')).toHaveText('Glossary');
  await chooseNext('Open to the Side');
  await inTree('Long').click({ button: 'right' });
  await expect(title('side')).toHaveText('Long page');
  await chooseNext('Open Link in New Tab');
  await pane('main').getByRole('link', { name: 'Tooling' }).click({ button: 'right' });
  await expect(page.getByRole('tab')).toHaveCount(2);
});

test('View › Split View shows the page twice, at the same place, and F6 and Close Tab act on one side', async () => {
  await inTree('Long').click();
  await expect(title('main')).toHaveText('Long page');
  // The heading goes right to the top edge: then it, and not the section before it, marks the place, and how
  // much taller that section gets at half the width (which depends on the fonts) makes no difference.
  await pane('main')
    .locator('h2#part-20')
    .evaluate((el) => {
      const view = el.closest('main');
      if (view) view.scrollTop += el.getBoundingClientRect().top - view.getBoundingClientRect().top;
    });
  /** How far the heading is from the top edge of its side. */
  const top = async (which: 'main' | 'side'): Promise<number> =>
    pane(which)
      .locator('h2#part-20')
      .evaluate((el) => {
        const view = el.closest('main');
        return view ? el.getBoundingClientRect().top - view.getBoundingClientRect().top : 9999;
      });
  expect(Math.abs(await top('main'))).toBeLessThan(2);
  await menu('View', 'Split View');
  await expect(title('side')).toHaveText('Long page');
  for (const which of ['main', 'side'] as const) {
    await expect.poll(async () => Math.abs(await top(which))).toBeLessThan(2);
  }
  await expect(pane('side')).toHaveClass(/reading/);

  // Find and quick open act on the side being read.
  await menu('Edit', 'Find…');
  await page.getByRole('textbox', { name: 'Find in page' }).fill('Part 3');
  await expect(page.locator('.find-count')).toHaveText('1 of 1');
  await expect
    .poll(() =>
      pane('side')
        .locator('main')
        .evaluate((el) => el.scrollTop),
    )
    .toBeLessThan(3000);
  expect(
    await pane('main')
      .locator('main')
      .evaluate((el) => el.scrollTop),
  ).toBeGreaterThan(3000);
  await page.keyboard.press('Escape');

  await menu('Go', 'Other Pane');
  await expect(pane('main')).toHaveClass(/reading/);
  await inTree('Glossary').click();
  await expect(title('main')).toHaveText('Glossary');
  await expect(title('side')).toHaveText('Long page');

  // Close Tab closes the pane being read first.
  await menu('File', 'Close Tab');
  await expect(panes()).toHaveCount(1);
  await expect(title('main')).toHaveText('Long page');
  await expect(page.getByRole('tab')).toHaveCount(1);
});

test('the divider drags, takes arrow keys, and the split comes back after a restart', async () => {
  await inTree('Glossary').click({ modifiers: ['Alt'] });
  await expect(title('side')).toHaveText('Glossary');
  await expect.poll(async () => Math.abs((await width('main')) - (await width('side')))).toBeLessThan(4);
  const divider = (): Loc => page.getByRole('separator', { name: 'Resize the two pages' });
  const box = await divider().boundingBox();
  if (!box) throw new Error('no divider');
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 200, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await width('main')) - (await width('side'))).toBeGreaterThan(150);
  await divider().focus();
  await page.keyboard.press('Home');
  await expect(divider()).toHaveAttribute('aria-valuenow', '20');
  await page.keyboard.press('ArrowRight');
  await expect(divider()).toHaveAttribute('aria-valuenow', '25');
  await title('side').click();

  const session = (): string => readFileSync(path.join(work, 'profile', 'session.json'), 'utf8');
  await expect.poll(session).toContain('"focused": true');
  await expect.poll(session).toContain('0.25');
  await app?.close();
  await launch();
  await expect(title('main')).toHaveText('Platform Wiki');
  await expect(title('side')).toHaveText('Glossary');
  await expect(pane('side')).toHaveClass(/reading/);
  await expect(divider()).toHaveAttribute('aria-valuenow', '25');

  // Too narrow for two columns: one above the other.
  await app?.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(640, 800));
  await expect(divider()).toHaveAttribute('aria-orientation', 'horizontal');
  await expect.poll(async () => Math.abs((await width('main')) - (await width('side')))).toBeLessThan(2);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'split-stacked.png') });
});

test('only the page being read is printed', async () => {
  await inTree('Glossary').click({ modifiers: ['Alt'] });
  await expect(title('side')).toHaveText('Glossary');
  await title('side').click();
  await page.emulateMedia({ media: 'print' });
  await expect(title('side')).toBeVisible();
  await expect(title('main')).toBeHidden();
  await expect(page.locator('.pane-bar').first()).toBeHidden();
  await expect(page.getByRole('separator', { name: 'Resize the two pages' })).toBeHidden();
});
