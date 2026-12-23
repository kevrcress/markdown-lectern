import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const VERSION = (JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;

const SHOTS = process.env['LECTERN_E2E_SHOTS'];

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
  // A first run has nothing older to catch up on.
  await expect(notes.locator('.release')).toHaveCount(1);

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

test('after updates, the notes of every release since the last one dismissed are listed', async () => {
  const state = path.join(profile, 'state.json');
  const versions = async (saved: object): Promise<string[]> => {
    writeFileSync(state, JSON.stringify(saved));
    const { app, page } = await launch();
    const notes = page.getByRole('region', { name: "What's new" });
    await expect(notes).toBeVisible();
    const shown = await notes.locator('h3').allTextContents();
    await expect(notes).toContainText(`${shown.length} versions`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `notes-${shown.length}.png`) });
    // However many there are, the start screen's buttons stay in view.
    await expect(page.getByRole('button', { name: 'Open file…' })).toBeInViewport();
    await notes.getByRole('button', { name: 'Dismiss release notes' }).click();
    await expect(notes).toHaveCount(0);
    await app.close();
    return shown.map((h) => /Version (\S+)/.exec(h)?.[1] ?? h);
  };

  const since = await versions({ releaseNotesSeen: '0.15.0' });
  expect(since[0]).toBe(VERSION);
  expect(since.slice(-2)).toEqual(['0.17.0', '0.16.0']);
  // First run at 0.16.0 and never dismissed: that release's notes are still unread.
  expect((await versions({ firstVersion: '0.16.0' })).at(-1)).toBe('0.16.0');
  // In use since before the first version was recorded, and never dismissed: all of them.
  expect((await versions({ recent: [] })).at(-1)).toBe('0.1.0');
});
