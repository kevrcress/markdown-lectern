import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');

let work: string;
let wiki: string;
let app: ElectronApplication | undefined;

test.beforeEach(() => {
  work = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-reopen-'));
  wiki = path.join(work, 'wiki');
  cpSync(path.join(ROOT, 'fixtures', 'sample-wiki'), wiki, { recursive: true });
});

test.afterEach(async () => {
  await app?.close();
  rmSync(work, { recursive: true, force: true });
});

async function launch(...args: string[]): Promise<Page> {
  app = await electron.launch({
    args: ['.', ...args],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: path.join(work, 'profile'), LECTERN_NO_SAMPLE: '1' },
  });
  return app.firstWindow();
}

async function quit(): Promise<void> {
  await app?.close();
  app = undefined;
}

const h1 = (page: Page): ReturnType<Page['locator']> => page.locator('.doc-body h1').first();
const session = (): string => readFileSync(path.join(work, 'profile', 'session.json'), 'utf8');

/** Open the wiki on Home with Glossary in a second, background tab. */
async function openTwo(): Promise<Page> {
  const page = await launch(wiki);
  await expect(h1(page)).toHaveText('Platform Wiki');
  // In the page tree: "Recently changed" may list the page too.
  const tree = page.getByRole('navigation', { name: 'Pages and headings' });
  await tree.getByRole('button', { name: 'Glossary', exact: true }).click({ modifiers: ['ControlOrMeta'] });
  await expect(page.getByRole('tab')).toHaveCount(2);
  return page;
}

test('tabs, the active tab and the reading position come back after a restart', async () => {
  const long = Array.from({ length: 40 }, (_, i) => `## Part ${i}\n\n${'Some text to read. '.repeat(40)}\n`).join('\n');
  writeFileSync(path.join(wiki, 'Home.md'), `# Platform Wiki\n\n${long}`);
  let page = await openTwo();
  await page.locator('.doc-body h2#part-20').evaluate((el) => el.scrollIntoView());
  // Headings stop 24px below the top, so the position is noted as the end of the part before.
  await expect.poll(session).toContain('part-19');
  const labels = await page.getByRole('tab').allTextContents();
  await quit();

  page = await launch();
  await expect(h1(page)).toHaveText('Platform Wiki');
  await expect(page.getByRole('tab')).toHaveText(labels);
  const top = async (): Promise<number> => (await page.locator('.doc-body h2#part-20').boundingBox())?.y ?? 9999;
  await expect.poll(top).toBeGreaterThan(0);
  await expect.poll(top).toBeLessThan(200);
  await page.getByRole('tab').nth(1).click();
  await expect(h1(page)).toHaveText('Glossary');
});

test('the reading position holds when the fonts load after the page', async () => {
  const long = Array.from({ length: 40 }, (_, i) => `## Part ${i}\n\n${'Some text to read. '.repeat(40)}\n`).join('\n');
  writeFileSync(path.join(wiki, 'Home.md'), `# Platform Wiki\n\n${long}`);
  const page = await launch(wiki);
  await expect(h1(page)).toHaveText('Platform Wiki');
  // At this width each part takes a line more in the app's font than in the one shown until it loads.
  await app?.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1024, 700));
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(1024);
  const part = page.locator('.doc-body h2#part-20');
  await part.evaluate((el) => el.scrollIntoView());
  await expect.poll(session).toContain('part-19');

  // Routing also turns the browser's cache off, so the reloaded page has to fetch its fonts again.
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  let asked = 0;
  await page.route('**/*.woff2', async (route) => {
    asked++;
    await held;
    await route.continue();
  });
  await page.reload();
  await expect(h1(page)).toHaveText('Platform Wiki');
  await expect.poll(() => asked).toBeGreaterThan(0);
  const top = async (): Promise<number> => (await part.boundingBox())?.y ?? 9999;
  await expect.poll(top).toBeLessThan(200);
  release();
  await page.evaluate(async () => void (await document.fonts.ready));
  await expect.poll(top).toBeGreaterThan(50);
  await expect.poll(top).toBeLessThan(90);
});

test('a file opened at launch comes first, and a deleted page is skipped', async () => {
  await openTwo();
  await expect.poll(session).toContain('Glossary.md');
  await quit();
  rmSync(path.join(wiki, 'Glossary.md'));
  const note = path.join(work, 'note.md');
  writeFileSync(note, '# A note\n');

  const page = await launch(note);
  await expect(h1(page)).toHaveText('A note');
  await expect(page.getByRole('tab')).toHaveCount(2);
  await page.getByRole('tab').first().click();
  await expect(h1(page)).toHaveText('Platform Wiki');
});

test('every window open at the end comes back', async () => {
  const page = await launch(wiki);
  await expect(h1(page)).toHaveText('Platform Wiki');
  const note = path.join(work, 'note.md');
  writeFileSync(note, '# A note\n');
  const second = app?.waitForEvent('window');
  await page.evaluate(
    (p) => window.lectern.detachTab({ path: p, kind: 'file' }, 200, 200),
    path.join(wiki, 'Glossary.md'),
  );
  const other = await second;
  if (other) await expect(h1(other)).toHaveText('Glossary');
  await expect.poll(() => (JSON.parse(session()) as unknown[]).length).toBe(2);
  await quit();

  await launch();
  await expect.poll(() => app?.windows().length).toBe(2);
});

test('turning the setting off starts clean', async () => {
  await openTwo();
  await expect.poll(session).toContain('Glossary.md');
  await app?.evaluate(({ Menu }) => {
    const view = Menu.getApplicationMenu()?.items.find((i) => i.label === 'View');
    view?.submenu?.items.find((i) => i.label === 'Reopen Tabs at Startup')?.click();
  });
  await expect.poll(session).toBe('[]\n');
  await quit();

  const page = await launch();
  await expect(page.locator('.start h1')).toHaveText('Open a file or folder');
});
