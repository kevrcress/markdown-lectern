import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const WIKI = path.join(ROOT, 'fixtures', 'sample-wiki');

test('the theme follows the system light or dark mode', async () => {
  const profile = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-mode-'));
  const app = await electron.launch({
    args: ['.', WIKI],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: profile, LECTERN_NO_SAMPLE: '1' },
  });
  try {
    const page = await app.firstWindow();
    const appearance = (mode: 'light' | 'dark'): Promise<void> =>
      app.evaluate(({ nativeTheme }, m) => {
        nativeTheme.themeSource = m;
      }, mode);
    const windowBackground = (): Promise<string> =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getBackgroundColor() ?? '');
    const state = (): ReturnType<typeof page.evaluate<{ theme: string; darkTheme: string | null }>> =>
      page.evaluate(async () => {
        const s = await window.lectern.getState();
        return { theme: s.theme, darkTheme: s.darkTheme };
      });
    const root = page.locator('.mdv');
    await appearance('light');
    await expect(page.locator('.doc-body h1').first()).toHaveText('Platform Wiki');

    await page.getByRole('button', { name: /^Theme:/ }).click();
    const panel = page.getByRole('complementary', { name: 'Theme' });
    await panel.getByRole('checkbox', { name: 'Match system light and dark mode' }).check();
    await expect.poll(state).toEqual({ theme: 'paper', darkTheme: 'night' });
    await expect(root).toHaveClass(/\bt-paper\b/);

    await appearance('dark');
    await expect(root).toHaveClass(/\bt-night\b/);
    await expect.poll(windowBackground).toBe('#1A1C21');

    // Picking a theme in dark mode sets the dark mode theme only.
    await panel.getByRole('button', { name: /^Aa\s*Broadsheet/ }).click();
    await expect.poll(state).toEqual({ theme: 'paper', darkTheme: 'broadsheet' });
    await expect(root).toHaveClass(/\bt-broadsheet\b/);

    await appearance('light');
    await expect(root).toHaveClass(/\bt-paper\b/);
    await expect.poll(windowBackground).toBe('#FFFFFF');

    // Turning it off in dark mode keeps the theme that is showing.
    await appearance('dark');
    await panel.getByRole('checkbox', { name: 'Match system light and dark mode' }).uncheck();
    await expect.poll(state).toEqual({ theme: 'broadsheet', darkTheme: null });
    await appearance('light');
    await expect(root).toHaveClass(/\bt-broadsheet\b/);
  } finally {
    await app.close();
    rmSync(profile, { recursive: true, force: true });
  }
});
