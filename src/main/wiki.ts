import { watch, type FSWatcher } from 'chokidar';
import type { WebContents } from 'electron';
import type { Dirent, Stats } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  isGitHubWikiChrome,
  isMarkdownFile,
  WikiIndex,
  wikiTitle,
  type WikiListingEntry,
} from '@lectern/renderer-core/wiki';
import {
  IPC,
  type Backlinks,
  type FsEvent,
  type FsEventKind,
  type SearchResponse,
  type PageHealth,
  type WikiGraph,
  type WikiHealth,
  type WikiSnapshot,
} from '../shared/api';
import { canonical, grantedRealPath, inside } from './grants';
import { LinkIndex } from './link-index';
import { decodeText } from './text';
import { WikiSearch } from './search';

/**
 * Open wikis. Each root is scanned once, watched recursively, and indexed for quick open; windows that show
 * the wiki subscribe to its tree updates and file events. The scan and the index stay in the main process
 * so search works across every page without shipping the whole wiki to the renderer.
 *
 * Wiki content is untrusted: symlinks that leave the granted folder are never read or indexed, and every
 * input that scales with the wiki (`.order` files, pages, indexed text) has a budget.
 */

/** Markdown pages listed per wiki: the only budget that decides whether pages can go missing. */
const MAX_PAGES = 20000;
/** Folders walked per wiki: a safety limit on scan time in very deep trees. */
const MAX_FOLDERS = 50000;
/** Other files (images, attachments), which only feed link and image checks, have their own budget. */
const MAX_OTHER_FILES = 50000;
const MAX_INDEXED_BYTES = 2 * 1024 * 1024;
const MAX_INDEXED_PAGES = 5000;
const MAX_INDEXED_TOTAL = 64 * 1024 * 1024;
const MAX_ORDER_BYTES = 256 * 1024;
const MAX_ORDER_TOTAL = 4 * 1024 * 1024;
const DEBOUNCE_MS = 150;
const LINKS_INTERVAL_MS = 300;
/**
 * Folders never scanned: dependencies and build output, which hold no documentation of their own but can
 * hold tens of thousands of files (.NET `bin`/`obj`, Rust/Maven `target`…), and version-control internals.
 * Other hidden folders are scanned only with the "Show Hidden Folders" setting; `.attachments` (Azure
 * DevOps wiki images) always is.
 */
const SKIP = new Set([
  '.git',
  '.svn',
  '.hg',
  'node_modules',
  'bower_components',
  'jspm_packages',
  'bin',
  'obj',
  'target',
  '__pycache__',
  'venv',
  '.DS_Store',
]);

function skipped(name: string, isDir: boolean, showHidden: boolean): boolean {
  if (SKIP.has(name)) return true;
  return !showHidden && isDir && name.startsWith('.') && name !== '.attachments';
}

export interface ScanOptions {
  /** Scan hidden folders (`.github`, `.claude`…) too. */
  readonly showHidden?: boolean;
  /** Smaller limits, for tests. */
  readonly limits?: { readonly pages: number; readonly folders: number; readonly others: number };
}

function watchFolder(wiki: Wiki): FSWatcher {
  const { root } = wiki;
  const showHidden = wiki.snapshot.showHidden;
  const watcher = watch(root, {
    ignoreInitial: true,
    atomic: true,
    // Watch only what the scan lists. For the last segment chokidar passes stats when it has them;
    // without them a hidden name is treated as a folder (so `.git` is never watched), except `.order`.
    ignored: (p: string, stats?: Stats) => {
      const rel = toPosix(path.relative(root, p));
      if (rel === '' || rel.startsWith('..')) return false;
      const segs = rel.split('/');
      const last = segs.length - 1;
      return segs.some((seg, i) =>
        skipped(seg, i < last || (stats ? stats.isDirectory() : seg !== '.order'), showHidden),
      );
    },
  });
  watcher.on('all', (eventName, p) => onDiskEvent(wiki, eventName, p));
  watcher.on('error', (err) => console.warn(`[wiki] ${root}:`, err));
  return watcher;
}

