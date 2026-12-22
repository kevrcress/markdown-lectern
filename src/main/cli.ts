import { execFile } from 'node:child_process';
import { lstat, mkdir, readlink, rm, rmdir, symlink, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * The `lectern` terminal command.
 *
 * macOS: the app ships a shell script (build/cli/lectern, copied into Contents/Resources) and the app menu
 * links /usr/local/bin/lectern to it. We only ever replace or remove a link that points to our script, never
 * a file or a link someone else put there. When plain file calls are refused, macOS asks for an
 * administrator password.
 *
 * Windows: the Squirrel install hook writes %LOCALAPPDATA%\markdown-lectern\bin\lectern.cmd, which starts
 * the app's launcher with the given paths. The user adds that folder to PATH (see README).
 */

export const MAC_LINK = '/usr/local/bin/lectern';

/** Any copy of our script inside a Markdown Lectern app bundle, wherever the app lives. */
const OUR_SCRIPT = /Markdown Lectern\.app\/Contents\/Resources\/lectern$/;

export type LinkStatus = 'missing' | 'ours' | 'other';

/** Whether `link` is absent, a link to our script (`script`, or the script in any copy of the app), or something else. */
export async function linkStatus(link: string, script: string): Promise<LinkStatus> {
  let info;
  try {
    info = await lstat(link);
  } catch {
    return 'missing';
  }
  if (!info.isSymbolicLink()) return 'other';
  const target = path.resolve(path.dirname(link), await readlink(link));
  return target === path.resolve(script) || OUR_SCRIPT.test(target) ? 'ours' : 'other';
}

export type CliResult =
  { ok: true } | { ok: false; reason: 'other' | 'missing' | 'cancelled' | 'failed'; detail?: string };

/** Runs `command` in `sh` as an administrator, after macOS asks for the password. */
export type AdminRunner = (command: string) => Promise<{ ok: boolean; cancelled: boolean; detail: string }>;

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

function appleScriptString(value: string): string {
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

export const runAsAdmin: AdminRunner = (command) =>
  new Promise((resolve) => {
    const script = `do shell script ${appleScriptString(command)} with administrator privileges`;
    execFile('osascript', ['-e', script], (error, _stdout, stderr) => {
      // osascript reports "User canceled. (-128)" when the password prompt is dismissed.
      const detail = String(stderr).trim();
      resolve({ ok: !error, cancelled: /-128\b/.test(detail), detail });
    });
  });

function denied(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === 'EACCES' || code === 'EPERM';
}

async function viaAdmin(run: AdminRunner, command: string): Promise<CliResult> {
  const result = await run(command);
  if (result.ok) return { ok: true };
  return { ok: false, reason: result.cancelled ? 'cancelled' : 'failed', detail: result.detail };
}

/** Links `link` to `script`, replacing only a link to our own script. */
export async function installLink(script: string, link = MAC_LINK, run: AdminRunner = runAsAdmin): Promise<CliResult> {
  const status = await linkStatus(link, script);
  if (status === 'other') return { ok: false, reason: 'other' };
  try {
    await mkdir(path.dirname(link), { recursive: true });
    if (status === 'ours') await unlink(link);
    await symlink(script, link);
    return { ok: true };
  } catch (error) {
    if (!denied(error)) return { ok: false, reason: 'failed', detail: String(error) };
    const dir = shellQuote(path.dirname(link));
    return viaAdmin(run, `mkdir -p ${dir} && ln -sfn ${shellQuote(script)} ${shellQuote(link)}`);
  }
}

/** Removes `link` if it is a link to our script. */
export async function removeLink(script: string, link = MAC_LINK, run: AdminRunner = runAsAdmin): Promise<CliResult> {
  const status = await linkStatus(link, script);
  if (status !== 'ours') return { ok: false, reason: status };
  try {
    await unlink(link);
    return { ok: true };
  } catch (error) {
    if (!denied(error)) return { ok: false, reason: 'failed', detail: String(error) };
    return viaAdmin(run, `rm -f ${shellQuote(link)}`);
  }
}

/**
 * lectern.cmd for Windows. It checks each argument is a folder or a Markdown file, then starts `exe` with
 * full paths and returns at once. LECTERN_DRY_RUN=1 prints the paths instead (used by the tests).
 */
export function windowsCommand(exe: string): string {
  return [
    '@echo off',
    'rem lectern: open Markdown files and folders in Markdown Lectern. Written by the installer.',
    'setlocal',
    'set "paths="',
    ':next',
    'if "%~1"=="" goto run',
    'if not exist "%~f1" (',
    '  echo lectern: no such file or folder: %~1 1>&2',
    '  exit /b 1',
    ')',
    'if exist "%~f1\\*" goto ok',
    'set "md="',
    'for %%E in (.md .markdown .mdown .mkd) do if /i "%~x1"=="%%E" set "md=1"',
    'if not defined md (',
    '  echo lectern: not a Markdown file or a folder: %~1 1>&2',
    '  exit /b 1',
    ')',
    ':ok',
    'set paths=%paths% "%~f1"',
    'shift',
    'goto next',
    ':run',
    'if "%LECTERN_DRY_RUN%"=="1" (',
    '  echo.%paths%',
    '  exit /b 0',
    ')',
    `start "" "${exe}"%paths%`,
    '',
  ].join('\r\n');
}

/** %LOCALAPPDATA%\markdown-lectern\bin */
export function windowsBinDir(localAppData: string): string {
  return path.win32.join(localAppData, 'markdown-lectern', 'bin');
}

export async function writeWindowsCommand(binDir: string, exe: string): Promise<void> {
  await mkdir(binDir, { recursive: true });
  await writeFile(path.join(binDir, 'lectern.cmd'), windowsCommand(exe));
}

export async function removeWindowsCommand(binDir: string): Promise<void> {
  await rm(path.join(binDir, 'lectern.cmd'), { force: true });
  // The folder goes too if nothing else is in it.
  await rmdir(binDir).catch(() => undefined);
}
