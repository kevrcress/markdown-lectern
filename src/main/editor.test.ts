import { describe, expect, it } from 'vitest';
import { splitCommand } from './editor';

describe('editor command parsing', () => {
  it.each([
    ['code', ['code']],
    ['subl -w', ['subl', '-w']],
    [
      '"/Applications/My Editor.app/Contents/MacOS/editor" --new-window',
      ['/Applications/My Editor.app/Contents/MacOS/editor', '--new-window'],
    ],
    ["open -a 'Typora'", ['open', '-a', 'Typora']],
    ['  code   --reuse-window  ', ['code', '--reuse-window']],
    ['emacsclient -n ""', ['emacsclient', '-n', '']],
  ])('%s', (input, expected) => {
    expect(splitCommand(input)).toEqual(expected);
  });
});

describe('Windows default text editor', () => {
  const file = 'C:\\Users\\me\\Docs\\a & b.md';
  const env = { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files' };

  it('reads reg.exe output, whatever the value name is called', async () => {
    const { parseRegValue } = await import('./editor');
    const out =
      '\r\nHKEY_CLASSES_ROOT\\txtfile\\shell\\open\\command\r\n    (Default)    REG_EXPAND_SZ    %SystemRoot%\\system32\\NOTEPAD.EXE %1\r\n\r\n';
    expect(parseRegValue(out)).toBe('%SystemRoot%\\system32\\NOTEPAD.EXE %1');
    expect(parseRegValue('    (Standard)    REG_SZ    txtfile\r\n')).toBe('txtfile');
    expect(parseRegValue('    ProgId    REG_SZ\r\n')).toBeNull();
    expect(parseRegValue('ERROR: The system was unable to find the specified registry key or value.')).toBeNull();
  });

  it('fills the file into the command template', async () => {
    const { commandFor } = await import('./editor');
    expect(commandFor('%SystemRoot%\\system32\\NOTEPAD.EXE %1', file, env)).toEqual([
      'C:\\Windows\\system32\\NOTEPAD.EXE',
      file,
    ]);
    expect(commandFor('"%ProgramFiles%\\Notepad++\\notepad++.exe" "%1"', file, env)).toEqual([
      'C:\\Program Files\\Notepad++\\notepad++.exe',
      file,
    ]);
    // No slot: the path is appended; %* is dropped.
    expect(commandFor('"C:\\Tools\\ed.exe" --new %*', file, env)).toEqual(['C:\\Tools\\ed.exe', '--new', file]);
    // A % in the file name is not expanded.
    expect(commandFor('ed.exe "%1"', 'C:\\x\\%SystemRoot%.md', env)).toEqual(['ed.exe', 'C:\\x\\%SystemRoot%.md']);
  });

  it('uses the app chosen for .txt, else the .txt class, else Notepad', async () => {
    const { windowsTextEditor } = await import('./editor');
    const registry = (values: Record<string, string>) => async (key: string, value: string | null) =>
      values[`${key}|${value ?? ''}`] ?? null;
    const userChoice =
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.txt\\UserChoice|ProgId';
    const self = 'C:\\Users\\me\\AppData\\Local\\MarkdownLectern\\app-0.1.0\\Markdown Lectern.exe';

    const chosen = registry({
      [userChoice]: 'Applications\\notepad++.exe',
      'HKCR\\Applications\\notepad++.exe\\shell\\open\\command|': '"C:\\Program Files\\Notepad++\\notepad++.exe" "%1"',
    });
    expect(await windowsTextEditor(file, chosen, env, self)).toEqual([
      'C:\\Program Files\\Notepad++\\notepad++.exe',
      file,
    ]);

    const classic = registry({
      'HKCR\\.txt|': 'txtfile',
      'HKCR\\txtfile\\shell\\open\\command|': '%SystemRoot%\\system32\\NOTEPAD.EXE %1',
    });
    expect(await windowsTextEditor(file, classic, env, self)).toEqual(['C:\\Windows\\system32\\NOTEPAD.EXE', file]);

    // Windows 11 Notepad (a Store app) has no command line; nothing registered at all.
    const store = registry({ [userChoice]: 'AppX4ztfk9wxr86nxmzzq47px0nh0e58b8fw' });
    expect(await windowsTextEditor(file, store, env, self)).toEqual(['notepad.exe', file]);
    expect(await windowsTextEditor(file, registry({}), env, self)).toEqual(['notepad.exe', file]);

    // Never this viewer itself.
    const loop = registry({
      [userChoice]: 'MarkdownLectern.md',
      'HKCR\\MarkdownLectern.md\\shell\\open\\command|': `"${self}" "%1"`,
    });
    expect(await windowsTextEditor(file, loop, env, self)).toEqual(['notepad.exe', file]);
  });
});