interface Wiki {
  /** Canonical root, forward slashes. */
  readonly root: string;
  snapshot: WikiSnapshot;
  readonly search: WikiSearch;
  readonly links: LinkIndex;
  linksTimer: NodeJS.Timeout | null;
  /** Null only while the wiki is being created or re-watched. */
  watcher: FSWatcher | null;
  readonly subscribers: Map<number, { contents: WebContents; count: number }>;
  rescanTimer: NodeJS.Timeout | null;
  /** Incremented per rescan; only the newest scan's result is committed. */
  rescanGeneration: number;
  readonly fileTimers: Map<string, { timer: NodeJS.Timeout; kind: FsEventKind }>;
  /** Per-page index sequence, so a slow older read never overwrites a newer one. */
  readonly indexSeq: Map<string, number>;
  indexing: boolean;
  /** Bytes of source text currently indexed, against MAX_INDEXED_TOTAL. */
  indexedBytes: number;
  readonly indexedSizes: Map<string, number>;
  /** True when a page budget was hit, so search does not cover every page. */
  indexIncomplete: boolean;
  /** Last change time of every listed page, for "Recently changed". */
  readonly mtimes: Map<string, number>;
  recentTimer: NodeJS.Timeout | null;
}

const wikis = new Map<string, Wiki>();
/** The "Show Hidden Folders" setting, applied to wikis opened from now on. */
let showHiddenFolders = false;
let folderReadmeAsPage = true;
/** Opens in progress, so two requests for the same folder share one scan, watcher and index. */
const opening = new Map<string, Promise<Wiki | null>>();

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

/**
 * Scan a folder (bounded), returning the listing and every `.order` file. Breadth-first, so when a huge
 * folder hits a limit every top-level folder is still listed before any one folder's depths.
 *
 * Only Markdown pages count towards the page limit. Folders and other files have their own limits:
 * hitting the folder limit means pages may be missing (`truncated`); hitting the other-files limit only
 * means links to non-Markdown files can no longer be checked (`filesTruncated`).
 */
export async function scanFolder(root: string, opts: ScanOptions = {}): Promise<Omit<WikiSnapshot, 'root' | 'title'>> {
  const showHidden = opts.showHidden === true;
  const limits = opts.limits ?? { pages: MAX_PAGES, folders: MAX_FOLDERS, others: MAX_OTHER_FILES };
  const realRoot = canonical(root) ?? root;
  const listing: WikiListingEntry[] = [];
  const orders: Record<string, string> = {};
  let orderBytes = 0;
  let pages = 0;
  let folders = 0;
  let others = 0;
  let truncated = false;
  let filesTruncated = false;
  const queue: string[] = [''];
  for (let next = 0; next < queue.length; next++) {
    const rel = queue[next] ?? '';
    let dirents: Dirent[];
    try {
      dirents = await readdir(path.join(root, rel), { withFileTypes: true });
    } catch {
      // An unreadable folder means the listing is incomplete: links into it must not be called broken.
      truncated = true;
      continue;
    }
    dirents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const d of dirents) {
      const isDir = d.isDirectory();
      if (skipped(d.name, isDir, showHidden)) continue;
      const childRel = rel ? `${rel}/${d.name}` : d.name;
      if (isDir) {
        if (folders >= limits.folders) {
          truncated = true;
          continue;
        }
        folders++;
        listing.push({ path: childRel, kind: 'dir' });
        queue.push(childRel);
      } else if (d.isFile() || d.isSymbolicLink()) {
        if (isMarkdownFile(d.name)) {
          if (pages >= limits.pages) {
            truncated = true;
            continue;
          }
          pages++;
        } else {
          if (others >= limits.others) {
            filesTruncated = true;
            continue;
          }
          others++;
        }
        listing.push({ path: childRel, kind: 'file' });
        if (d.name === '.order') {
          const text = await readOrder(realRoot, path.join(root, childRel), MAX_ORDER_TOTAL - orderBytes);
          if (text !== null) {
            orders[rel] = text;
            orderBytes += text.length;
          }
        }
      }
    }
  }
  return { listing, orders, truncated, filesTruncated, showHidden };
}

/**
 * The canonical path of `file` if it stays inside `root` (symlinks resolved), else null. Wiki roots are kept
 * with forward slashes and canonical paths are native, so the root is put in native form to compare.
 */
function within(root: string, file: string): string | null {
  const real = canonical(file);
  return real !== null && inside(path.normalize(root), real) ? real : null;
}

/** A `.order` file's text, or null when it is too big, unreadable, or a symlink that leaves the wiki. */
async function readOrder(root: string, file: string, budget: number): Promise<string | null> {
  const real = within(root, file);
  if (real === null) return null;
  try {
    const info = await stat(real);
    if (!info.isFile() || info.size > Math.min(MAX_ORDER_BYTES, budget)) return null;
    return decodeText(await readFile(real)).text;
  } catch {
    return null;
  }
}

