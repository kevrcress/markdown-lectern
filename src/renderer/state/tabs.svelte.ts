import type { RenderResult } from '@lectern/renderer-core';
import { tick } from 'svelte';
import type { FolderContext, FsEvent, OpenTarget, ScrollAnchor, WikiSnapshot, WindowSession } from '../../shared/api';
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

export interface HistoryEntry {
  readonly path: string;
  readonly anchor: string | null;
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
  /** Brought back but not loaded yet: it loads the first time it is shown. Holds its title until then. */
  asleep: { readonly title: string } | null;
}

/** What the document view does for the store; set by App on mount. */
export interface DocViewHooks {
  scrollTop(): number;
  captureAnchor(): ScrollAnchor;
  /** Called after the DOM shows the tab's current document. */
  afterRender(opts: {
    anchor?: string | null;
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
    asleep: null,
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
  view: DocViewHooks | null = null;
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
    return this.seq.get(tab.id) === token && this.tabs.some((t) => t.id === tab.id);
  }

  /** The reader's position in `tab`, if it is the one on screen. */
  private position(tab: Tab): ScrollAnchor | null {
    return this.isActive(tab) ? (this.view?.captureAnchor() ?? null) : null;
  }

  get active(): Tab | undefined {
    return this.tabs.find((t) => t.id === this.activeId);
  }

  private isActive(tab: Tab): boolean {
    return tab.id === this.activeId;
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
    return {
      tabs: open.map((t) => ({
        path: t.path ?? '',
        wikiRoot: t.wikiRoot,
        title: this.title(t),
        place: t.place && { ...t.place },
      })),
      active: open.findIndex((t) => t.id === this.activeId),
    };
  }

  /** Note where the reader is in the tab on screen. */
  notePlace(): void {
    if (this.active?.doc) this.active.place = this.position(this.active);
  }

  /** Bring back a window's tabs. Each loads when first shown; `wakeActive` loads the one on screen. */
  restore(session: WindowSession): void {
    if (session.tabs.length === 0) return;
    const restored = session.tabs.map((t): Tab => ({
      ...newTab(),
      path: t.path,
      wikiRoot: t.wikiRoot,
      place: t.place,
      asleep: { title: t.title },
    }));
    const active = restored[session.active] ?? newTab();
    this.tabs = restored.includes(active) ? restored : [...restored, active];
    this.activeId = active.id;
  }

  async wakeActive(): Promise<void> {
    if (this.active) await this.wake(this.active);
  }

  /** Load a tab that was brought back but not shown yet. */
  private async wake(tab: Tab): Promise<void> {
    const { path, wikiRoot } = tab;
    if (!tab.asleep || path === null) return;
    const view = wikiRoot === null ? null : await wikis.open(wikiRoot);
    if (!this.tabs.some((t) => t.id === tab.id)) {
      // Closed while its wiki was opening.
      if (view && !this.tabs.some((t) => t.wikiRoot === view.root)) wikis.release(view.root);
      return;
    }
    if (!tab.asleep) return;
    if (wikiRoot !== null && !view) tab.error = `${wikiRoot}: that folder could not be opened.`;
    else await this.load(tab, path, null, view?.root ?? null, tab.place);
  }

  /** Open files and folders. A file inside an open wiki opens as a page of that wiki. */
  async open(targets: readonly OpenTarget[], opts: { background?: boolean } = {}): Promise<void> {
    for (const t of targets) {
      if (t.kind === 'folder') await this.openFolder(t.path, opts, t.page);
      else await this.openFile(t.path, opts);
    }
  }

  private async openFolder(root: string, opts: { background?: boolean }, page?: string): Promise<void> {
    // A specific page (a bookmark, a dragged-out tab): go to the tab already showing it, else open it.
    // Without one, go to any tab already showing this wiki.
    const existing = page
      ? this.tabs.find((t) => samePath(t.path, page))
      : this.tabs.find((t) => t.wikiRoot !== null && samePath(t.wikiRoot, root));
    if (existing) {
      if (!opts.background) await this.activate(existing.id);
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
    await this.load(tab, first, null, view.root);
  }

  private async openFile(path: string, opts: { background?: boolean }): Promise<void> {
    const existing = this.tabs.find((t) => samePath(t.path, path));
    if (existing) {
      if (!opts.background) await this.activate(existing.id);
      return;
    }
    const view = wikis.containing(path);
    await this.load(this.targetTab(opts.background), path, null, view?.root ?? null);
  }

  /** Reuse the active tab if it is empty, else add one. */
  private targetTab(background = false): Tab {
    const current = this.active;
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
    const current = this.active;
    this.notePlace();
    if (current && this.view) current.scrollTop = this.view.scrollTop();
    this.activeId = id;
  }

  async activate(id: number): Promise<void> {
    if (id === this.activeId) return this.wakeActive();
    this.switchTo(id);
    const tab = this.active;
    if (tab?.asleep) return this.wake(tab);
    await tick();
    if (tab) this.view?.afterRender({ scrollTop: tab.scrollTop });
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
    this.bump(tab);
    this.seq.delete(tab.id);
    this.reloadSeq.delete(tab.id);
    this.detach(tab);
    this.tabs.splice(i, 1);
    if (tab.wikiRoot && !this.tabs.some((t) => t.wikiRoot !== null && samePath(t.wikiRoot, tab.wikiRoot))) {
      wikis.release(tab.wikiRoot);
    }
    if (this.tabs.length === 0) this.tabs.push(newTab());
    if (id === this.activeId) {
      const next = this.tabs[Math.min(i, this.tabs.length - 1)];
      if (next) {
        this.activeId = next.id;
        if (next.asleep) return this.wake(next);
        await tick();
        this.view?.afterRender({ scrollTop: next.scrollTop });
      }
    }
  }

  /** Stop watching the tab's current file. Wiki pages are covered by the wiki's own watcher. */
  private detach(tab: Tab): void {
    if (tab.path && tab.wikiRoot === null && !tab.asleep) window.lectern.unwatch(tab.path);
  }

  /** Follow a link in place, recording history. */
  async navigate(tab: Tab, path: string, anchor: string | null): Promise<void> {
    const here = tab.path ? { path: tab.path, anchor: null, restore: this.position(tab) } : null;
    if (here && samePath(here.path, path) && tab.doc) {
      // Staying on this page: a load still in flight (to another page) must not land afterwards.
      this.bump(tab);
      tab.back.push(here);
      tab.forward = [];
      await tick();
      this.view?.afterRender({ anchor });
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

  private noteMissingAnchor(tab: Tab, anchor: string | null): void {
    if (anchor && tab.doc && !tab.doc.result.toc.some((h) => h.id === anchor)) {
      showToast(`The heading “${anchor}” is not on this page. Showing the top of the page.`);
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
    anchor: string | null,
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
    tab.error = null;
    tab.gone = false;
    tab.doc = { path: filePath, text: read.file.text, result, folder, allowRemote: remote };
    this.remember(tab);
    const view = wikis.get(wikiRoot);
    if (view) wikis.reveal(view, filePath);
    if (read.file.encoding && moved) {
      showToast('This file is not UTF-8, so it is shown as Windows-1252 text.');
    }
    if (this.isActive(tab)) {
      await tick();
      if (!this.live(tab, token) || !this.isActive(tab)) return true;
      this.view?.afterRender(anchor ? { anchor } : restore ? { restore } : { scrollTop: 0 });
      this.noteMissingAnchor(tab, anchor);
    } else {
      tab.scrollTop = 0;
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
      this.tabs.some((t) => t.id === tab.id) &&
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
    const anchor = this.isActive(tab) ? this.view?.captureAnchor() : undefined;
    tab.gone = false;
    tab.error = null;
    tab.doc = { path: read.file.path, text: read.file.text, result, folder, allowRemote: remote };
    if (!this.isActive(tab)) return;
    await tick();
    // A change already on screen is highlighted where it is; one off screen waits for "Show change".
    const textChanged = before !== undefined && before !== null && before.text !== read.file.text;
    this.view?.afterRender({
      ...(anchor ? { restore: anchor } : {}),
      ...(textChanged && changed !== null ? { flashLineInView: changed } : {}),
    });
    // Any change to the text is announced, including front matter and deletions; "Show change" appears
    // when there is a block to point at.
    if (opts.notify && before && before.text !== read.file.text) {
      if (changed !== null) {
        showToast('Reloaded from disk.', 'Show change', () => this.view?.afterRender({ flashLine: changed }));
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
    for (const tab of this.tabs.filter((t) => !t.asleep && samePath(t.path, event.path))) {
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
    const open = this.tabs.filter((t) => t.wikiRoot !== null && samePath(t.wikiRoot, view.root) && t.doc && !t.gone);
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
    await Promise.all(this.tabs.filter((t) => t.doc).map((t) => this.reload(t, { notify: false })));
  }
}

export const tabs = new TabStore();
