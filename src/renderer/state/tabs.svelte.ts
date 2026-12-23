import type { RenderResult } from '@lectern/renderer-core';
import { tick } from 'svelte';
import type {
  FolderContext,
  FsEvent,
  OpenTarget,
  ScrollAnchor,
  SessionPage,
  WikiSnapshot,
  WindowSession,
} from '../../shared/api';
import { firstChangedLine, renderSingle, renderWikiPage } from '../doc';
import { showToast, ui } from './ui.svelte';
import { wikis, type WikiView } from './wikis.svelte';

export interface DocState {
  readonly path: string;
  readonly text: string;
  readonly result: RenderResult;
  /** Listing around a single file, for link checks. Null for wiki pages (the wiki index does that). */
  readonly folder: FolderContext | null;
  readonly allowRemote: boolean;
}

/** A broken link or missing image to scroll to, from Wiki Health. */
export interface Spot {
  readonly kind: 'link' | 'image';
  /** As in {@link PageProblem}: the link's `href`, or the image's path as shown. */
  readonly ref: string;
}

/** Where on a page to go: a heading's id, or a spot. */
export type PageAnchor = string | Spot;

export interface OpenOptions {
  readonly background?: boolean;
  /** Where on the page to go. */
  readonly anchor?: PageAnchor | null;
}

export interface HistoryEntry {
  readonly path: string;
  readonly anchor: PageAnchor | null;
  /** Where the reader was on that page, restored on Back/Forward. */
  readonly restore: ScrollAnchor | null;
}

export interface Tab {
  readonly id: number;
  path: string | null;
  /** Set when the tab shows a page of an open wiki (folder). */
  wikiRoot: string | null;
  doc: DocState | null;
  error: string | null;
  /** The file was moved or deleted on disk; the last copy stays on screen. */
  gone: boolean;
  back: HistoryEntry[];
  forward: HistoryEntry[];
  scrollTop: number;
  /** Where the reader was when last noted, for bringing the tab back later. */
  place: ScrollAnchor | null;
  /** Opened in the background at this place, to go to when the tab is first shown. */
  arriveAt: PageAnchor | null;
  /** Brought back but not loaded yet: it loads the first time it is shown. Holds its title until then. */
  asleep: { readonly title: string } | null;
  /** Split view: a second page beside this one. It is a tab of its own in all but the tab bar, and never split. */
  side: Tab | null;
  /** Split view: the reader is in the side pane, so menus, find, the sidebar and history act on it. */
  sideFocused: boolean;
  /** Split view: the first pane's share of the space, 0 to 1. */
  share: number;
}

/** What the document view does for the store; set by App on mount. */
export interface DocViewHooks {
  scrollTop(): number;
  /** Where the reader is, or null when the view is not up yet. */
  captureAnchor(): ScrollAnchor | null;
  /** Called after the DOM shows the tab's current document. */
  afterRender(opts: {
    anchor?: PageAnchor | null;
    restore?: ScrollAnchor;
    scrollTop?: number;
    /** Highlight the block holding this source line, scrolling to it first. */
    flashLine?: number | null;
    /** Highlight the block holding this source line only if it is on screen, without scrolling. */
    flashLineInView?: number | null;
  }): void;
}

/** A page recently shown in this window, for quick open's empty state. */
export interface RecentPage {
  readonly path: string;
  readonly title: string;
  readonly wikiRoot: string | null;
}

let nextId = 1;

function newTab(): Tab {
  return {
    id: nextId++,
    path: null,
    wikiRoot: null,
    doc: null,
    error: null,
    gone: false,
    back: [],
    forward: [],
    scrollTop: 0,
    place: null,
    arriveAt: null,
    asleep: null,
    side: null,
    sideFocused: false,
    share: 0.5,
  };
}

/**
 * Paths from the main process carry their on-disk spelling, so exact comparison is right everywhere and
 * keeps `Docs/a.md` and `docs/a.md` apart on a case-sensitive volume.
 */
function samePath(a: string | null, b: string | null): boolean {
  return a !== null && b !== null && a === b;
}