/** How many recently changed pages a window is told about. */
const RECENT_PAGES = 10;

/** Tell every window showing this wiki its newest pages, once changes settle. */
function scheduleRecent(wiki: Wiki): void {
  if (wiki.recentTimer) clearTimeout(wiki.recentTimer);
  wiki.recentTimer = setTimeout(() => {
    wiki.recentTimer = null;
    const pages = [...wiki.mtimes]
      .sort((a, b) => b[1] - a[1])
      .slice(0, RECENT_PAGES)
      .map(([rel, mtimeMs]) => ({ path: `${wiki.root}/${rel}`, mtimeMs }));
    send(wiki, IPC.wikiRecent, { root: wiki.root, pages });
  }, DEBOUNCE_MS);
}

/** Tell every window showing this wiki that its links changed, at most once per interval while it is indexed. */
function scheduleLinks(wiki: Wiki): void {
  wiki.linksTimer ??= setTimeout(() => {
    wiki.linksTimer = null;
    send(wiki, IPC.wikiLinks, wiki.root);
  }, LINKS_INTERVAL_MS);
}

/** The link rules for a listing: the same index the reader resolves links with. */
function linkRules(root: string, listing: readonly WikiListingEntry[]): WikiIndex {
  const files = listing.filter((e) => e.kind === 'file').map((e) => e.path);
  return new WikiIndex(root, files, { readmeAsPage: folderReadmeAsPage });
}

/** A page is gone or no longer shown: drop its change time. */
function forgetTime(wiki: Wiki, rel: string): void {
  if (wiki.mtimes.delete(rel)) scheduleRecent(wiki);
}

function forget(wiki: Wiki, rel: string): void {
  wiki.search.remove(rel);
  wiki.links.removePage(rel);
  wiki.indexedBytes -= wiki.indexedSizes.get(rel) ?? 0;
  wiki.indexedSizes.delete(rel);
}

async function indexPage(wiki: Wiki, rel: string): Promise<void> {
  const seq = (wiki.indexSeq.get(rel) ?? 0) + 1;
  wiki.indexSeq.set(rel, seq);
  const current = (): boolean => wiki.indexSeq.get(rel) === seq;
  // GitHub wiki chrome is not a page: kept out of search as it is out of the tree.
  if (!wiki.snapshot.showHidden && isGitHubWikiChrome(rel)) {
    forget(wiki, rel);
    forgetTime(wiki, rel);
    return;
  }
  // The canonical target must stay inside the wiki: a symlinked page pointing elsewhere is neither read
  // nor indexed.
  const real = within(wiki.root, path.join(wiki.root, rel));
  if (real === null) {
    forget(wiki, rel);
    forgetTime(wiki, rel);
    return;
  }
  try {
    const info = await stat(real);
    if (!current()) return;
    if (info.isFile() && wiki.mtimes.get(rel) !== info.mtimeMs) {
      wiki.mtimes.set(rel, info.mtimeMs);
      scheduleRecent(wiki);
    }
    // From here to the reservation there is no await, so concurrent pages cannot overshoot the budgets.
    const already = wiki.indexedSizes.get(rel) ?? 0;
    const overBudget =
      (!wiki.indexedSizes.has(rel) && wiki.indexedSizes.size >= MAX_INDEXED_PAGES) ||
      wiki.indexedBytes - already + info.size > MAX_INDEXED_TOTAL;
    if (!info.isFile() || info.size > MAX_INDEXED_BYTES || overBudget) {
      if (overBudget) wiki.indexIncomplete = true;
      forget(wiki, rel);
      return;
    }
    // Reserve this page's bytes before reading. A newer operation on the same page re-reserves (or
    // forgets) under the same key, so a reservation is never counted twice.
    wiki.indexedBytes += info.size - already;
    wiki.indexedSizes.set(rel, info.size);
    const text = decodeText(await readFile(real)).text;
    if (!current()) return;
    const { links, images } = wiki.search.upsert(rel, text);
    wiki.links.setPage(rel, links, images);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.warn(`[wiki] could not index ${rel}:`, err);
    if (current()) {
      forget(wiki, rel);
      forgetTime(wiki, rel);
    }
  }
}

