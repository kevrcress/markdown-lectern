import { paths, render } from '@lectern/renderer-core';
import {
  buildTree,
  flattenPages,
  gitHubWikiChromeFile,
  isGitHubWiki,
  pathToPage,
  WikiIndex,
  type WikiNode,
} from '@lectern/renderer-core/wiki';
import type { WikiRecent, WikiSnapshot } from '../../shared/api';
import { wikiContext } from '../doc';
import { ui } from './ui.svelte';

/** A wiki as the renderer sees it: the tree, a link index, and which folders are expanded in this window. */
export interface WikiView {
  readonly root: string;
  readonly title: string;
  readonly tree: readonly WikiNode[];
  readonly index: WikiIndex;
  /** Pages may be missing from the listing. */
  readonly truncated: boolean;
  /** Non-Markdown files may be missing from the listing; pages are complete. */
  readonly filesTruncated: boolean;
  /** Node ids of expanded folders. */
  expanded: string[];
  /** A GitHub wiki: Home comes first, bare page names resolve anywhere, and `_Sidebar` / `_Footer` are shown. */
  readonly github: boolean;
  /** Rendered `_Sidebar` (shown above the page tree) and `_Footer` (under every page) of a GitHub wiki. */
  chrome: { sidebar: string | null; footer: string | null };
  /** The most recently changed pages, newest first. */
  recent: WikiRecent['pages'];
  /** The listing this view was built from, to rebuild it when a setting changes. */
  readonly snapshot: WikiSnapshot;
}

function build(
  snapshot: WikiSnapshot,
  expanded: string[],
  chrome: WikiView['chrome'],
  recent: WikiView['recent'] = [],
): WikiView {
  const files = snapshot.listing.filter((e) => e.kind === 'file').map((e) => e.path);
  const github = isGitHubWiki(files);
  const readmeAsPage = ui.settings.folderReadmeAsPage;
  return {
    root: snapshot.root,
    title: snapshot.title,
    tree: buildTree(snapshot.listing, snapshot.orders, {
      showHidden: snapshot.showHidden,
      homeFirst: github,
      readmeAsPage,
    }),
    index: new WikiIndex(snapshot.root, files, { github, readmeAsPage }),
    truncated: snapshot.truncated,
    filesTruncated: snapshot.filesTruncated,
    expanded,
    github,
    chrome: github ? chrome : { sidebar: null, footer: null },
    recent,
    snapshot,
  };
}

const NO_CHROME: WikiView['chrome'] = { sidebar: null, footer: null };

/** The root-level files a GitHub wiki draws around its pages, as root-relative paths. */
function chromeFiles(view: WikiView): { sidebar: string | null; footer: string | null } {
  if (!view.github) return { sidebar: null, footer: null };
  const files = [...view.index.listed()];
  return { sidebar: gitHubWikiChromeFile(files, 'sidebar'), footer: gitHubWikiChromeFile(files, 'footer') };
}

/** Roots come from the main process in canonical form, so they compare exactly on every platform. */
function sameRoot(a: string, b: string): boolean {
  return a === b;
}

class WikiStore {
  views = $state<WikiView[]>([]);
  /** Raised when the main process says links changed: whatever shows links asks for them again. */
  linksVersion = $state(0);

  get(root: string | null): WikiView | undefined {
    return root === null ? undefined : this.views.find((v) => sameRoot(v.root, root));
  }

  /** The open wiki that contains `path`, if any. */
  containing(path: string): WikiView | undefined {
    return this.views.find((v) => paths.isInside(v.root, path));
  }

  /** Opens in flight, so opening the same folder twice at once subscribes once. */
  private readonly opening = new Map<string, Promise<WikiView | null>>();

  /** Open a wiki in this window, or return it if it is already open. */
  async open(root: string): Promise<WikiView | null> {
    const existing = this.get(root);
    if (existing) return existing;
    let pending = this.opening.get(root);
    if (!pending) {
      pending = this.openNew(root).finally(() => this.opening.delete(root));
      this.opening.set(root, pending);
    }
    return pending;
  }

