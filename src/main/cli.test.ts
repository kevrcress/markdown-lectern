import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installLink,
  linkStatus,
  removeLink,
  windowsCommand,
  writeWindowsCommand,
  removeWindowsCommand,
  type AdminRunner,
} from './cli';

const SCRIPT = path.resolve(__dirname, '../../build/cli/lectern');
const posix = process.platform !== 'win32';

let dir: string;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'lectern-cli-')));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe.runIf(posix)('the lectern script', () => {
  let app: string;
  let bin: string;
  beforeEach(() => {
    // An app bundle with the script inside, linked from a bin folder as the menu item does.
    app = path.join(dir, 'Markdown Lectern.app');
    mkdirSync(path.join(app, 'Contents', 'Resources'), { recursive: true });
    const inside = path.join(app, 'Contents', 'Resources', 'lectern');
    copyFileSync(SCRIPT, inside);
    chmodSync(inside, 0o755);
    mkdirSync(path.join(dir, 'bin'));
    bin = path.join(dir, 'bin', 'lectern');
    symlinkSync(inside, bin);
    mkdirSync(path.join(dir, 'docs'));
    writeFileSync(path.join(dir, 'docs', 'Read Me.MD'), '# hi');
    writeFileSync(path.join(dir, 'notes.txt'), 'x');
  });

  const run = (...args: string[]): { status: number | null; out: string[]; err: string } => {
    const r = spawnSync(bin, args, { cwd: dir, env: { ...process.env, LECTERN_DRY_RUN: '1' }, encoding: 'utf8' });
    return { status: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr };
  };

  it('opens files and folders in the app it is inside, by full path', () => {
    const r = run('docs/Read Me.MD', 'docs', '.');
    expect(r.status).toBe(0);
    expect(r.out).toEqual(['open', '-a', app, path.join(dir, 'docs/Read Me.MD'), path.join(dir, 'docs'), `${dir}/.`]);
  });

  it('opens just the app with no arguments', () => {
    expect(run().out).toEqual(['open', '-a', app]);
  });

  it('refuses a missing path or a file that is not Markdown, naming each', () => {
    const r = run('docs', 'missing.md', 'notes.txt');
    expect(r.status).toBe(1);
    expect(r.out).toEqual([]);
    expect(r.err).toContain('no such file or folder: missing.md');
    expect(r.err).toContain('not a Markdown file or a folder: notes.txt');
  });

  it('prints help and refuses unknown options', () => {
    expect(run('--help').out[0]).toMatch(/^Usage: lectern/);
    const r = run('--bogus');
    expect(r.status).toBe(1);
    expect(r.err).toContain('unknown option: --bogus');
  });

  it('says so when it is not inside an app', () => {
    const loose = path.join(dir, 'lectern');
    copyFileSync(SCRIPT, loose);
    chmodSync(loose, 0o755);
    const r = spawnSync(loose, [], { cwd: dir, env: { ...process.env, LECTERN_DRY_RUN: '1' }, encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("can't find Markdown Lectern.app");
  });
});

describe.runIf(posix)('installing and removing the link', () => {
  const script = '/Applications/Markdown Lectern.app/Contents/Resources/lectern';
  const noAdmin: AdminRunner = vi.fn(() => Promise.reject(new Error('should not ask for a password')));

  it('creates the link and its folder', async () => {
    const link = path.join(dir, 'usr/local/bin/lectern');
    expect(await linkStatus(link, script)).toBe('missing');
    expect(await installLink(script, link, noAdmin)).toEqual({ ok: true });
    expect(readlinkSync(link)).toBe(script);
    expect(await linkStatus(link, script)).toBe('ours');
  });

  it('replaces a link to the script in an older copy of the app', async () => {
    const link = path.join(dir, 'lectern');
    symlinkSync('/Users/me/Downloads/Markdown Lectern.app/Contents/Resources/lectern', link);
    expect(await installLink(script, link, noAdmin)).toEqual({ ok: true });
    expect(readlinkSync(link)).toBe(script);
  });

  it('leaves alone a file or a link that is not ours', async () => {
    const file = path.join(dir, 'file');
    writeFileSync(file, '#!/bin/sh\n');
    const other = path.join(dir, 'other');
    symlinkSync('/opt/homebrew/bin/lectern', other);
    for (const link of [file, other]) {
      expect(await installLink(script, link, noAdmin)).toEqual({ ok: false, reason: 'other' });
      expect(await removeLink(script, link, noAdmin)).toEqual({ ok: false, reason: 'other' });
    }
    expect(lstatSync(file).isFile()).toBe(true);
    expect(readlinkSync(other)).toBe('/opt/homebrew/bin/lectern');
  });

  it('removes only its own link', async () => {
    const link = path.join(dir, 'lectern');
    expect(await removeLink(script, link, noAdmin)).toEqual({ ok: false, reason: 'missing' });
    symlinkSync(script, link);
    expect(await removeLink(script, link, noAdmin)).toEqual({ ok: true });
    expect(await linkStatus(link, script)).toBe('missing');
  });

  it('asks for a password when the folder is not writable, quoting the paths', async () => {
    const locked = path.join(dir, 'locked');
    mkdirSync(locked, { mode: 0o555 });
    const link = path.join(locked, "it's", 'lectern');
    const commands: string[] = [];
    const admin: AdminRunner = (command) => {
      commands.push(command);
      return Promise.resolve({ ok: false, cancelled: true, detail: 'User canceled. (-128)' });
    };
    expect(await installLink(script, link, admin)).toEqual({
      ok: false,
      reason: 'cancelled',
      detail: 'User canceled. (-128)',
    });
    expect(commands).toEqual([
      `mkdir -p '${locked}/it'\\''s' && ln -sfn '/Applications/Markdown Lectern.app/Contents/Resources/lectern' '${locked}/it'\\''s/lectern'`,
    ]);
  });
});

describe('lectern.cmd for Windows', () => {
  const exe = 'C:\\Users\\me\\AppData\\Local\\MarkdownLectern\\markdown-lectern.exe';

  it('starts the launcher with the paths and returns at once', () => {
    const text = windowsCommand(exe);
    expect(text).toContain(`start "" "${exe}"%paths%`);
    expect(text.split('\r\n')[0]).toBe('@echo off');
    expect(text).toContain('.md .markdown .mdown .mkd');
  });

  it('is written to and removed from the bin folder', async () => {
    const bin = path.join(dir, 'markdown-lectern', 'bin');
    await writeWindowsCommand(bin, exe);
    expect(lstatSync(path.join(bin, 'lectern.cmd')).isFile()).toBe(true);
    await removeWindowsCommand(bin);
    expect(() => lstatSync(bin)).toThrow();
  });

  describe.runIf(process.platform === 'win32')('when run', () => {
    let cmd: string;
    beforeEach(async () => {
      await writeWindowsCommand(dir, exe);
      cmd = path.join(dir, 'lectern.cmd');
      mkdirSync(path.join(dir, 'docs'));
      writeFileSync(path.join(dir, 'docs', 'Read Me.MD'), '# hi');
      writeFileSync(path.join(dir, 'notes.txt'), 'x');
    });
    const run = (...args: string[]) =>
      spawnSync('cmd.exe', ['/d', '/c', cmd, ...args], {
        cwd: dir,
        env: { ...process.env, LECTERN_DRY_RUN: '1' },
        encoding: 'utf8',
      });

    it('passes full paths of files and folders', () => {
      const r = run('docs\\Read Me.MD', 'docs');
      expect(r.status).toBe(0);
      expect(r.stdout.trim()).toBe(`"${path.join(dir, 'docs', 'Read Me.MD')}" "${path.join(dir, 'docs')}"`);
    });

    it('refuses a missing path or a file that is not Markdown', () => {
      expect(run('missing.md').status).toBe(1);
      const r = run('notes.txt');
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('not a Markdown file or a folder: notes.txt');
    });
  });
});