class TabStore {
  tabs = $state<Tab[]>([newTab()]);
  activeId = $state(1);
  recentPages = $state<RecentPage[]>([]);
  /** "Load images" was chosen in this window: remote images show in every tab until it closes. */
  remoteAllowed = $state(false);
  /** The document views on screen: the tab's own, and the one beside it in split view. */
  views: { readonly main: DocViewHooks; readonly side: DocViewHooks } | null = null;
  /**
   * Per-tab load sequence. Every load bumps it and every await rechecks it, so a slow read never
   * overwrites a newer one, and closing a tab cancels whatever was in flight for it.
   */
  private readonly seq = new Map<number, number>();
  /**
   * Per-tab reload sequence. Every reload and every load bumps it, so of several reloads only the newest
   * commits, and a reload that read the file before a load did never overwrites the load.
   */
  private readonly reloadSeq = new Map<number, number>();

  private bump(tab: Tab): number {
    const next = (this.seq.get(tab.id) ?? 0) + 1;
    this.seq.set(tab.id, next);
    this.bumpReload(tab);
    return next;
  }

  private bumpReload(tab: Tab): number {
    const next = (this.reloadSeq.get(tab.id) ?? 0) + 1;
    this.reloadSeq.set(tab.id, next);
    return next;
  }

  private live(tab: Tab, token: number): boolean {
    return this.seq.get(tab.id) === token && this.panes.some((t) => t.id === tab.id);
  }

  /** The reader's position in `tab`, if it is on screen. */
  private position(tab: Tab): ScrollAnchor | null {
    return this.viewOf(tab)?.captureAnchor() ?? null;
  }

  /** The tab picked in the tab bar. */
  get current(): Tab | undefined {
    return this.tabs.find((t) => t.id === this.activeId);
  }

  /** The page being read: the current tab, or in split view whichever pane has focus. */
  get active(): Tab | undefined {
    const tab = this.current;
    return tab?.side && tab.sideFocused ? tab.side : tab;
  }

  /** Every open page, counting both halves of split tabs. */
  private get panes(): Tab[] {
    return this.tabs.flatMap((t) => (t.side ? [t, t.side] : [t]));
  }

  /** The pages on screen. */
  private get shown(): Tab[] {
    const tab = this.current;
    return tab ? (tab.side ? [tab, tab.side] : [tab]) : [];
  }

  /** The view showing `tab`, or null when it is not on screen. */
  private viewOf(tab: Tab): DocViewHooks | null {
    const current = this.current;
    if (!current || !this.views) return null;
    if (tab.id === current.id) return this.views.main;
    return tab.id === current.side?.id ? this.views.side : null;
  }

  /** Tab title: the page title for wiki pages (decoded Azure DevOps name), the file name otherwise. */
  title(tab: Tab): string {
    if (!tab.path) return 'New tab';
    const view = wikis.get(tab.wikiRoot);
    if (!view && tab.asleep?.title) return tab.asleep.title;
    return view ? wikis.pageTitle(view, tab.path) : (tab.path.split('/').pop() ?? tab.path);
  }

  /** The open tabs, for bringing them back later. */
  session(): WindowSession {
    const open = this.tabs.filter((t) => t.path !== null);
    const page = (t: Tab): SessionPage => ({
      path: t.path ?? '',
      wikiRoot: t.wikiRoot,
      title: this.title(t),
      place: t.place && { ...t.place },
    });
    return {
      tabs: open.map((t) =>
        t.side?.path ? { ...page(t), side: { ...page(t.side), focused: t.sideFocused, share: t.share } } : page(t),
      ),
      active: open.findIndex((t) => t.id === this.activeId),
    };
  }

  /** Note where the reader is in the pages on screen. */
  notePlace(): void {
    for (const t of this.shown) if (t.doc) t.place = this.position(t);
  }

