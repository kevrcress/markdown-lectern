import { watch as chokidarWatch, type FSWatcher } from 'chokidar';
import type { WebContents } from 'electron';
import path from 'node:path';
import { IPC, type FsEvent, type FsEventKind } from '../shared/api';
import { onDiskPath } from './grants';

/**
 * One chokidar watcher per watched file, shared by every tab and window that shows it. Events are
 * debounced (~150 ms, per the design) so an editor's save burst produces one reload. `atomic` folds the
 * unlink-then-add that editors which save through a temp file produce into a single change.
 */

const DEBOUNCE_MS = 150;

interface Entry {
  readonly watcher: FSWatcher;
  /** webContents id → number of tabs in it watching this path. */
  readonly subscribers: Map<number, { contents: WebContents; count: number }>;
  timer: NodeJS.Timeout | null;
  pending: FsEventKind | null;
}

const entries = new Map<string, Entry>();

/**
 * Watchers are keyed by on-disk path (canonical folder, file name in its real letter case), so
 * case-sensitive volumes keep distinct files apart and the watcher's exact name filter matches what the
 * file system reports. The key stays the same after the file is deleted.
 */
function key(p: string): string {
  return onDiskPath(p);
}

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

function emit(filePath: string, entry: Entry): void {
  const kind = entry.pending;
  entry.pending = null;
  entry.timer = null;
  if (!kind) return;
  const event: FsEvent = { path: toPosix(filePath), kind };
  for (const { contents } of entry.subscribers.values()) {
    if (!contents.isDestroyed()) contents.send(IPC.fsEvent, event);
  }
}

export function watchFile(contents: WebContents, filePath: string): void {
  const k = key(filePath);
  let entry = entries.get(k);
  if (!entry) {
    // Watch the parent folder (depth 0) filtered to this one file, so a file that is deleted and later
    // recreated still produces an 'add'. Compare by name: a deleted file has no canonical path.
    const dir = path.dirname(k);
    const name = path.basename(k);
    const watcher = chokidarWatch(dir, {
      ignoreInitial: true,
      atomic: true,
      depth: 0,
      ignored: (p: string) => path.resolve(p) !== dir && path.basename(p) !== name,
    });
    const created: Entry = { watcher, subscribers: new Map(), timer: null, pending: null };
    watcher.on('all', (eventName, changed) => {
      if (path.basename(changed) !== name || path.dirname(path.resolve(changed)) !== dir) return;
      const kind: FsEventKind | null =
        eventName === 'change' ? 'change' : eventName === 'unlink' ? 'unlink' : eventName === 'add' ? 'add' : null;
      if (!kind) return;
      // Within one burst, the last state wins, except that change after add is still an add (file came back).
      created.pending = created.pending === 'add' && kind === 'change' ? 'add' : kind;
      if (created.timer) clearTimeout(created.timer);
      created.timer = setTimeout(() => emit(filePath, created), DEBOUNCE_MS);
    });
    watcher.on('error', (err) => console.warn(`[watch] ${filePath}:`, err));
    entries.set(k, created);
    entry = created;
  }
  const sub = entry.subscribers.get(contents.id);
  if (sub) sub.count++;
  else {
    entry.subscribers.set(contents.id, { contents, count: 1 });
    contents.once('destroyed', () => dropContents(contents.id));
  }
}

function release(k: string, entry: Entry): void {
  if (entry.subscribers.size > 0) return;
  if (entry.timer) clearTimeout(entry.timer);
  void entry.watcher.close();
  entries.delete(k);
}

export function unwatchFile(contents: WebContents, filePath: string): void {
  const k = key(filePath);
  const entry = entries.get(k);
  const sub = entry?.subscribers.get(contents.id);
  if (!entry || !sub) return;
  if (--sub.count <= 0) entry.subscribers.delete(contents.id);
  release(k, entry);
}

/** Forget everything a window's page was watching: the window closed, or its page is starting over. */
export function dropContents(id: number): void {
  for (const [k, entry] of entries) {
    entry.subscribers.delete(id);
    release(k, entry);
  }
}

export async function closeAllWatchers(): Promise<void> {
  await Promise.all([...entries.values()].map((e) => e.watcher.close()));
  entries.clear();
}
