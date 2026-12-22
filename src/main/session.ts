import { MARKDOWN_FILE, type ScrollAnchor, type SessionTab, type WindowSession } from '../shared/api';
import { acceptTargets } from './files';
import { grantedRealPath } from './grants';
import { readJson, writeJson } from './store';

/**
 * The tabs a window has open, as its page reports them, so they can be brought back after a crash or, from
 * `session.json`, the next time the app starts.
 */

const FILE = 'session.json';
const MAX_WINDOWS = 20;
/** A file on a drive that does not answer is skipped rather than holding up the start. */
const ACCEPT_TIMEOUT_MS = 3000;

const MAX_TABS = 200;
const MAX_TITLE = 300;

function parsePlace(raw: unknown): ScrollAnchor | null {
  if (raw === null || typeof raw !== 'object') return null;
  const { id, offset } = raw as Record<string, unknown>;
  if (id !== null && (typeof id !== 'string' || id.length > 1000)) return null;
  return typeof offset === 'number' && Number.isFinite(offset) ? { id, offset } : null;
}

function parseTab(raw: unknown): SessionTab | null {
  if (raw === null || typeof raw !== 'object') return null;
  const { path, wikiRoot, title, place } = raw as Record<string, unknown>;
  if (typeof path !== 'string' || path.length === 0 || path.length > 4096 || !MARKDOWN_FILE.test(path)) return null;
  if (wikiRoot !== null && (typeof wikiRoot !== 'string' || wikiRoot.length === 0 || wikiRoot.length > 4096))
    return null;
  return {
    path,
    wikiRoot,
    title: typeof title === 'string' ? title.slice(0, MAX_TITLE) : '',
    place: parsePlace(place),
  };
}

/** A well-formed session, or null. Malformed tabs are dropped and the active tab stays the same one. */
export function parseSession(raw: unknown): WindowSession | null {
  if (raw === null || typeof raw !== 'object') return null;
  const { tabs, active } = raw as Record<string, unknown>;
  if (!Array.isArray(tabs)) return null;
  const kept: SessionTab[] = [];
  let index = -1;
  tabs.slice(0, MAX_TABS).forEach((entry: unknown, i) => {
    const tab = parseTab(entry);
    if (!tab) return;
    if (i === active) index = kept.length;
    kept.push(tab);
  });
  return { tabs: kept, active: index };
}

/**
 * Keep only tabs inside folders the user has opened. A page that has been deleted is dropped too: it has no
 * real path to check.
 */
export function grantedSession(session: WindowSession): WindowSession {
  const ok = (t: SessionTab): boolean =>
    grantedRealPath(t.path) !== null && (t.wikiRoot === null || grantedRealPath(t.wikiRoot) !== null);
  return parseSession({ ...session, tabs: session.tabs.map((t) => (ok(t) ? t : null)) }) ?? { tabs: [], active: -1 };
}

let saved = '';

/** Remember the open windows for the next start. Only pages the user has opened are written. */
export function saveSessions(windows: readonly WindowSession[]): void {
  const sessions = windows.map(grantedSession).filter((s) => s.tabs.length > 0);
  const text = JSON.stringify(sessions);
  if (text === saved) return;
  saved = text;
  writeJson(FILE, sessions);
}

/** Whether `target` (a file, or a wiki's folder) still exists; if so it is opened to this session. */
async function accept(target: string): Promise<boolean> {
  const timeout = new Promise<false>((resolve) => setTimeout(() => resolve(false), ACCEPT_TIMEOUT_MS).unref());
  return Promise.race([acceptTargets([target]).then((found) => found.length > 0), timeout]);
}

/** The windows from last time, without the tabs whose file or folder is gone. */
export async function loadSessions(): Promise<WindowSession[]> {
  const raw = readJson(FILE);
  if (!Array.isArray(raw)) return [];
  const windows = raw
    .slice(0, MAX_WINDOWS)
    .map(parseSession)
    .filter((s) => s !== null);
  // Reopening a tab opens what the user opened: the wiki's folder, or the single file.
  const opened = (t: SessionTab): string => t.wikiRoot ?? t.path;
  const targets = [...new Set(windows.flatMap((w) => w.tabs.map(opened)))];
  const found = new Set((await Promise.all(targets.map(async (t) => ((await accept(t)) ? [t] : [])))).flat());
  return windows
    .map((w) => parseSession({ ...w, tabs: w.tabs.map((t) => (found.has(opened(t)) ? t : null)) }))
    .filter((s) => s !== null)
    .map(grantedSession)
    .filter((s) => s.tabs.length > 0);
}
