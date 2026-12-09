import { execFile, spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import crossSpawn from 'cross-spawn';

/**
 * "Open in editor". With no command configured, hand the file to the system's default *text* editor
 * (macOS `open -t`; on Windows the app registered for `.txt`), never to the default app for `.md`, which
 * could be this viewer. A configured command such as `code` or `subl -w` runs with the path appended.
 *
 * Windows launches the editor directly. It does not go through PowerShell, which managed PCs often lock
 * down: PowerShell would start, do nothing, and the failure would go unreported.
 */

/** Split a command line into program and arguments, honouring single and double quotes. */
export function splitCommand(command: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let has = false;
  for (const ch of command) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
    } else if (/\s/.test(ch)) {
      if (has || cur) out.push(cur);
      cur = '';
      has = false;
    } else {
      cur += ch;
    }
  }
  if (has || cur) out.push(cur);
  return out;
}

/** Apps launched from Finder get a minimal PATH; add the usual install locations for CLI editors. */
function guiPath(): string {
  const extra = process.platform === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'] : [];
  return [process.env['PATH'] ?? '', ...extra].filter(Boolean).join(process.platform === 'win32' ? ';' : ':');
}

function run(program: string, args: readonly string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const options = {
      detached: true,
      stdio: 'ignore' as const,
      windowsHide: true,
      env: { ...process.env, PATH: guiPath() },
    };
    // On Windows, cross-spawn finds the program through PATHEXT and runs `.cmd`/`.bat` shims (VS Code's
    // `code` is `code.cmd`) through cmd.exe with every argument escaped; plain spawn cannot start them.
    const child: ChildProcess =
      process.platform === 'win32' ? crossSpawn(program, [...args], options) : spawn(program, [...args], options);
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

/** The data of the single value in `reg.exe query` output, or null. Value names are localized, types are not. */
export function parseRegValue(stdout: string): string | null {
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^\s+.*?\s{4}REG_(?:EXPAND_)?SZ(?:\s{4}(.*))?$/.exec(line);
    if (m) return m[1]?.trim() || null;
  }
  return null;
}

/** Expand `%NAME%` environment references (case-insensitive, as on Windows). `%1` and `%*` are left alone. */
export function expandEnv(s: string, env: Readonly<Record<string, string | undefined>>): string {
  return s.replace(/%([A-Za-z_][\w()]*)%/g, (whole, name: string) => {
    const key = Object.keys(env).find((k) => k.toLowerCase() === name.toLowerCase());
    return (key && env[key]) ?? whole;
  });
}

/**
 * Turn a registry `shell\open\command` template into program and arguments for `filePath`:
 * `%1`/`%L` become the path, `%*` is dropped, and the path is appended if the template has no slot.
 */
export function commandFor(
  template: string,
  filePath: string,
  env: Readonly<Record<string, string | undefined>>,
): string[] | null {
  const [program, ...rest] = splitCommand(expandEnv(template, env));
  if (!program) return null;
  let placed = false;
  const args: string[] = [];
  for (const arg of rest) {
    if (arg === '%*') continue;
    if (/%[1lL]/.test(arg)) {
      placed = true;
      args.push(arg.replace(/%[1lL]/g, () => filePath));
    } else {
      args.push(arg);
    }
  }
  if (!placed) args.push(filePath);
  return [program, ...args];
}

/** Reads one registry value; resolves null when the key or value does not exist. */
export type RegQuery = (key: string, value: string | null) => Promise<string | null>;

const regQuery: RegQuery = (key, value) =>
  new Promise((resolve) => {
    const args = ['query', key, ...(value === null ? ['/ve'] : ['/v', value])];
    execFile('reg.exe', args, { windowsHide: true, timeout: 5000 }, (err, stdout) =>
      resolve(err ? null : parseRegValue(stdout)),
    );
  });

/**
 * Windows' default text editor for `filePath`: the app the user chose for `.txt` files, else the
 * system's `.txt` class, else Notepad. An app without a command line (a Store app such as Windows 11's
 * Notepad registers only a COM handler) or one that is this viewer falls back to `notepad.exe`, which
 * starts the current Notepad on every Windows version.
 */
export async function windowsTextEditor(
  filePath: string,
  query: RegQuery = regQuery,
  env: Readonly<Record<string, string | undefined>> = process.env,
  self: string = process.execPath,
): Promise<string[]> {
  const notepad = ['notepad.exe', filePath];
  const progId =
    (await query(
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.txt\\UserChoice',
      'ProgId',
    )) ?? (await query('HKCR\\.txt', null));
  if (!progId || progId.length > 200 || [...progId].some((c) => c.charCodeAt(0) < 0x20)) return notepad;
  const template = await query(`HKCR\\${progId}\\shell\\open\\command`, null);
  const command = template ? commandFor(template, filePath, env) : null;
  if (!command?.[0]) return notepad;
  if (path.win32.resolve(command[0]).toLowerCase() === path.win32.resolve(self).toLowerCase()) return notepad;
  return command;
}

export async function openInEditor(filePath: string, command: string | null): Promise<{ ok: boolean; error?: string }> {
  let program = '';
  try {
    if (command) {
      const [configured, ...args] = splitCommand(command);
      if (!configured) return { ok: false, error: 'The editor command in settings is empty.' };
      program = configured;
      await run(configured, [...args, filePath]);
      return { ok: true };
    }
    if (process.platform === 'darwin') {
      program = 'open';
      await run('open', ['-t', filePath]);
    } else if (process.platform === 'win32') {
      const [editor, ...args] = await windowsTextEditor(filePath);
      program = editor ?? 'notepad.exe';
      try {
        await run(program, args);
      } catch {
        // The registered editor is gone (uninstalled, moved): Notepad is always there.
        program = 'notepad.exe';
        await run('notepad.exe', [filePath]);
      }
    } else {
      program = 'xdg-open';
      await run('xdg-open', [filePath]);
    }
    return { ok: true };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    console.warn(`[editor] could not start ${program}:`, err);
    return {
      ok: false,
      error:
        code === 'ENOENT'
          ? `Could not find "${command ?? program}". Set "editorCommand" in the settings file.`
          : 'Could not start the editor.',
    };
  }
}