  /** Bring back a window's tabs. Each loads when first shown; `wakeActive` loads the one on screen. */
  restore(session: WindowSession): void {
    if (session.tabs.length === 0) return;
    const asleep = (p: SessionPage): Tab => ({
      ...newTab(),
      path: p.path,
      wikiRoot: p.wikiRoot,
      place: p.place,
      asleep: { title: p.title },
    });
    const restored = session.tabs.map((t): Tab => ({
      ...asleep(t),
      ...(t.side ? { side: asleep(t.side), sideFocused: t.side.focused, share: t.side.share } : {}),
    }));
    const active = restored[session.active] ?? newTab();
    this.tabs = restored.includes(active) ? restored : [...restored, active];
    this.activeId = active.id;
  }

  async wakeActive(): Promise<void> {
    for (const t of this.shown) await this.wake(t);
  }

  /** Load a tab that was brought back but not shown yet. */
  private async wake(tab: Tab): Promise<void> {
    const { path, wikiRoot } = tab;
    if (!tab.asleep || path === null) return;
    const view = wikiRoot === null ? null : await wikis.open(wikiRoot);
    if (!this.panes.some((t) => t.id === tab.id)) {
      // Closed while its wiki was opening.
      if (view) this.releaseWiki(view.root);
      return;
    }
    if (!tab.asleep) return;
    if (wikiRoot !== null && !view) tab.error = `${wikiRoot}: that folder could not be opened.`;
    else await this.load(tab, path, tab.arriveAt, view?.root ?? null, tab.place);
  }

  /** Open files and folders. A file inside an open wiki opens as a page of that wiki. */
  async open(targets: readonly OpenTarget[], opts: OpenOptions = {}): Promise<void> {
    for (const t of targets) {
      if (t.kind === 'folder') await this.openFolder(t.path, opts, t.page);
      else await this.openFile(t.path, opts);
    }
  }

  private async openFolder(root: string, opts: OpenOptions, page?: string): Promise<void> {
    // A specific page (a bookmark, a dragged-out tab): go to the tab already showing it, else open it.
    // Without one, go to any tab already showing this wiki.
    const existing = page
      ? this.panes.find((t) => samePath(t.path, page))
      : this.panes.find((t) => t.wikiRoot !== null && samePath(t.wikiRoot, root));
    if (existing) {
      await this.goToExisting(existing, opts);
      return;
    }
    const wasOpen = wikis.get(root) !== undefined;
    const view = await wikis.open(root);
    if (!view) {
      showToast('That folder could not be opened.');
      return;
    }
    if (view.truncated && !wasOpen) {
      showToast(`“${view.title}” is very large, so not every page is listed. Open a subfolder to see all of it.`);
    }
    const missing = page !== undefined && view.index.rel(page) === null;
    if (missing) showToast(`That page is no longer in “${view.title}”. Showing its first page.`);
    const first = page && !missing ? page : wikis.firstPage(view);
    if (!first) {
      showToast(`“${view.title}” has no Markdown pages.`);
      wikis.release(view.root);
      return;
    }
    const tab = this.targetTab(opts.background);
    await this.load(tab, first, missing ? null : (opts.anchor ?? null), view.root);
  }

  private async openFile(path: string, opts: OpenOptions): Promise<void> {
    const existing = this.panes.find((t) => samePath(t.path, path));
    if (existing) {
      await this.goToExisting(existing, opts);
      return;
    }
    const view = wikis.containing(path);
    await this.load(this.targetTab(opts.background), path, opts.anchor ?? null, view?.root ?? null);
  }

  /** A page asked for is already open: go to it, or for a background tab, have it ready at the place asked for. */
  private async goToExisting(pane: Tab, opts: OpenOptions): Promise<void> {
    const anchor = opts.anchor ?? null;
    if (opts.background) {
      if (anchor && !this.viewOf(pane)) pane.arriveAt = anchor;
      return;
    }
    await this.goTo(pane);
    if (anchor && pane.path) await this.navigate(pane, pane.path, anchor);
  }

  /** Go to the tab that holds `pane`, and to that half of it. */
  private async goTo(pane: Tab): Promise<void> {
    const tab = this.tabs.find((t) => t.id === pane.id || t.side?.id === pane.id);
    if (!tab) return;
    tab.sideFocused = tab.id !== pane.id;
    await this.activate(tab.id);
  }

