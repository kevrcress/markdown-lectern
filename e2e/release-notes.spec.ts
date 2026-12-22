import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const VERSION = (JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;

let profile: string;

test.beforeAll(() => {
  profile = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-notes-'));
});

test.afterAll(() => {
  rmSync(profile, { recursive: true, force: true });
});

/** Start the app on its start screen with the shared throwaway profile. */
async function launch(): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({
    args: ['.'],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: profile, LECTERN_NO_SAMPLE: '1' },
  });
  return { app, page: await app.firstWindow() };
}

test('release notes show on the start screen until dismissed, and can be reopened', async () => {
  let { app, page } = await launch();
  const notes = page.getByRole('region', { name: "What's new" });
  await expect(notes).toBeVisible();
  await expect(
    notes.getByRole('heading', { name: new RegExp(`Version ${VERSION.replaceAll('.', '\\.')}`) }),
  ).toBeVisible();

  await notes.getByRole('button', { name: 'Dismiss release notes' }).click();
  await expect(notes).toHaveCount(0);
  await expect.poll(async () => (await page.evaluate(() => window.lectern.getState())).releaseNotesSeen).toBe(VERSION);

  // The link brings them back for this visit only.
  const reopen = page.getByRole('button', { name: `What's new in ${VERSION}` });
  await reopen.click();
  await expect(notes).toBeVisible();
  await notes.getByRole('button', { name: 'Dismiss release notes' }).click();
  await expect(reopen).toBeVisible();

  // Dismissed stays dismissed after a restart.
  await app.close();
  ({ app, page } = await launch());
  await expect(page.getByRole('button', { name: `What's new in ${VERSION}` })).toBeVisible();
  await expect(page.getByRole('region', { name: "What's new" })).toHaveCount(0);
  await app.close();
});
