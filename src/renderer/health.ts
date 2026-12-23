import { paths } from '@lectern/renderer-core';
import { decodeAdoName, parseOrder, stripMarkdownExt } from '@lectern/renderer-core/wiki';
import type { PageProblem, WikiHealth } from '../shared/api';
import type { WikiView } from './state/wikis.svelte';

/** Wiki Health's lists, worked out from what the main process found. */

export interface HealthPage {
  readonly path: string;
  readonly title: string;
  /** The folders the page is in, for telling pages with the same title apart. */
  readonly where: string;
  readonly mtimeMs: number | null;
  readonly links: readonly PageProblem[];
  readonly images: readonly PageProblem[];
  /** No page, sidebar or `.order` file leads here. */
  readonly orphan: boolean;
  /** Not changed for longer than the setting allows. */
  readonly stale: boolean;
}

export type HealthMark = 'broken' | 'orphan' | 'stale';

/** The time `months` months before `now`. */
export function monthsBefore(now: number, months: number): number {
  const then = new Date(now);
  const day = then.getDate();
  then.setMonth(then.getMonth() - months);
  // 31 March less a month is the end of February, not 3 March.
  if (then.getDate() !== day) then.setDate(0);
  return then.getTime();
}

/** Whether a folder's `.order` file lists a page. A README that is its folder's page is listed as the folder. */
function ordered(view: WikiView): (rel: string) => boolean {
  const byFolder = new Map(
    Object.entries(view.snapshot.orders).map(([dir, text]) => [
      dir,
      new Set(
        parseOrder(text)
          .map(stripMarkdownExt)
          .flatMap((name) => [name, decodeAdoName(name).toLowerCase()]),
      ),
    ]),
  );
  return (rel) => {
    const shown = view.index.isFolderPage(rel) ? rel.slice(0, rel.lastIndexOf('/')) : stripMarkdownExt(rel);
    const cut = shown.lastIndexOf('/');
    const names = byFolder.get(cut === -1 ? '' : shown.slice(0, cut));
    const name = shown.slice(cut + 1);
    return names !== undefined && (names.has(name) || names.has(decodeAdoName(name).toLowerCase()));
  };
}

/** Pages that a GitHub wiki's `_Sidebar` or `_Footer` links to: every reader can reach those. */
function chromeTargets(view: WikiView): Set<string> {
  const found = new Set<string>();
  for (const html of [view.chrome.sidebar, view.chrome.footer]) {
    if (!html) continue;
    const { body } = new DOMParser().parseFromString(html, 'text/html');
    for (const a of body.querySelectorAll<HTMLElement>('a[data-link="internal"]')) {
      if (a.dataset['target']) found.add(a.dataset['target']);
    }
  }
  return found;
}

/** @param first  The page the wiki opens on, which needs no link. */
export function healthPages(
  health: WikiHealth,
  view: WikiView,
  first: string | null,
  staleAfterMonths: number,
  now: number,
): HealthPage[] {
  const isOrdered = ordered(view);
  const reached = chromeTargets(view);
  if (first !== null) reached.add(first);
  const limit = staleAfterMonths > 0 ? monthsBefore(now, staleAfterMonths) : -Infinity;
  return health.pages.map((p) => {
    const rel = view.index.rel(p.path) ?? paths.basename(p.path);
    const crumbs = view.index.crumbs(rel);
    return {
      path: p.path,
      title: crumbs.at(-1) ?? rel,
      where: crumbs.slice(0, -1).join(' / '),
      mtimeMs: p.mtimeMs,
      links: p.problems.filter((x) => x.kind === 'link'),
      images: p.problems.filter((x) => x.kind === 'image'),
      orphan: !p.linked && !reached.has(p.path) && !isOrdered(rel),
      stale: p.mtimeMs !== null && p.mtimeMs < limit,
    };
  });
}

/** The one thing the link map shows about a page: the most pressing. */
export function markOf(page: HealthPage): HealthMark | null {
  if (page.links.length > 0 || page.images.length > 0) return 'broken';
  if (page.orphan) return 'orphan';
  return page.stale ? 'stale' : null;
}

export type SortKey = 'title' | 'changed';

/** Pages by title, or by last change with the oldest first. Pages not read yet come last either way. */
export function sortPages(pages: readonly HealthPage[], key: SortKey, reverse: boolean): HealthPage[] {
  const byTitle = (a: HealthPage, b: HealthPage): number =>
    a.title.localeCompare(b.title, undefined, { numeric: true }) || a.where.localeCompare(b.where);
  const sign = reverse ? -1 : 1;
  return [...pages].sort((a, b) => {
    if (key === 'title') return sign * byTitle(a, b);
    if (a.mtimeMs === null || b.mtimeMs === null) return Number(a.mtimeMs === null) - Number(b.mtimeMs === null);
    return sign * (a.mtimeMs - b.mtimeMs) || byTitle(a, b);
  });
}