/** Index every page, yielding between batches so the main process stays responsive on big wikis. */
async function indexAll(wiki: Wiki): Promise<void> {
  wiki.indexing = true;
  const pages = wiki.snapshot.listing.filter((e) => e.kind === 'file' && isMarkdownFile(e.path)).map((e) => e.path);
  for (let i = 0; i < pages.length && wikis.get(wiki.root) === wiki; i += 25) {
    await Promise.all(pages.slice(i, i + 25).map((rel) => indexPage(wiki, rel)));
    await new Promise((resolve) => setImmediate(resolve));
  }
  wiki.indexing = false;
  scheduleLinks(wiki);
}

function send(wiki: Wiki, channel: string, payload: unknown): void {
  for (const { contents } of wiki.subscribers.values()) if (!contents.isDestroyed()) contents.send(channel, payload);
}

function scheduleRescan(wiki: Wiki): void {
  if (wiki.rescanTimer) clearTimeout(wiki.rescanTimer);
  // Invalidate any scan in flight now, not when the next one starts: its listing predates this change.
  const generation = ++wiki.rescanGeneration;
  wiki.rescanTimer = setTimeout(() => {
    wiki.rescanTimer = null;
    void scanFolder(wiki.root, { showHidden: wiki.snapshot.showHidden }).then((scan) => {
      // A newer scan started while this one ran: drop this result.
      if (generation !== wiki.rescanGeneration || wikis.get(wiki.root) !== wiki) return;
      wiki.snapshot = { ...wiki.snapshot, ...scan };
      send(wiki, IPC.wikiUpdate, wiki.snapshot);
      void wiki.links.setWiki(linkRules(wiki.root, scan.listing));
    });
  }, DEBOUNCE_MS);
}

/** Debounced per-file event, the same shape single-file watching sends. */
function scheduleFileEvent(wiki: Wiki, rel: string, kind: FsEventKind): void {
  const existing = wiki.fileTimers.get(rel);
  if (existing) clearTimeout(existing.timer);
  const merged: FsEventKind = existing?.kind === 'add' && kind === 'change' ? 'add' : kind;
  const timer = setTimeout(() => {
    wiki.fileTimers.delete(rel);
    const event: FsEvent = { path: `${wiki.root}/${rel}`, kind: merged };
    send(wiki, IPC.fsEvent, event);
  }, DEBOUNCE_MS);
  wiki.fileTimers.set(rel, { timer, kind: merged });
}

function onDiskEvent(wiki: Wiki, eventName: string, absPath: string): void {
  const rel = toPosix(path.relative(wiki.root, absPath));
  if (rel === '' || rel.startsWith('..')) return;
  const name = rel.slice(rel.lastIndexOf('/') + 1);
  if (eventName === 'addDir' || eventName === 'unlinkDir' || name === '.order') {
    scheduleRescan(wiki);
    return;
  }
  if (!isMarkdownFile(name)) {
    // Attachments and other files matter for image and link checks.
    if (eventName === 'add' || eventName === 'unlink') scheduleRescan(wiki);
    return;
  }
  if (eventName === 'change') {
    void indexPage(wiki, rel);
    scheduleFileEvent(wiki, rel, 'change');
  } else if (eventName === 'add') {
    void indexPage(wiki, rel);
    scheduleRescan(wiki);
    scheduleFileEvent(wiki, rel, 'add');
  } else if (eventName === 'unlink') {
    wiki.indexSeq.set(rel, (wiki.indexSeq.get(rel) ?? 0) + 1);
    forget(wiki, rel);
    forgetTime(wiki, rel);
    scheduleRescan(wiki);
    scheduleFileEvent(wiki, rel, 'unlink');
  }
}

function subscribe(wiki: Wiki, contents: WebContents): void {
  const sub = wiki.subscribers.get(contents.id);
  if (sub) {
    sub.count++;
    return;
  }
  wiki.subscribers.set(contents.id, { contents, count: 1 });
  contents.once('destroyed', () => {
    wiki.subscribers.delete(contents.id);
    release(wiki);
  });
}

function release(wiki: Wiki): void {
  if (wiki.subscribers.size > 0) return;
  if (wiki.rescanTimer) clearTimeout(wiki.rescanTimer);
  if (wiki.recentTimer) clearTimeout(wiki.recentTimer);
  if (wiki.linksTimer) clearTimeout(wiki.linksTimer);
  for (const t of wiki.fileTimers.values()) clearTimeout(t.timer);
  void wiki.watcher?.close();
  wikis.delete(wiki.root);
}

