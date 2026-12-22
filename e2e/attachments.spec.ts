import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');

let app: ElectronApplication;
let page: Page;
let work: string;
let docs: string;

test.beforeAll(async () => {
  work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'lectern-e2e-files-')));
  docs = path.join(work, 'docs');
  mkdirSync(docs);
  writeFileSync(path.join(work, 'secret.pdf'), 'secret');
  writeFileSync(path.join(docs, 'Plan 2026.pdf'), '%PDF-');
  writeFileSync(path.join(docs, 'setup.sh'), 'echo hi\n');
  symlinkSync(path.join(work, 'secret.pdf'), path.join(docs, 'sneaky.pdf'));
  symlinkSync(path.join(docs, 'setup.sh'), path.join(docs, 'disguised.pdf'));
  writeFileSync(path.join(docs, 'going.pdf'), '%PDF-');
  writeFileSync(
    path.join(docs, 'Home.md'),
    '# Files\n\n[plan](Plan%202026.pdf) [script](setup.sh) [outside](sneaky.pdf) [disguised](disguised.pdf) [going](going.pdf)\n',
  );
  app = await electron.launch({
    args: ['.', docs],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: path.join(work, 'profile'), LECTERN_NO_SAMPLE: '1' },
  });
  page = await app.firstWindow();
  await expect(page.locator('.doc-body h1')).toHaveText('Files');
  // Record what would open instead of starting other apps.
  await app.evaluate(({ shell }) => {
    const g = globalThis as unknown as { __opened: string[]; __revealed: string[] };
    g.__opened = [];
    g.__revealed = [];
    shell.openPath = async (p: string): Promise<string> => {
      g.__opened.push(p);
      return '';
    };
    shell.showItemInFolder = (p: string): void => {
      g.__revealed.push(p);
    };
  });
});

test.afterAll(async () => {
  await app?.close();
  rmSync(work, { recursive: true, force: true });
});

const recorded = (key: '__opened' | '__revealed'): Promise<string[]> =>
  app.evaluate((_electron, k) => (globalThis as unknown as Record<string, string[]>)[k] ?? [], key);
const follow = (name: string): Promise<void> => page.locator('.doc-body a', { hasText: name }).click();
const toast = (text: string): ReturnType<Page['locator']> => page.locator('.toast', { hasText: text });

test('a linked PDF opens in its app', async () => {
  await follow('plan');
  await expect.poll(() => recorded('__opened')).toEqual([path.join(docs, 'Plan 2026.pdf')]);
});

test('scripts, links out of the folder and missing files are not opened', async () => {
  await follow('script');
  await expect(toast('For safety, “setup.sh” is not opened')).toBeVisible();
  await page.locator('.toast button').click();
  await expect.poll(() => recorded('__revealed')).toEqual([path.join(docs, 'setup.sh')]);

  await follow('outside');
  await expect(toast('“sneaky.pdf” is outside the folder')).toBeVisible();
  await follow('disguised');
  await expect(toast('For safety, “disguised.pdf” is not opened')).toBeVisible();

  // Removed between the page loading and the click: ask the main process directly, as the page re-checks links.
  rmSync(path.join(docs, 'going.pdf'));
  const gone = await page.evaluate((p) => window.lectern.openAttachment(p), path.join(docs, 'going.pdf'));
  expect(gone).toBe('missing');
  expect(await recorded('__opened')).toHaveLength(1);
});