  /** Reuse the active tab if it is empty, else add one. */
  private targetTab(background = false): Tab {
    const current = this.current;
    if (current && current.path === null && !background) return current;
    return this.addTab(background);
  }

  private addTab(background = false): Tab {
    const tab = newTab();
    const i = this.tabs.findIndex((t) => t.id === this.activeId);
    this.tabs.splice(i + 1, 0, tab);
    if (!background) this.switchTo(tab.id);
    return this.tabs.find((t) => t.id === tab.id) ?? tab;
  }

  newTab(): void {
    this.addTab(false);
  }

  private switchTo(id: number): void {
    this.notePlace();
    for (const t of this.shown) t.scrollTop = this.viewOf(t)?.scrollTop() ?? t.scrollTop;
    this.activeId = id;
  }

  /** The current tab just came on screen: put its pages where they were, loading any not loaded yet. */
  private async show(): Promise<void> {
    const shown = this.shown;
    await tick();
    for (const t of shown) {
      if (t.asleep) continue;
      const anchor = t.arriveAt;
      t.arriveAt = null;
      this.viewOf(t)?.afterRender(anchor ? { anchor } : { scrollTop: t.scrollTop });
      this.noteMissingAnchor(t, anchor);
    }
    for (const t of shown) await this.wake(t);
  }

  async activate(id: number): Promise<void> {
    if (id === this.activeId) return this.wakeActive();
    this.switchTo(id);
    await this.show();
  }

  async cycle(delta: 1 | -1): Promise<void> {
    if (this.tabs.length < 2) return;
    const i = this.tabs.findIndex((t) => t.id === this.activeId);
    const next = this.tabs[(i + delta + this.tabs.length) % this.tabs.length];
    if (next) await this.activate(next.id);
  }

  async close(id: number): Promise<void> {
    const i = this.tabs.findIndex((t) => t.id === id);
    const tab = this.tabs[i];
    if (!tab) return;
    const closed = tab.side ? [tab, tab.side] : [tab];
    for (const t of closed) this.forget(t);
    this.tabs.splice(i, 1);
    for (const t of closed) this.releaseWiki(t.wikiRoot);
    if (this.tabs.length === 0) this.tabs.push(newTab());
    if (id === this.activeId) {
      const next = this.tabs[Math.min(i, this.tabs.length - 1)];
      if (next) {
        this.activeId = next.id;
        await this.show();
      }
    }
  }

  /** A page is closing: cancel what is in flight for it and stop watching its file. */
  private forget(tab: Tab): void {
    this.bump(tab);
    this.seq.delete(tab.id);
    this.reloadSeq.delete(tab.id);
    this.detach(tab);
  }

  /** Let go of a wiki once no open page belongs to it. */
  private releaseWiki(root: string | null): void {
    if (root !== null && !this.panes.some((t) => samePath(t.wikiRoot, root))) wikis.release(root);
  }

  /** Read in the first pane or the side one. */
  focusPane(side: boolean): void {
    const tab = this.current;
    if (tab?.side && tab.sideFocused !== side) tab.sideFocused = side;
  }

  /** Close one half of a split tab, which leaves the other, or a whole tab that is not split. */
  async closePane(pane: Tab): Promise<void> {
    const i = this.tabs.findIndex((t) => t.id === pane.id || t.side?.id === pane.id);
    const tab = this.tabs[i];
    if (!tab) return;
    if (!tab.side) return this.close(tab.id);
    const kept = pane.id === tab.id ? tab.side : tab;
    const place = this.position(kept);
    this.forget(pane);
    tab.side = null;
    tab.sideFocused = false;
    if (kept !== tab) {
      this.tabs[i] = kept;
      if (this.activeId === tab.id) this.activeId = kept.id;
    }
    this.releaseWiki(pane.wikiRoot);
    // The page is wider now, so its lines moved.
    await tick();
    if (place) this.viewOf(kept)?.afterRender({ restore: place });
  }

