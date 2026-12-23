import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const WIKI = path.join(ROOT, 'fixtures', 'sample-wiki');

let app: ElectronApplication;
let profile: string;

test.beforeEach(async () => {
  profile = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-crash-'));
  app = await electron.launch({
    args: ['.', WIKI],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: profile, LECTERN_NO_SAMPLE: '1' },
  });
  const page = await app.firstWindow();
  await expect(page.locator('.doc-body h1').first()).toHaveText('Platform Wiki');
  // A second tab, opened after launch, so more than the launch path has to come back.
  // In the page tree: "Recently changed" may list the page too.
  const tree = page.getByRole('navigation', { name: 'Pages and headings' });
  await tree.getByRole('button', { name: 'Glossary', exact: true }).click({ modifiers: ['ControlOrMeta'] });
  await expect(page.getByRole('tab')).toHaveCount(2);
});

test.afterEach(async () => {
  await app?.close();
  rmSync(profile, { recursive: true, force: true });
});

/** Answer the next dialog with a button, recording what it said. Dialogs cannot be clicked from Playwright. */
async function answerWith(button: string): Promise<void> {
  await app.evaluate(({ dialog }, label) => {
    const g = globalThis as unknown as { __asked: string[] };
    g.__asked = [];
    dialog.showMessageBox = (async (_win: unknown, opts: Electron.MessageBoxOptions) => {
      g.__asked.push(opts.message);
      return { response: opts.buttons?.indexOf(label) ?? -1, checkboxChecked: false };
    }) as unknown as typeof dialog.showMessageBox;
  }, button);
}

const asked = (): Promise<string[]> => app.evaluate(() => (globalThis as unknown as { __asked: string[] }).__asked);

/** Playwright's page does not outlive a crash, so the reloaded page is read through the main process. */
const read = (script: string): Promise<unknown> =>
  app.evaluate(
    ({ BrowserWindow }, code) =>
      BrowserWindow.getAllWindows()[0]
        ?.webContents.executeJavaScript(code)
        .catch(() => null),
    script,
  );
const heading = (): Promise<unknown> => read(`document.querySelector('.doc-body h1')?.textContent`);
const tabTitles = (): Promise<unknown> =>
  read(`[...document.querySelectorAll('[role=tab]')].map((t) => t.textContent.trim())`);

const crash = (): Promise<void> =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.forcefullyCrashRenderer());

test('a crashed window offers to reload, and its tabs come back', async () => {
  const before = await tabTitles();
  await answerWith('Reload');
  await crash();
  await expect.poll(heading).toBe('Platform Wiki');
  expect(await asked()).toEqual(['This window stopped working']);
  expect(await tabTitles()).toEqual(before);
  // The tab that was not showing loads when it is opened.
  await read(`document.querySelectorAll('[role=tab]')[1].click()`);
  await expect.poll(heading).toBe('Glossary');
});

test('a crashed window can go to the start screen instead', async () => {
  await answerWith('Go to Start Screen');
  await crash();
  await expect.poll(() => read(`document.querySelector('.start h1')?.textContent`)).toBe('Open a file or folder');
  expect(await asked()).toHaveLength(1);
});

test('a frozen window can be reloaded, and asks only once', async () => {
  await answerWith('Reload');
  await read('void (window.__beforeReload = true)');
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.emit('unresponsive');
  });
  // The marker is gone once this is a new page, not the old one still answering.
  await expect
    .poll(() => read(`window.__beforeReload ? 'old page' : document.querySelector('.doc-body h1')?.textContent`))
    .toBe('Platform Wiki');
  expect(await asked()).toEqual(['This window is not responding']);
  expect(await tabTitles()).toHaveLength(2);
});
