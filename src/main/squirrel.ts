import { app } from 'electron';
import { execFile, spawn } from 'node:child_process';
import path from 'node:path';
import { removeWindowsCommand, windowsBinDir, writeWindowsCommand } from './cli';

/**
 * Squirrel.Windows install hooks. Squirrel launches the app with `--squirrel-install` and friends; we
 * create or remove shortcuts and register `.md` / `.markdown` under "Open with", then quit.
 *
 * Registration is per-user (HKCU) and adds the app to the "Open with" list without taking over the
 * default; Windows only lets the user pick the default app.
 *
 * Install also writes the `lectern` terminal command (src/main/cli.ts) to %LOCALAPPDATA%\markdown-lectern\bin.
 * It starts Squirrel's launcher one folder up, which survives updates and runs the newest version.
 */

const PROG_ID = 'MarkdownLectern.Document';
const EXTENSIONS = ['.md', '.markdown'];

function reg(args: readonly string[]): Promise<void> {
  return new Promise((resolve) => {
    execFile('reg.exe', [...args], { windowsHide: true }, () => resolve());
  });
}

async function register(): Promise<void> {
  const exe = process.execPath;
  const base = `HKCU\\Software\\Classes\\${PROG_ID}`;
  await reg(['add', base, '/ve', '/d', 'Markdown document', '/f']);
  await reg(['add', `${base}\\DefaultIcon`, '/ve', '/d', `"${exe}",0`, '/f']);
  await reg(['add', `${base}\\shell\\open\\command`, '/ve', '/d', `"${exe}" "%1"`, '/f']);
  for (const ext of EXTENSIONS) {
    await reg(['add', `HKCU\\Software\\Classes\\${ext}\\OpenWithProgids`, '/v', PROG_ID, '/t', 'REG_NONE', '/f']);
  }
}

async function unregister(): Promise<void> {
  await reg(['delete', `HKCU\\Software\\Classes\\${PROG_ID}`, '/f']);
  for (const ext of EXTENSIONS) {
    await reg(['delete', `HKCU\\Software\\Classes\\${ext}\\OpenWithProgids`, '/v', PROG_ID, '/f']);
  }
}

function cliBinDir(): string | null {
  const local = process.env['LOCALAPPDATA'];
  return local ? windowsBinDir(local) : null;
}

async function writeCli(exeName: string): Promise<void> {
  const dir = cliBinDir();
  const launcher = path.resolve(path.dirname(process.execPath), '..', exeName);
  if (dir) await writeWindowsCommand(dir, launcher).catch(() => undefined);
}

async function removeCli(): Promise<void> {
  const dir = cliBinDir();
  if (dir) await removeWindowsCommand(dir).catch(() => undefined);
}

function updateExe(args: readonly string[]): Promise<void> {
  const updateDotExe = path.resolve(path.dirname(process.execPath), '..', 'Update.exe');
  return new Promise((resolve) => {
    const child = spawn(updateDotExe, [...args], { detached: true, windowsHide: true });
    child.once('error', () => resolve());
    child.once('close', () => resolve());
  });
}

/**
 * Handle a Squirrel event if this launch is one. Returns true when the app should quit without opening
 * a window.
 */
export function handleSquirrelEvent(): boolean {
  if (process.platform !== 'win32') return false;
  const event = process.argv[1];
  const exeName = path.basename(process.execPath);
  const finish = (work: Promise<unknown>): true => {
    void work.finally(() => app.quit());
    return true;
  };
  switch (event) {
    case '--squirrel-install':
    case '--squirrel-updated':
      return finish(Promise.all([updateExe(['--createShortcut', exeName]), register(), writeCli(exeName)]));
    case '--squirrel-uninstall':
      return finish(Promise.all([updateExe(['--removeShortcut', exeName]), unregister(), removeCli()]));
    case '--squirrel-obsolete':
      app.quit();
      return true;
    default:
      return false;
  }
}
