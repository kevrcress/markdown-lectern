import { app } from 'electron';
import { watch, type FSWatcher } from 'chokidar';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  isPresetId,
  isTokenName,
  parseThemeFile,
  presetTheme,
  PRESETS,
  resolveTokens,
  toThemeJson,
  updateCssToken,
} from '@lectern/renderer-core/themes';
import type { ThemeEntry } from '../shared/api';

/**
 * Presets plus user themes from `<userData>/themes/*.json|*.css`. The folder is watched and every change
 * is pushed to all windows, so editing a theme file updates open documents live.
 */

const THEME_FILE = /\.(json|css)$/i;
let watcher: FSWatcher | null = null;
let cache: ThemeEntry[] = [];
const listeners = new Set<(themes: ThemeEntry[]) => void>();

export function themesDir(): string {
  return path.join(app.getPath('userData'), 'themes');
}

/** User theme ids are prefixed so a file called `paper.json` cannot shadow the Paper preset. */
export function userThemeId(fileName: string): string {
  return `user:${fileName}`;
}

function loadUserThemes(): ThemeEntry[] {
  const dir = themesDir();
  let names: string[];
  try {
    names = readdirSync(dir)
      .filter((n) => THEME_FILE.test(n) && !n.startsWith('.'))
      .sort();
  } catch {
    return [];
  }
  const out: ThemeEntry[] = [];
  for (const name of names) {
    const file = path.join(dir, name);
    try {
      const { theme, warnings } = parseThemeFile(readFileSync(file, 'utf8'), name);
      out.push({ ...theme, id: userThemeId(name), warnings, file: file.replace(/\\/g, '/') });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[themes] ${name}: ${message}`);
      // A theme that does not parse still shows up, as Paper, with the error, so the user can find and fix it.
      out.push({
        ...presetTheme('paper'),
        id: userThemeId(name),
        name: name.replace(THEME_FILE, ''),
        source: /\.css$/i.test(name) ? 'css' : 'json',
        warnings: [message],
        file: file.replace(/\\/g, '/'),
      });
    }
  }
  return out;
}

function reload(): void {
  cache = [...PRESETS.map((p) => ({ ...presetTheme(p.id), warnings: [] })), ...loadUserThemes()];
  for (const l of listeners) l(cache);
}

export function startThemes(): void {
  mkdirSync(themesDir(), { recursive: true });
  reload();
  let timer: NodeJS.Timeout | null = null;
  watcher = watch(themesDir(), { ignoreInitial: true, depth: 0, atomic: true });
  watcher.on('all', () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(reload, 150);
  });
}

export function stopThemes(): Promise<void> {
  return watcher?.close() ?? Promise.resolve();
}

export function listThemes(): ThemeEntry[] {
  return cache;
}

export function onThemes(listener: (themes: ThemeEntry[]) => void): void {
  listeners.add(listener);
}

/** The file behind a user theme id, if it is one of ours and still exists. */
export function themeFile(id: unknown): string | null {
  if (typeof id !== 'string' || !id.startsWith('user:')) return null;
  const name = id.slice('user:'.length);
  if (name.includes('/') || name.includes('\\') || name.startsWith('.') || !THEME_FILE.test(name)) return null;
  const file = path.join(themesDir(), name);
  return existsSync(file) ? file : null;
}

function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text, 'utf8');
  renameSync(tmp, file);
}

function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'theme'
  );
}

/**
 * Copy any theme into a new JSON user theme named "<name> copy". A preset becomes `{ base: preset }` with no
 * token changes; a user theme keeps every token that differs from Paper. Returns the new theme's id.
 */
export function duplicateTheme(id: unknown): string | null {
  const source = cache.find((t) => t.id === id);
  if (!source) return null;
  const name = `${source.name} copy`;
  let fileName = `${slug(name)}.json`;
  for (let n = 2; existsSync(path.join(themesDir(), fileName)); n++) fileName = `${slug(name)}-${n}.json`;
  const base = source.source === 'preset' && isPresetId(source.id) ? source.id : 'paper';
  mkdirSync(themesDir(), { recursive: true });
  writeAtomic(path.join(themesDir(), fileName), toThemeJson({ ...source, name }, base));
  reload();
  return userThemeId(fileName);
}

/** Change one token of a user theme on disk. JSON is rewritten; CSS is edited in place. */
export function setThemeToken(id: unknown, token: unknown, value: unknown): { ok: boolean; error?: string } {
  const file = themeFile(id);
  if (!file) return { ok: false, error: 'Only your own themes can be edited. Duplicate a preset first.' };
  if (typeof token !== 'string' || !isTokenName(token) || typeof value !== 'string') {
    return { ok: false, error: 'Unknown token.' };
  }
  if (resolveTokens({ [token]: value }).warnings.length > 0) return { ok: false, error: 'That value is not allowed.' };
  try {
    const text = readFileSync(file, 'utf8');
    if (/\.css$/i.test(file)) {
      writeAtomic(file, updateCssToken(text, token, value));
    } else {
      const data: unknown = JSON.parse(text);
      if (data === null || typeof data !== 'object' || Array.isArray(data))
        return { ok: false, error: 'The theme file is not a JSON object.' };
      const obj = data as Record<string, unknown>;
      const tokens =
        obj['tokens'] !== null && typeof obj['tokens'] === 'object' && !Array.isArray(obj['tokens'])
          ? (obj['tokens'] as Record<string, unknown>)
          : {};
      obj['tokens'] = { ...tokens, [token]: value };
      writeAtomic(file, JSON.stringify(obj, null, 2) + '\n');
    }
    reload();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not save the theme.' };
  }
}
