import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { accessSync, constants, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const WIKI = path.join(ROOT, 'fixtures', 'sample-wiki');

// The packaged app from `electron-forge package` (npm run test:e2e builds it first).
const APP = path.join(ROOT, 'out', `Markdown Lectern-darwin-${process.arch}`, 'Markdown Lectern.app');

test.skip(
  process.platform !== 'darwin',
  'The lectern script ships in the macOS app; Windows writes lectern.cmd at install.',
);

test('the packaged app carries a lectern script that finds the app through a link', () => {
  const script = path.join(APP, 'Contents', 'Resources', 'lectern');
  accessSync(script, constants.X_OK);

  // As the menu item installs it: a link in a bin folder pointing into the app.
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'lectern-e2e-cli-')));
  try {
    const link = path.join(dir, 'lectern');
    symlinkSync(script, link);
    writeFileSync(path.join(dir, 'notes.txt'), 'x');
    const run = (...args: string[]) =>
      spawnSync(link, args, { cwd: dir, env: { ...process.env, LECTERN_DRY_RUN: '1' }, encoding: 'utf8' });

    const ok = run(path.join(WIKI, 'Home.md'), WIKI);
    expect(ok.stderr).toBe('');
    expect(ok.status).toBe(0);
    expect(ok.stdout.trim().split('\n')).toEqual(['open', '-a', APP, path.join(WIKI, 'Home.md'), WIKI]);

    const bad = run('notes.txt');
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('not a Markdown file or a folder: notes.txt');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