  private async openNew(root: string): Promise<WikiView | null> {
    const snapshot = await window.lectern.wikiOpen(root);
    if (!snapshot) return null;
    // Reached by another path (main returns the canonical root): keep one view and one subscription.
    const already = this.get(snapshot.root);
    if (already) {
      window.lectern.wikiClose(snapshot.root);
      return already;
    }
    const view = build(snapshot, [], NO_CHROME);
    this.views.push(view);
    await this.loadChrome(this.get(snapshot.root) ?? view);
    window.lectern.noteRecent({ path: snapshot.root, kind: 'folder', title: snapshot.title });
    return this.get(snapshot.root) ?? view;
  }

  /** Apply a tree update from disk, keeping expanded folders. */
  update(snapshot: WikiSnapshot): WikiView | undefined {
    const i = this.views.findIndex((v) => sameRoot(v.root, snapshot.root));
    const current = this.views[i];
    if (!current) return undefined;
    this.views[i] = build(snapshot, current.expanded, current.chrome, current.recent);
    return this.views[i];
  }

  /** Rebuild every open wiki from its last listing, for a setting that changes the tree or link rules. */
  rebuildAll(): void {
    this.views = this.views.map((v) => build(v.snapshot, v.expanded, v.chrome, v.recent));
  }

  /** The main process's list of recently changed pages. */
  setRecent(recent: WikiRecent): void {
    const view = this.get(recent.root);
    if (view) view.recent = recent.pages;
  }

  /** Whether `path` is the `_Sidebar` or `_Footer` file of a GitHub wiki open in this window. */
  chromeOwner(path: string): WikiView | undefined {
    const view = this.containing(path);
    if (!view?.github) return undefined;
    const rel = view.index.rel(path);
    const { sidebar, footer } = chromeFiles(view);
    return rel !== null && (rel === sidebar || rel === footer) ? view : undefined;
  }

  /** Read and render a GitHub wiki's `_Sidebar` and `_Footer`, or clear them when the wiki has none. */
  async loadChrome(view: WikiView): Promise<void> {
    const files = chromeFiles(view);
    const renderOne = async (rel: string | null): Promise<string | null> => {
      if (rel === null) return null;
      const abs = view.index.abs(rel);
      const read = await window.lectern.readDocument(abs);
      if (!read.ok) return null;
      const result = await render(read.file.text, wikiContext(abs, view, ui.settings.loadRemoteImages));
      return result.html;
    };
    const [sidebar, footer] = await Promise.all([renderOne(files.sidebar), renderOne(files.footer)]);
    const current = this.get(view.root);
    if (current) current.chrome = { sidebar, footer };
  }

  /** Stop watching a wiki nobody in this window shows any more. */
  release(root: string): void {
    const i = this.views.findIndex((v) => sameRoot(v.root, root));
    if (i === -1) return;
    const [view] = this.views.splice(i, 1);
    if (view) window.lectern.wikiClose(view.root);
  }

  /** The page a wiki opens on: the first page in tree order. */
  firstPage(view: WikiView): string | null {
    const first = flattenPages(view.tree)[0]?.page;
    return first ? view.index.abs(first) : null;
  }

  toggle(view: WikiView, id: string): void {
    view.expanded = view.expanded.includes(id) ? view.expanded.filter((e) => e !== id) : [...view.expanded, id];
  }

  /** Expand every folder above `pagePath` so the current page is visible in the tree. */
  reveal(view: WikiView, pagePath: string): void {
    const rel = view.index.rel(pagePath);
    if (rel === null) return;
    const chain = pathToPage(view.tree, rel).slice(0, -1);
    const missing = chain.filter((id) => !view.expanded.includes(id));
    if (missing.length > 0) view.expanded = [...view.expanded, ...missing];
  }

  /** Page title for a wiki page path (from the tree, so Azure DevOps names are decoded). */
  pageTitle(view: WikiView, pagePath: string): string {
    const rel = view.index.rel(pagePath);
    const crumbs = rel === null ? [] : view.index.crumbs(rel);
    return crumbs.at(-1) ?? pagePath.split('/').pop() ?? pagePath;
  }
}

export const wikis = new WikiStore();