  /** Split the current tab in two with `path` on the side. If that page cannot be shown, the split goes away. */
  private async split(tab: Tab, path: string, anchor: PageAnchor | null, restore: ScrollAnchor | null): Promise<void> {
    const place = this.position(tab);
    tab.side = newTab();
    tab.sideFocused = false;
    const side = tab.side;
    await tick();
    if (place) this.viewOf(tab)?.afterRender({ restore: place });
    const loading = this.load(side, path, anchor, this.wikiRootFor(tab, path), restore);
    // Unless another page was asked for meanwhile, which then has the pane.
    const token = this.seq.get(side.id);
    const ok = await loading;
    if (!ok && side.path === null && this.seq.get(side.id) === token) await this.closePane(side);
  }

  /** Open a page beside the one being read, in the other pane if there is one. The reader stays where they are. */
  async openBeside(path: string, anchor: PageAnchor | null = null): Promise<void> {
    const tab = this.current;
    if (!tab || tab.path === null) await this.open([{ path, kind: 'file' }]);
    else if (tab.side) await this.navigate(tab.sideFocused ? tab : tab.side, path, anchor);
    else await this.split(tab, path, anchor, null);
  }

  /** Split the current tab, with the same page on both sides, or go back to only the page being read. */
  async toggleSplit(): Promise<void> {
    const tab = this.current;
    if (!tab) return;
    if (tab.side) return this.closePane(tab.sideFocused ? tab : tab.side);
    if (tab.path === null || !tab.doc) {
      showToast('Open a page to read another beside it.');
      return;
    }
    await this.split(tab, tab.path, null, this.position(tab));
    if (tab.side) tab.sideFocused = true;
  }

  /** Stop watching the tab's current file. Wiki pages are covered by the wiki's own watcher. */
  private detach(tab: Tab): void {
    if (tab.path && tab.wikiRoot === null && !tab.asleep) window.lectern.unwatch(tab.path);
  }

  /** Follow a link in place, recording history. */
  async navigate(tab: Tab, path: string, anchor: PageAnchor | null): Promise<void> {
    const here = tab.path ? { path: tab.path, anchor: null, restore: this.position(tab) } : null;
    if (here && samePath(here.path, path) && tab.doc) {
      // Staying on this page: a load still in flight (to another page) must not land afterwards.
      this.bump(tab);
      tab.back.push(here);
      tab.forward = [];
      await tick();
      this.viewOf(tab)?.afterRender({ anchor });
      this.noteMissingAnchor(tab, anchor);
      return;
    }
    // History changes only once the new page has loaded, so a failed link leaves Back as it was.
    const ok = await this.load(tab, path, anchor, this.wikiRootFor(tab, path));
    if (ok && here) {
      tab.back.push(here);
      tab.forward = [];
    }
  }

  async goBack(tab: Tab): Promise<void> {
    await this.travel(tab, tab.back, tab.forward);
  }

  async goForward(tab: Tab): Promise<void> {
    await this.travel(tab, tab.forward, tab.back);
  }

  /** Back or Forward: the entry is used up only if its page loads. */
  private async travel(tab: Tab, from: HistoryEntry[], to: HistoryEntry[]): Promise<void> {
    const entry = from.at(-1);
    if (!entry) return;
    const here = tab.path ? { path: tab.path, anchor: null, restore: this.position(tab) } : null;
    const ok = await this.load(tab, entry.path, entry.anchor, this.wikiRootFor(tab, entry.path), entry.restore);
    if (!ok) return;
    from.pop();
    if (here) to.push(here);
  }

  private noteMissingAnchor(tab: Tab, anchor: PageAnchor | null): void {
    if (typeof anchor === 'string' && anchor && tab.doc && !tab.doc.result.toc.some((h) => h.id === anchor)) {
      // A bookmark knows the heading's words; a link only its id.
      const mark = ui.persisted.bookmarks.find((b) => samePath(b.path, tab.path) && b.heading?.id === anchor);
      showToast(`The heading “${mark?.heading?.text || anchor}” is not on this page. Showing the top of the page.`);
    }
  }

