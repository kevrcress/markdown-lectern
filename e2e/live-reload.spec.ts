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
  // A copy of the sample wiki, as this test edits pages on disk, and a throwaway profile.
  work = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-reload-'));
  wiki = path.join(work, 'wiki');
  cpSync(path.join(ROOT, 'fixtures', 'sample-wiki'), wiki, { recursive: true });
  app = await electron.launch({
    args: ['.', wiki],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: path.join(work, 'profile'), LECTERN_NO_SAMPLE: '1' },
  });
  page = await app.firstWindow();
  await expect(page.locator('.doc-body h1').first()).toHaveText('Platform Wiki');
});

test.afterAll(async () => {
  await app?.close();
  rmSync(work, { recursive: true, force: true });
});

test('a change on screen is highlighted where it is, without clicking Show change', async () => {
  const file = path.join(wiki, 'Home.md');
  const text = readFileSync(file, 'utf8');
  writeFileSync(file, text.replace('Start here.', 'Start here, please.'));

  const changed = page.locator('.doc-body .changed');
  await expect(changed).toHaveCount(1);
  await expect(changed).toContainText('Start here, please.');
  // The reader keeps their place, and the toast still offers Show change.
  await expect(page.getByRole('button', { name: 'Show change' })).toBeVisible();
  // The highlight fades and goes.
  await expect(changed).toHaveCount(0, { timeout: 6_000 });
});