/** Forget every wiki a window's page had open: its page is starting over. */
export function dropWikis(id: number): void {
  for (const wiki of [...wikis.values()]) if (wiki.subscribers.delete(id)) release(wiki);
}

async function createWiki(root: string): Promise<Wiki | null> {
  try {
    if (!(await stat(root)).isDirectory()) return null;
  } catch {
    return null;
  }
  const title = wikiTitle(path.basename(root));
  const scan = await scanFolder(root, { showHidden: showHiddenFolders });
  const wiki: Wiki = {
    root,
    snapshot: { root, title, ...scan },
    search: new WikiSearch(root, title, folderReadmeAsPage),
    links: new LinkIndex(linkRules(root, scan.listing), () => scheduleLinks(wiki)),
    linksTimer: null,
    watcher: null,
    subscribers: new Map(),
    rescanTimer: null,
    rescanGeneration: 0,
    fileTimers: new Map(),
    indexSeq: new Map(),
    indexing: true,
    indexedBytes: 0,
    indexedSizes: new Map(),
    indexIncomplete: false,
    mtimes: new Map(),
    recentTimer: null,
  };
  wiki.watcher = watchFolder(wiki);
  wikis.set(root, wiki);
  void indexAll(wiki);
  return wiki;
}

/** Apply the "Use README as Folder Page" setting to quick open's titles and to links; the tree is the renderer's. */
export function setFolderReadmeAsPage(on: boolean): void {
  if (on === folderReadmeAsPage) return;
  folderReadmeAsPage = on;
  for (const wiki of wikis.values()) {
    wiki.search.setReadmeAsPage(on);
    void wiki.links.setWiki(linkRules(wiki.root, wiki.snapshot.listing));
  }
}

/**
 * Apply the "Show Hidden Folders" setting: open wikis are rescanned, re-watched and re-indexed so hidden
 * folders appear (or disappear) at once, and windows get the new tree.
 */
export async function setShowHiddenFolders(on: boolean): Promise<void> {
  showHiddenFolders = on;
  await Promise.all(
    [...wikis.values()]
      .filter((w) => w.snapshot.showHidden !== on)
      .map(async (wiki) => {
        if (wiki.rescanTimer) clearTimeout(wiki.rescanTimer);
        wiki.rescanTimer = null;
        const generation = ++wiki.rescanGeneration;
        const scan = await scanFolder(wiki.root, { showHidden: on });
        if (generation !== wiki.rescanGeneration || wikis.get(wiki.root) !== wiki) return;
        wiki.snapshot = { ...wiki.snapshot, ...scan };
        void wiki.watcher?.close();
        wiki.watcher = watchFolder(wiki);
        const pages = new Set(
          scan.listing.filter((e) => e.kind === 'file' && isMarkdownFile(e.path)).map((e) => e.path),
        );
        for (const rel of [...wiki.indexedSizes.keys()]) {
          if (!pages.has(rel)) {
            wiki.indexSeq.set(rel, (wiki.indexSeq.get(rel) ?? 0) + 1);
            forget(wiki, rel);
          }
        }
        for (const rel of [...wiki.mtimes.keys()]) if (!pages.has(rel)) forgetTime(wiki, rel);
        wiki.indexIncomplete = false;
        send(wiki, IPC.wikiUpdate, wiki.snapshot);
        void wiki.links.setWiki(linkRules(wiki.root, scan.listing));
        void indexAll(wiki);
      }),
  );
}

/** Open (or join) a wiki for a window. Returns null for folders the user has not opened. */
export async function openWiki(contents: WebContents, raw: unknown): Promise<WikiSnapshot | null> {
  const real = grantedRealPath(raw);
  if (real === null) return null;
  const root = toPosix(real);
  let wiki = wikis.get(root) ?? null;
  if (!wiki) {
    let pending = opening.get(root);
    if (!pending) {
      pending = createWiki(root).finally(() => opening.delete(root));
      opening.set(root, pending);
    }
    wiki = await pending;
  }
  if (!wiki || contents.isDestroyed()) return null;
  subscribe(wiki, contents);
  // A window joining a wiki another window has open gets the list too.
  scheduleRecent(wiki);
  return wiki.snapshot;
}