  /** A page stays in its tab's wiki; any other path is a single file (or a page of another open wiki). */
  private wikiRootFor(tab: Tab, path: string): string | null {
    const view = wikis.get(tab.wikiRoot);
    if (view && view.index.rel(path) !== null) return view.root;
    return wikis.containing(path)?.root ?? null;
  }

  private async renderFor(
    path: string,
    text: string,
    wikiRoot: string | null,
    remote: boolean,
  ): Promise<{ result: RenderResult; folder: FolderContext | null }> {
    const view = wikis.get(wikiRoot);
    if (view) return { result: await renderWikiPage(text, path, view, remote), folder: null };
    const folder = await window.lectern.folderContext(path);
    return { result: await renderSingle(text, path, folder, remote), folder };
  }

  private get remote(): boolean {
    return this.remoteAllowed || ui.settings.loadRemoteImages;
  }

  /** Read and render `path` into `tab`, moving its file watch along. Returns whether it loaded. */
  async load(
    tab: Tab,
    path: string,
    anchor: PageAnchor | null,
    wikiRoot: string | null,
    restore: ScrollAnchor | null = null,
  ): Promise<boolean> {
    const token = this.bump(tab);
    const read = await window.lectern.readDocument(path);
    if (!this.live(tab, token)) return false;
    if (!read.ok) {
      if (read.outside) {
        showToast('That file is outside the folder you opened.', 'Open…', () => {
          void window.lectern.locateFile(path).then((picked) => {
            if (picked) void this.navigate(tab, picked, anchor);
          });
        });
      } else if (tab.doc === null) {
        tab.error = `${path}: ${read.error}`;
        tab.path = path;
        tab.wikiRoot = wikiRoot;
      } else {
        showToast(read.error);
      }
      return false;
    }
    const filePath = read.file.path;
    const remote = this.remote;
    const { result, folder } = await this.renderFor(filePath, read.file.text, wikiRoot, remote);
    // Everything after this point runs without awaiting until the watch is moved, so it cannot interleave.
    if (!this.live(tab, token)) return false;
    const moved = !samePath(tab.path, filePath) || tab.wikiRoot !== wikiRoot || tab.doc === null;
    if (moved) {
      this.detach(tab);
      if (wikiRoot === null) window.lectern.watch(filePath);
    }
    tab.path = filePath;
    tab.wikiRoot = wikiRoot;
    tab.asleep = null;
    tab.place = restore;
    tab.arriveAt = null;
    tab.error = null;
    tab.gone = false;
    tab.doc = { path: filePath, text: read.file.text, result, folder, allowRemote: remote };
    this.remember(tab);
    const view = wikis.get(wikiRoot);
    if (view) wikis.reveal(view, filePath);
    if (read.file.encoding && moved) {
      showToast('This file is not UTF-8, so it is shown as Windows-1252 text.');
    }
    if (this.viewOf(tab)) {
      await tick();
      if (!this.live(tab, token)) return true;
      this.viewOf(tab)?.afterRender(anchor ? { anchor } : restore ? { restore } : { scrollTop: 0 });
      this.noteMissingAnchor(tab, anchor);
    } else {
      tab.scrollTop = 0;
      tab.arriveAt = anchor;
    }
    return true;
  }

  private remember(tab: Tab): void {
    if (!tab.path) return;
    const page: RecentPage = { path: tab.path, title: this.title(tab), wikiRoot: tab.wikiRoot };
    this.recentPages = [page, ...this.recentPages.filter((p) => !samePath(p.path, page.path))].slice(0, 20);
    if (tab.wikiRoot === null) window.lectern.noteRecent({ path: tab.path, kind: 'file', title: page.title });
  }

