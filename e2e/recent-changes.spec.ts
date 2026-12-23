import { _electron as electron, expect, test } from '@playwright/test';
import { appendFileSync, cpSync, mkdtempSync, readdirSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');

test('recently changed pages are listed newest first and follow edits', async () => {
  const work = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-recent-'));
  const wiki = path.join(work, 'wiki');
  cpSync(path.join(ROOT, 'fixtures', 'sample-wiki'), wiki, { recursive: true });
  // Everything a week old, except two pages changed an hour and two hours ago.
  const old = new Date(Date.now() - 7 * 86400_000);
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else utimesSync(p, old, old);
    }
  };
  walk(wiki);
  const hoursAgo = (h: number): Date => new Date(Date.now() - h * 3600_000);
  utimesSync(path.join(wiki, 'Glossary.md'), hoursAgo(1), hoursAgo(1));
  utimesSync(path.join(wiki, 'Runbooks', 'Rolling-back.md'), hoursAgo(2), hoursAgo(2));

  const app = await electron.launch({
    args: ['.', wiki],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: path.join(work, 'profile'), LECTERN_NO_SAMPLE: '1' },
  });
  try {
    const page = await app.firstWindow();
    const recent = page.getByRole('navigation', { name: 'Recently changed' });
    const rows = recent.locator('.row-label');
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(0)).toHaveText('Glossary');
    await expect(rows.nth(1)).toHaveText('Rolling back');
    await expect(recent.locator('.row-when').first()).toHaveText('1 h ago');
    // Hidden folders stay out unless they are shown.
    await expect(recent).not.toContainText('Team Skills');

    appendFileSync(path.join(wiki, 'Architecture.md'), '\nA new line.\n');
    await expect(rows.nth(0)).toHaveText('Architecture');
    await expect(recent.locator('.row-when').first()).toHaveText('just now');

    rmSync(path.join(wiki, 'Glossary.md'));
    await expect(recent).not.toContainText('Glossary');

    await rows.nth(1).click();
    await expect(page.locator('.doc-body h1').first()).toHaveText('Rolling back');

    await recent.getByRole('button', { name: 'Recently changed' }).click();
    await expect(rows).toHaveCount(0);
  } finally {
    await app.close();
    rmSync(work, { recursive: true, force: true });
  }
});
