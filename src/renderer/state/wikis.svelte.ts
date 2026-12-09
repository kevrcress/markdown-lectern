import { paths } from '@lectern/renderer-core';
import { buildTree, flattenPages, pathToPage, WikiIndex, type WikiNode } from '@lectern/renderer-core/wiki';
import type { WikiSnapshot } from '../../shared/api';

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
}

function build(snapshot: WikiSnapshot, expanded: string[]): WikiView {
  const files = snapshot.listing.filter((e) => e.kind === 'file').map((e) => e.path);
  return {
    root: snapshot.root,
    title: snapshot.title,
    tree: buildTree(snapshot.listing, snapshot.orders, { showHidden: snapshot.showHidden }),
    index: new WikiIndex(snapshot.root, files),
    truncated: snapshot.truncated,
    filesTruncated: snapshot.filesTruncated,
    expanded,
  };
}

/** Roots come from the main process in canonical form, so they compare exactly on every platform. */
function sameRoot(a: string, b: string): boolean {
  return a === b;
}

class WikiStore {
  views = $state<WikiView[]>([]);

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
    const view = build(snapshot, []);
    this.views.push(view);
    window.lectern.noteRecent({ path: snapshot.root, kind: 'folder', title: snapshot.title });
    return this.get(snapshot.root) ?? view;
  }

  /** Apply a tree update from disk, keeping expanded folders. */
  update(snapshot: WikiSnapshot): WikiView | undefined {
    const i = this.views.findIndex((v) => sameRoot(v.root, snapshot.root));
    const current = this.views[i];
    if (!current) return undefined;
    this.views[i] = build(snapshot, current.expanded);
    return this.views[i];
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