  /**
   * Re-read the tab's file and re-render in place, keeping the reading position anchored to the nearest
   * heading. With `notify`, a toast offers to show the first changed block.
   */
  async reload(tab: Tab, opts: { notify: boolean }): Promise<void> {
    const path = tab.path;
    const wikiRoot = tab.wikiRoot;
    if (!path) return;
    // A reload never cancels a navigation (it does not bump the load sequence). It is dropped if a newer
    // reload or any load started, or the tab moved to another page, while it ran.
    const token = this.bumpReload(tab);
    const still = (): boolean =>
      this.reloadSeq.get(tab.id) === token &&
      this.panes.some((t) => t.id === tab.id) &&
      tab.path === path &&
      tab.wikiRoot === wikiRoot;
    const read = await window.lectern.readDocument(path);
    if (!still()) return;
    if (!read.ok) {
      if (read.error === 'File not found.') tab.gone = true;
      else showToast(read.error);
      return;
    }
    const remote = this.remote;
    const { result, folder } = await this.renderFor(read.file.path, read.file.text, wikiRoot, remote);
    if (!still()) return;
    const before = tab.doc;
    const changed = before ? firstChangedLine(before.result.blocks, result.blocks) : null;
    const anchor = this.position(tab);
    tab.gone = false;
    tab.error = null;
    tab.doc = { path: read.file.path, text: read.file.text, result, folder, allowRemote: remote };
    if (!this.viewOf(tab)) return;
    await tick();
    // A change already on screen is highlighted where it is; one off screen waits for "Show change".
    const textChanged = before !== undefined && before !== null && before.text !== read.file.text;
    this.viewOf(tab)?.afterRender({
      ...(anchor ? { restore: anchor } : {}),
      ...(textChanged && changed !== null ? { flashLineInView: changed } : {}),
    });
    // Any change to the text is announced, including front matter and deletions; "Show change" appears
    // when there is a block to point at.
    if (opts.notify && before && before.text !== read.file.text) {
      if (changed !== null) {
        showToast('Reloaded from disk.', 'Show change', () => this.viewOf(tab)?.afterRender({ flashLine: changed }));
      } else {
        showToast('Reloaded from disk.');
      }
    }
  }

  /** File watcher events for any tab showing that path. */
  async handleFsEvent(event: FsEvent): Promise<void> {
    // A GitHub wiki's sidebar or footer changed: re-render it, and every open page of that wiki for the footer.
    const owner = event.kind !== 'unlink' ? wikis.chromeOwner(event.path) : undefined;
    if (owner) {
      await wikis.loadChrome(owner);
      await this.reloadWiki(owner);
    }
    for (const tab of this.panes.filter((t) => !t.asleep && samePath(t.path, event.path))) {
      if (event.kind === 'unlink') tab.gone = true;
      else await this.reload(tab, { notify: true });
    }
  }

  /** The wiki's tree changed on disk: rebuild it and re-check links on its open pages. */
  async handleWikiUpdate(snapshot: WikiSnapshot): Promise<void> {
    const view: WikiView | undefined = wikis.update(snapshot);
    if (!view) return;
    // The sidebar or footer may have been added, removed or renamed.
    if (view.github || view.chrome.sidebar || view.chrome.footer) await wikis.loadChrome(view);
    await this.reloadWiki(view);
  }

  /** Re-render every open page of a wiki, keeping each reader's place. */
  private async reloadWiki(view: WikiView): Promise<void> {
    const open = this.panes.filter((t) => t.wikiRoot !== null && samePath(t.wikiRoot, view.root) && t.doc && !t.gone);
    await Promise.all(open.map((t) => this.reload(t, { notify: false })));
  }

  /** Point a tab whose file moved at its new location. */
  async relocate(tab: Tab, newPath: string): Promise<void> {
    this.detach(tab);
    const wikiRoot = wikis.containing(newPath)?.root ?? null;
    tab.path = null;
    tab.doc = null;
    await this.load(tab, newPath, null, wikiRoot);
  }

  /** "Load images": allow remote images in every tab of this window and re-render them. */
  async allowRemoteImages(): Promise<void> {
    this.remoteAllowed = true;
    await this.rerenderAll();
  }

  /** Re-render every open document, for example when the remote-images setting changes. */
  async rerenderAll(): Promise<void> {
    await Promise.all(this.panes.filter((t) => t.doc).map((t) => this.reload(t, { notify: false })));
  }
}

export const tabs = new TabStore();