function lookup(raw: unknown): Wiki | undefined {
  if (typeof raw !== 'string') return undefined;
  return wikis.get(raw) ?? wikis.get(toPosix(canonical(raw) ?? path.resolve(raw)));
}

export function closeWiki(contents: WebContents, raw: unknown): void {
  const wiki = lookup(raw);
  const sub = wiki?.subscribers.get(contents.id);
  if (!wiki || !sub) return;
  if (--sub.count <= 0) wiki.subscribers.delete(contents.id);
  release(wiki);
}

export function searchWiki(raw: unknown, query: unknown): SearchResponse {
  const wiki = typeof query === 'string' && query.length <= 200 ? lookup(raw) : undefined;
  if (!wiki || typeof query !== 'string') return { results: [], indexing: false, incomplete: false };
  return {
    results: wiki.search.query(query),
    indexing: wiki.indexing,
    incomplete: wiki.indexIncomplete || wiki.snapshot.truncated,
  };
}

/** The pages of an open wiki that link to the page at `rawPath`. */
export function backlinks(raw: unknown, rawPath: unknown): Backlinks {
  const wiki = lookup(raw);
  const prefix = wiki ? `${wiki.root.replace(/\/$/, '')}/` : '';
  if (!wiki || typeof rawPath !== 'string' || !rawPath.startsWith(prefix)) return { pages: [], indexing: false };
  return {
    pages: wiki.links.backlinks(rawPath.slice(prefix.length)).map((b) => ({
      path: prefix + b.from,
      links: b.links.map(({ text, before, after }) => ({ text, before, after })),
    })),
    indexing: wiki.indexing,
  };
}

/** The pages people see: every Markdown file but a GitHub wiki's sidebar and footer. Root-relative. */
function listedPages({ snapshot }: Wiki): string[] {
  return snapshot.listing
    .filter((e) => e.kind === 'file' && isMarkdownFile(e.path))
    .map((e) => e.path)
    .filter((rel) => snapshot.showHidden || !isGitHubWikiChrome(rel));
}

/** Broken links and images reported per wiki: far more than anyone reads, and a bound on a hostile one. */
const MAX_PROBLEMS = 10000;

/** Every page of an open wiki with what is wrong on it, for Wiki Health. */
export function wikiHealth(raw: unknown): WikiHealth {
  const wiki = lookup(raw);
  if (!wiki) return { pages: [], indexing: false, incomplete: false, unchecked: false };
  const { truncated, filesTruncated } = wiki.snapshot;
  const prefix = `${wiki.root.replace(/\/$/, '')}/`;
  let left = MAX_PROBLEMS;
  const pages = listedPages(wiki).map((rel): PageHealth => {
    // As in the reader, a listing that was cut short cannot prove that a file is missing.
    const problems = wiki.links
      .problems(rel)
      .filter(
        (p) => !truncated && (!filesTruncated || (p.kind === 'link' && isMarkdownFile(p.ref.split(/[?#]/)[0] ?? ''))),
      )
      .slice(0, left);
    left -= problems.length;
    return {
      path: prefix + rel,
      mtimeMs: wiki.mtimes.get(rel) ?? null,
      linked: wiki.links.isLinked(rel),
      problems,
    };
  });
  return {
    pages,
    indexing: wiki.indexing,
    incomplete: wiki.indexIncomplete || truncated || left <= 0,
    unchecked: truncated || filesTruncated,
  };
}

/** Every page of an open wiki and the links between them, for the link map. */
export function wikiGraph(raw: unknown): WikiGraph {
  const wiki = lookup(raw);
  if (!wiki) return { pages: [], links: [], indexing: false, incomplete: false };
  const pages = listedPages(wiki);
  const at = new Map(pages.map((rel, i) => [rel, i]));
  const links: [number, number][] = [];
  for (const [from, to] of wiki.links.pairs()) {
    const a = at.get(from);
    const b = at.get(to);
    if (a !== undefined && b !== undefined) links.push([a, b]);
  }
  const prefix = `${wiki.root.replace(/\/$/, '')}/`;
  return {
    pages: pages.map((rel) => prefix + rel),
    links,
    indexing: wiki.indexing,
    incomplete: wiki.indexIncomplete || wiki.snapshot.truncated,
  };
}

export async function closeAllWikis(): Promise<void> {
  await Promise.all([...wikis.values()].map((w) => w.watcher?.close()));
  wikis.clear();
}
