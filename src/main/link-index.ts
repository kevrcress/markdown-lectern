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

/** A link or image on a page that leads nowhere. */
export interface Problem {
  readonly kind: 'link' | 'image';
  /** The link's `href` as written, or the image's path as the page shows it: enough to find it on the page. */
  readonly ref: string;
  /** Where it points, for people. */
  readonly target: string;
  /** The link's text and the words around it; empty for an image. */
  readonly text: string;
  readonly before: string;
  readonly after: string;
}

interface Links {
  readonly out: Map<string, readonly Resolved[]>;
  /** Page → the pages linking to it. */
  readonly into: Map<string, Set<string>>;
  /** Page → its links and images that lead nowhere, for pages that have any. */
  readonly broken: Map<string, readonly Problem[]>;
}

/** What a page points at, as written. */
interface Raw {
  readonly links: readonly RawLink[];
  readonly images: readonly string[];
}

interface Found {
  readonly resolved: readonly Resolved[];
  readonly broken: readonly Problem[];
}

export interface Backlink {
  /** Root-relative path of the linking page. */
  readonly from: string;
  readonly links: readonly RawLink[];
}

/** Links resolved between two turns of the event loop. */
const BATCH_LINKS = 1500;

function noLinks(): Links {
  return { out: new Map(), into: new Map(), broken: new Map() };
}

function place(links: Links, from: string, { resolved, broken }: Found): void {
  if (broken.length > 0) links.broken.set(from, broken);
  else links.broken.delete(from);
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

function same(x: Raw, y: Raw): boolean {
  const [a, b] = [x.links, y.links];
  return (
    x.images.length === y.images.length &&
    x.images.every((src, i) => src === y.images[i]) &&
    a.length === b.length &&
    a.every((x, i) => {
      const y = b[i];
      return y && x.href === y.href && x.text === y.text && x.before === y.before && x.after === y.after;
    })
  );
}

export class LinkIndex {
  private readonly raw = new Map<string, Raw>();
  private links: Links = noLinks();
  /** The answers being worked out for a new listing. */
  private next: Links | null = null;
  private generation = 0;

  /** @param onChange  Called when the answers change; may be called often. */
  constructor(
    private wiki: WikiIndex,
    private readonly onChange: () => void,
  ) {}

  private resolve(from: string): Found {
    const resolved: Resolved[] = [];
    const broken: Problem[] = [];
    const raw = this.raw.get(from);
    for (const link of raw?.links ?? []) {
      const r = this.wiki.resolveLink(link.href, from);
      if (r.kind === 'broken') {
        const { href, text, before, after } = link;
        broken.push({ kind: 'link', ref: href, target: r.target, text, before, after });
      }
      const target = r.kind === 'internal' ? this.wiki.rel(r.target) : null;
      // A page linking to itself is not a backlink.
      if (target !== null && target !== from) resolved.push({ target, link });
    }
    for (const src of raw?.images ?? []) {
      const r = this.wiki.resolveImage(src, from, (p) => p);
      if (r.kind !== 'missing') continue;
      broken.push({ kind: 'image', ref: r.path, target: r.path, text: '', before: '', after: '' });
    }
    return { resolved, broken };
  }

  private update(from: string): void {
    const found = this.resolve(from);
    place(this.links, from, found);
    if (this.next) place(this.next, from, found);
    this.onChange();
  }

  /** Add or replace a page's links and images. */
  setPage(rel: string, links: readonly RawLink[], images: readonly string[] = []): void {
    const now: Raw = { links, images };
    const none = links.length === 0 && images.length === 0;
    const before = this.raw.get(rel);
    if (before ? same(before, now) : none) return;
    if (none) this.raw.delete(rel);
    else this.raw.set(rel, now);
    this.update(rel);
  }

  removePage(rel: string): void {
    if (this.raw.delete(rel)) this.update(rel);
  }

  /** The wiki's files or link rules changed: resolve every link again. */
  async setWiki(wiki: WikiIndex): Promise<void> {
    this.wiki = wiki;
    const generation = ++this.generation;
    const next = noLinks();
    this.next = next;
    let budget = BATCH_LINKS;
    for (const from of [...this.raw.keys()]) {
      place(next, from, this.resolve(from));
      const raw = this.raw.get(from);
      budget -= (raw?.links.length ?? 0) + (raw?.images.length ?? 0);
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

  /** Whether any other page links to `rel`. */
  isLinked(rel: string): boolean {
    return (this.links.into.get(rel)?.size ?? 0) > 0;
  }

  /** The links and images on `rel` that lead nowhere, links first, in page order. */
  problems(rel: string): readonly Problem[] {
    return this.links.broken.get(rel) ?? [];
  }

  /** Every linked pair of pages, once per direction. */
  *pairs(): Generator<readonly [from: string, to: string]> {
    for (const [from, resolved] of this.links.out) {
      for (const to of new Set(resolved.map((r) => r.target))) yield [from, to];
    }
  }
}
