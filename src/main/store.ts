import { app } from 'electron';
import { watch, type FSWatcher } from 'chokidar';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_READER, type ReaderPrefs } from '@lectern/renderer-core/themes';
import type { BookmarkItem, PersistedState, PinnedItem, RecentItem, Settings } from '../shared/api';

/**
 * Small JSON files in the user-data folder. `settings.json` is meant to be edited by hand (File > Open
 * Settings File) and is watched; `state.json` holds what the app remembers, and
 * `session.json` the open tabs (see session.ts). None of them lives anywhere near the
 * user's documents.
 */

const DEFAULT_SETTINGS: Settings = {
  editorCommand: null,
  loadRemoteImages: false,
  showHiddenFolders: false,
  folderReadmeAsPage: true,
  reopenTabs: true,
  checkForUpdates: false,
  staleAfterMonths: 12,
};
const DEFAULT_STATE: PersistedState = {
  theme: 'paper',
  darkTheme: null,
  reader: {},
  recent: [],
  pinned: [],
  bookmarks: [],
  wikiTheme: {},
  releaseNotesSeen: null,
  firstVersion: null,
};
const MAX_RECENT = 40;
const MAX_BOOKMARKS = 500;

/** A bookmark from the renderer or from state.json, or null when it is malformed. */
export function parseBookmark(raw: unknown): BookmarkItem | null {
  if (!isRecord(raw) || typeof raw['path'] !== 'string' || raw['path'].length === 0 || raw['path'].length > 4096) {
    return null;
  }
  const root = raw['wikiRoot'];
  if (root !== null && (typeof root !== 'string' || root.length === 0 || root.length > 4096)) return null;
  // A wiki page must lie inside its wiki.
  if (typeof root === 'string' && !raw['path'].startsWith(root.endsWith('/') ? root : `${root}/`)) return null;
  const text = (v: unknown): string => (typeof v === 'string' ? v.slice(0, 300) : '');
  const h = raw['heading'];
  // A heading that cannot be read leaves a bookmark for the page.
  const heading =
    isRecord(h) && typeof h['id'] === 'string' && h['id'].length > 0 && h['id'].length <= 1000
      ? { heading: { id: h['id'], text: text(h['text']) } }
      : {};
  return {
    path: raw['path'],
    title: text(raw['title']),
    wikiRoot: root,
    folderTitle: text(raw['folderTitle']),
    ...heading,
  };
}

/** A page and each of its sections can be bookmarked once each. */
export function sameBookmark(a: BookmarkItem, b: BookmarkItem): boolean {
  return a.path === b.path && a.heading?.id === b.heading?.id;
}

function file(name: string): string {
  return path.join(app.getPath('userData'), name);
}

export function readJson(name: string): unknown {
  try {
    return JSON.parse(readFileSync(file(name), 'utf8')) as unknown;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT')
      console.warn(`[store] ${name} is not valid JSON; using defaults.`);
    return null;
  }
}

/**
 * Write via a temp file and rename, so a crash never leaves half a file. A failed write (disk full,
 * read-only volume) is logged and the in-memory state kept; it never throws into an IPC handler.
 */
