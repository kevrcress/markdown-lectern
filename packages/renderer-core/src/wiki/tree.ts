import { isHomePage } from './github';
import {
  decodeAdoName,
  isFolderIndexName,
  isGitHubWikiChrome,
  isMarkdownFile,
  parseOrder,
  pickFolderIndex,
  stripMarkdownExt,
} from './names';

/** One entry of a recursive folder listing, relative to the wiki root, forward slashes. */
export interface WikiListingEntry {
  readonly path: string;
  readonly kind: 'file' | 'dir';
}

/** A page-tree row. A node can be a page, a folder, or both (a `Page.md` beside a `Page/` folder). */
export interface WikiNode {
  /** Stable id: the page's relative path, or the folder's for a folder-only node. */
  readonly id: string;
  readonly title: string;
  /** Relative path of the page file, when this node is a page. */
  readonly page?: string;
  /** Relative path of the folder, when this node has children. */
  readonly dir?: string;
  readonly children: readonly WikiNode[];
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Never shown: dependencies, and `.attachments` (wiki images, reached through links). */
function isHidden(name: string, showHidden: boolean): boolean {
  if (name === 'node_modules' || name === '.attachments') return true;
  return !showHidden && name.startsWith('.');
}

export interface TreeOptions {
  /** Show hidden folders and pages (`.github`, `.claude`…), as the "Show Hidden Folders" setting does. */
  readonly showHidden?: boolean;
  /** A GitHub wiki: the root `Home` page comes first, as the wiki's front page. */
  readonly homeFirst?: boolean;
  /**
   * A folder's `README.md` (or `index.md`) is the folder's own page, as on GitHub and most docs sites, unless a
   * `Folder.md` beside the folder (Azure DevOps) already is. A root README comes first when there is no root
   * `.order`. The "Use README as Folder Page" setting.
   */
  readonly readmeAsPage?: boolean;
}

function parentOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/**
 * Build the page tree. `orders` maps a folder's relative path ('' for the root) to its `.order` file text.
 * Pages listed in `.order` come first in that order; the rest follow alphabetically by title.
 * Hidden folders (`.git`…), GitHub wiki chrome (`_Sidebar.md`, `_Footer.md`, `_Header.md`) and folders with
 * no Markdown anywhere inside are left out, unless `showHidden` is set; `.attachments` and `node_modules` are
 * always left out.
 */
export function buildTree(
  listing: readonly WikiListingEntry[],
  orders: Readonly<Record<string, string>> = {},
  opts: TreeOptions = {},
): WikiNode[] {
  const showHidden = opts.showHidden === true;
  const files = new Map<string, string[]>();
  const dirs = new Map<string, string[]>();
  for (const e of listing) {
    const parts = e.path.split('/');
    if (parts.some((part) => isHidden(part, showHidden))) continue;
    const parent = parentOf(e.path);
    const bucket = e.kind === 'dir' ? dirs : files;
    const list = bucket.get(parent) ?? [];
    list.push(e.path);
    bucket.set(parent, list);
  }

  // Folders whose README (or index) is their own page: not where a `Folder.md` sits beside the folder.
  const folderPage = new Map<string, string>();
  if (opts.readmeAsPage === true) {
    for (const [dir, list] of files) {
      const index = dir === '' ? null : pickFolderIndex(list);
      if (index === null) continue;
      const stem = nameOf(dir);
      const paired = (files.get(parentOf(dir)) ?? []).some(
        (f) => isMarkdownFile(f) && stripMarkdownExt(nameOf(f)) === stem,
      );
      if (!paired) folderPage.set(dir, index);
    }
  }

  const build = (dir: string): WikiNode[] => {
    const byStem = new Map<string, { page?: string; dir?: string }>();
    for (const f of files.get(dir) ?? []) {
      if (!isMarkdownFile(f)) continue;
      if (!showHidden && isGitHubWikiChrome(f)) continue;
      if (folderPage.get(dir) === f) continue;
      const stem = stripMarkdownExt(nameOf(f));
      byStem.set(stem, { ...byStem.get(stem), page: f });
    }
    for (const d of dirs.get(dir) ?? []) {
      const stem = nameOf(d);
      const own = folderPage.get(d);
      byStem.set(stem, { ...(own !== undefined ? { page: own } : {}), ...byStem.get(stem), dir: d });
    }

    const nodes: { stem: string; node: WikiNode }[] = [];
    for (const [stem, entry] of byStem) {
      const children = entry.dir !== undefined ? build(entry.dir) : [];
      if (entry.page === undefined && children.length === 0) continue;
      const node: WikiNode = {
        id: entry.page ?? entry.dir ?? stem,
        title: decodeAdoName(stem),
        ...(entry.page !== undefined ? { page: entry.page } : {}),
        ...(entry.dir !== undefined && children.length > 0 ? { dir: entry.dir } : {}),
        children,
      };
      nodes.push({ stem, node });
    }

    const order = parseOrder(orders[dir] ?? '');
    const rank = new Map<string, number>();
    order.forEach((name, i) => {
      const key = stripMarkdownExt(name);
      if (!rank.has(key)) rank.set(key, i);
      const loose = decodeAdoName(key).toLowerCase();
      if (!rank.has(loose)) rank.set(loose, i);
    });
    const rootReadme = opts.readmeAsPage === true && orders[''] === undefined;
    const home = (n: WikiNode): boolean =>
      dir === '' &&
      n.page !== undefined &&
      ((opts.homeFirst === true && isHomePage(n.page)) ||
        (rootReadme && !n.page.includes('/') && isFolderIndexName(n.page)));
    const rankOf = (stem: string): number =>
      rank.get(stem) ?? rank.get(decodeAdoName(stem).toLowerCase()) ?? Number.POSITIVE_INFINITY;

    nodes.sort((a, b) => {
      if (home(a.node) !== home(b.node)) return home(a.node) ? -1 : 1;
      const ra = rankOf(a.stem);
      const rb = rankOf(b.stem);
      if (ra !== rb) return ra - rb;
      return collator.compare(a.node.title, b.node.title);
    });
    return nodes.map((n) => n.node);
  };

  return build('');
}

/** Depth-first list of every page in tree order. */
export function flattenPages(tree: readonly WikiNode[]): WikiNode[] {
  const out: WikiNode[] = [];
  const walk = (nodes: readonly WikiNode[]): void => {
    for (const n of nodes) {
      if (n.page !== undefined) out.push(n);
      walk(n.children);
    }
  };
  walk(tree);
  return out;
}

/** Ids of the nodes from the root down to the node whose page is `pagePath` (inclusive), or [] if not found. */
export function pathToPage(tree: readonly WikiNode[], pagePath: string): string[] {
  for (const n of tree) {
    if (n.page === pagePath) return [n.id];
    const sub = pathToPage(n.children, pagePath);
    if (sub.length > 0) return [n.id, ...sub];
  }
  return [];
}
