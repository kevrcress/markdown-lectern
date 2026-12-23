import type { RawLink } from '@lectern/renderer-core/headings';
import type { WikiIndex } from '@lectern/renderer-core/wiki';

/**
 * Which pages link to which, over one wiki. Pages hand in their links as written (search parses every page
 * anyway); links are resolved with the same {@link WikiIndex} rules the reader uses, so a backlink exists
 * exactly when clicking the link would open the page.
 *
 * A changed page re-resolves only its own links. When pages come or go, any link may lead somewhere else, so
 * all of them are resolved again, in batches, and the old answers stay in use until the new ones are complete.
 */

interface Resolved {
  /** Root-relative path of the page the link opens. */
  readonly target: string;
  readonly link: RawLink;
}

interface Links {
  readonly out: Map<string, readonly Resolved[]>;
  /** Page → the pages linking to it. */
  readonly into: Map<string, Set<string>>;
}

export interface Backlink {
  /** Root-relative path of the linking page. */
  readonly from: string;
  readonly links: readonly RawLink[];
}

/** Links resolved between two turns of the event loop. */
const BATCH_LINKS = 1500;

function place(links: Links, from: string, resolved: readonly Resolved[]): void {
  for (const old of links.out.get(from) ?? []) links.into.get(old.target)?.delete(from);
  if (resolved.length === 0) {
    links.out.delete(from);
    return;
  }
  links.out.set(from, resolved);
  for (const r of resolved) {
    const sources = links.into.get(r.target);
    if (sources) sources.add(from);
    else links.into.set(r.target, new Set([from]));
  }
}

function sameLinks(a: readonly RawLink[], b: readonly RawLink[]): boolean {
  return (
    a.length === b.length &&
    a.every((x, i) => {
      const y = b[i];
      return y && x.href === y.href && x.text === y.text && x.before === y.before && x.after === y.after;
    })
  );
}

export class LinkIndex {
  private readonly raw = new Map<string, readonly RawLink[]>();
  private links: Links = { out: new Map(), into: new Map() };
  /** The answers being worked out for a new listing. */
  private next: Links | null = null;
  private generation = 0;

  /** @param onChange  Called when the answers change; may be called often. */
  constructor(
    private wiki: WikiIndex,
    private readonly onChange: () => void,
  ) {}

  private resolve(from: string): Resolved[] {
    const found: Resolved[] = [];
    for (const link of this.raw.get(from) ?? []) {
      const r = this.wiki.resolveLink(link.href, from);
      const target = r.kind === 'internal' ? this.wiki.rel(r.target) : null;
      // A page linking to itself is not a backlink.
      if (target !== null && target !== from) found.push({ target, link });
    }
    return found;
  }

  private update(from: string): void {
    const resolved = this.resolve(from);
    place(this.links, from, resolved);
    if (this.next) place(this.next, from, resolved);
    this.onChange();
  }

  /** Add or replace a page's links. */
  setPage(rel: string, links: readonly RawLink[]): void {
    const before = this.raw.get(rel);
    if (before ? sameLinks(before, links) : links.length === 0) return;
    if (links.length > 0) this.raw.set(rel, links);
    else this.raw.delete(rel);
    this.update(rel);
  }

  removePage(rel: string): void {
    if (this.raw.delete(rel)) this.update(rel);
  }

  /** The wiki's files or link rules changed: resolve every link again. */
  async setWiki(wiki: WikiIndex): Promise<void> {
    this.wiki = wiki;
    const generation = ++this.generation;
    const next: Links = { out: new Map(), into: new Map() };
    this.next = next;
    let budget = BATCH_LINKS;
    for (const from of [...this.raw.keys()]) {
      place(next, from, this.resolve(from));
      budget -= this.raw.get(from)?.length ?? 0;
      if (budget > 0) continue;
      budget = BATCH_LINKS;
      await new Promise((resolve) => setImmediate(resolve));
      // A newer listing arrived while this one was being worked out.
      if (generation !== this.generation) return;
    }
    this.links = next;
    this.next = null;
    this.onChange();
  }

  /** The pages linking to `rel`, by path, each with its links in page order. */
  backlinks(rel: string): Backlink[] {
    return [...(this.links.into.get(rel) ?? [])]
      .sort((a, b) => (a < b ? -1 : 1))
      .map((from) => ({
        from,
        links: (this.links.out.get(from) ?? []).filter((r) => r.target === rel).map((r) => r.link),
      }));
  }

  /** Every linked pair of pages, once per direction. */
  *pairs(): Generator<readonly [from: string, to: string]> {
    for (const [from, resolved] of this.links.out) {
      for (const to of new Set(resolved.map((r) => r.target))) yield [from, to];
    }
  }
}