export function writeJson(name: string, value: unknown): void {
  const target = file(name);
  const tmp = `${target}.${process.pid}.tmp`;
  try {
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
    renameSync(tmp, target);
  } catch (err) {
    console.error(`[store] could not save ${name}:`, err);
    try {
      rmSync(tmp, { force: true });
    } catch {
      // Best effort: a leftover temp file is harmless.
    }
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function validReader(v: unknown): ReaderPrefs | null {
  if (!isRecord(v)) return null;
  const width = v['width'] === 'narrow' || v['width'] === 'wide' ? v['width'] : 'std';
  const size = v['size'] === 's' || v['size'] === 'l' ? v['size'] : 'm';
  const font = v['font'] === 'sans' || v['font'] === 'serif' ? v['font'] : 'theme';
  const code = v['code'] === 'paper' || v['code'] === 'night' || v['code'] === 'broadsheet' ? v['code'] : 'match';
  return { width, size, font, code };
}

function parseSettings(raw: unknown): Settings {
  if (!isRecord(raw)) return DEFAULT_SETTINGS;
  const cmd = raw['editorCommand'];
  const months = raw['staleAfterMonths'];
  return {
    editorCommand: typeof cmd === 'string' && cmd.trim() !== '' ? cmd.trim() : null,
    loadRemoteImages: raw['loadRemoteImages'] === true,
    showHiddenFolders: raw['showHiddenFolders'] === true,
    folderReadmeAsPage: raw['folderReadmeAsPage'] !== false,
    reopenTabs: raw['reopenTabs'] !== false,
    checkForUpdates: raw['checkForUpdates'] === true,
    staleAfterMonths:
      typeof months === 'number' && months >= 0 && months <= 1200
        ? Math.round(months)
        : DEFAULT_SETTINGS.staleAfterMonths,
  };
}

function parseState(raw: unknown): PersistedState {
  if (!isRecord(raw)) return DEFAULT_STATE;
  const reader: Record<string, ReaderPrefs> = {};
  if (isRecord(raw['reader'])) {
    for (const [k, v] of Object.entries(raw['reader'])) {
      const r = validReader(v);
      if (r) reader[k] = r;
    }
  }
  const recent: RecentItem[] = [];
  if (Array.isArray(raw['recent'])) {
    for (const r of raw['recent']) {
      if (!isRecord(r) || typeof r['path'] !== 'string' || typeof r['at'] !== 'number') continue;
      if (r['kind'] !== 'file' && r['kind'] !== 'folder') continue;
      recent.push({
        path: r['path'],
        kind: r['kind'],
        title: typeof r['title'] === 'string' ? r['title'] : '',
        at: r['at'],
      });
    }
  }
  const pinned: PinnedItem[] = [];
  if (Array.isArray(raw['pinned'])) {
    for (const p of raw['pinned']) {
      if (isRecord(p) && typeof p['path'] === 'string') {
        pinned.push({ path: p['path'], title: typeof p['title'] === 'string' ? p['title'] : '' });
      }
    }
  }
  const bookmarks: BookmarkItem[] = [];
  if (Array.isArray(raw['bookmarks'])) {
    for (const b of raw['bookmarks']) {
      const item = parseBookmark(b);
      if (item && !bookmarks.some((x) => sameBookmark(x, item))) bookmarks.push(item);
    }
  }
  const wikiTheme: Record<string, string> = {};
  if (isRecord(raw['wikiTheme'])) {
    for (const [k, v] of Object.entries(raw['wikiTheme'])) if (typeof v === 'string') wikiTheme[k] = v;
  }
  return {
    theme: typeof raw['theme'] === 'string' ? raw['theme'] : DEFAULT_STATE.theme,
    darkTheme: typeof raw['darkTheme'] === 'string' ? raw['darkTheme'] : null,
    reader,
    recent: recent.slice(0, MAX_RECENT),
    pinned,
    bookmarks: bookmarks.slice(0, MAX_BOOKMARKS),
    wikiTheme,
    releaseNotesSeen: parseVersion(raw['releaseNotesSeen']),
    firstVersion: parseVersion(raw['firstVersion']),
  };
}

/** A version string from the renderer or state.json, or null when it is not one. */
export function parseVersion(raw: unknown): string | null {
  return typeof raw === 'string' && /^[0-9A-Za-z.+-]{1,64}$/.test(raw) ? raw : null;
}

let settings: Settings = DEFAULT_SETTINGS;
let state: PersistedState = DEFAULT_STATE;
let settingsWatcher: FSWatcher | null = null;
const settingsListeners = new Set<(s: Settings) => void>();
const stateListeners = new Set<(s: PersistedState) => void>();

export function loadStore(): void {
  settings = parseSettings(readJson('settings.json'));
  const saved = readJson('state.json');
  state = parseState(saved);
  // Nothing saved yet: a first run, which has no earlier release notes to catch up on.
  if (saved === null) updateState({ firstVersion: parseVersion(app.getVersion()) });
  // Create settings.json with defaults so "Open Settings File" has something to open.
  if (readJson('settings.json') === null) writeJson('settings.json', settings);
  settingsWatcher = watch(file('settings.json'), { ignoreInitial: true, atomic: true });
  settingsWatcher.on('all', () => {
    const next = parseSettings(readJson('settings.json'));
    if (JSON.stringify(next) === JSON.stringify(settings)) return;
    settings = next;
    for (const l of settingsListeners) l(settings);
  });
}

export function closeStore(): Promise<void> {
  return settingsWatcher?.close() ?? Promise.resolve();
}

export function settingsPath(): string {
  return file('settings.json');
}

export function getSettings(): Settings {
  return settings;
}

export function updateSettings(patch: Partial<Settings>): void {
  settings = { ...settings, ...patch };
  writeJson('settings.json', settings);
  for (const l of settingsListeners) l(settings);
}

export function onSettings(listener: (s: Settings) => void): void {
  settingsListeners.add(listener);
}

export function getState(): PersistedState {
  return state;
}

export function readerFor(themeId: string): ReaderPrefs {
  return state.reader[themeId] ?? DEFAULT_READER;
}

export function updateState(patch: Partial<PersistedState>): void {
  state = { ...state, ...patch };
  writeJson('state.json', state);
  for (const l of stateListeners) l(state);
}

export function setReader(themeId: string, prefs: unknown): void {
  const r = validReader(prefs);
  if (!r) return;
  updateState({ reader: { ...state.reader, [themeId]: r } });
}

/** Move an item to the front of the recent list. */
export function noteRecent(raw: unknown): void {
  if (!isRecord(raw) || typeof raw['path'] !== 'string' || raw['path'].length > 4096) return;
  if (raw['kind'] !== 'file' && raw['kind'] !== 'folder') return;
  const item: RecentItem = {
    path: raw['path'],
    kind: raw['kind'],
    title: typeof raw['title'] === 'string' ? raw['title'].slice(0, 300) : '',
    at: Date.now(),
  };
  const rest = state.recent.filter((r) => r.path !== item.path);
  updateState({ recent: [item, ...rest].slice(0, MAX_RECENT) });
}

export function forgetRecent(path: unknown): void {
  if (typeof path !== 'string') return;
  updateState({ recent: state.recent.filter((r) => r.path !== path) });
}

export function pin(raw: unknown): void {
  if (!isRecord(raw) || typeof raw['path'] !== 'string' || raw['path'].length > 4096) return;
  const item: PinnedItem = {
    path: raw['path'],
    title: typeof raw['title'] === 'string' ? raw['title'].slice(0, 300) : '',
  };
  if (state.pinned.some((p) => p.path === item.path)) return;
  updateState({ pinned: [...state.pinned, item] });
}

export function unpin(path: unknown): void {
  if (typeof path !== 'string') return;
  updateState({ pinned: state.pinned.filter((p) => p.path !== path) });
}

export function addBookmark(raw: unknown): void {
  const item = parseBookmark(raw);
  if (!item || state.bookmarks.some((b) => sameBookmark(b, item)) || state.bookmarks.length >= MAX_BOOKMARKS) return;
  updateState({ bookmarks: [...state.bookmarks, item] });
}

/** Remove a page's own bookmark, or with `headingId` that of one section. */
export function removeBookmark(path: unknown, headingId?: unknown): void {
  if (typeof path !== 'string') return;
  updateState({ bookmarks: state.bookmarks.filter((b) => b.path !== path || b.heading?.id !== headingId) });
}

export function setWikiTheme(root: unknown, id: unknown): void {
  if (typeof root !== 'string' || root.length > 4096) return;
  const next: Record<string, string> = { ...state.wikiTheme };
  if (typeof id === 'string') next[root] = id;
  else delete next[root];
  updateState({ wikiTheme: next });
}

export function dismissReleaseNotes(raw: unknown): void {
  const version = parseVersion(raw);
  if (version !== null && version !== state.releaseNotesSeen) updateState({ releaseNotesSeen: version });
}

export function onState(listener: (s: PersistedState) => void): void {
  stateListeners.add(listener);
}
