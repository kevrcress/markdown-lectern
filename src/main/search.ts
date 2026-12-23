import MiniSearch from 'minisearch';
import { extractOutline, type DocumentOutline } from '@lectern/renderer-core/headings';
import { decodeAdoName, isFolderIndexName, stripMarkdownExt } from '@lectern/renderer-core/wiki';
import type { SearchResult } from '../shared/api';

/**
 * Quick-open search over one folder of Markdown pages.
 *
 * Ranking follows the design: case-insensitive substring matches first — page titles, then headings, then
 * body text — each with the match highlighted. When that finds fewer than {@link FILL_BELOW} results,
 * MiniSearch fuzzy and prefix matches fill the rest of the list underneath, without highlights.
 */

const FILL_BELOW = 8;
const MAX_RESULTS = 50;
const SNIPPET_BEFORE = 30;
const SNIPPET_AFTER = 70;

interface PageDoc {
  /** Root-relative path, the document id. */
  readonly id: string;
  readonly title: string;
  /** Where the page lives: its folder titles, or the wiki title for top-level pages. */
  readonly where: string;
  readonly headings: readonly { readonly text: string; readonly id: string }[];
  readonly text: string;
}

/** The path that names a page: a folder's README stands for the folder when README is the folder's page. */
function namingPath(rel: string, readmeAsPage: boolean): string {
  return readmeAsPage && rel.includes('/') && isFolderIndexName(rel) ? rel.slice(0, rel.lastIndexOf('/')) : rel;
}

function titleOf(rel: string): string {
  return decodeAdoName(stripMarkdownExt(rel.slice(rel.lastIndexOf('/') + 1)));
}

function whereOf(rel: string, wikiTitle: string): string {
  const parts = rel
    .split('/')
    .slice(0, -1)
    .map((s) => decodeAdoName(s));
  return parts.length > 0 ? parts.join(' / ') : wikiTitle;
}

/** Rank substring hits: a match at the start beats one in the middle; shorter strings beat longer. */
function score(text: string, at: number): number {
  return (at === 0 ? 0 : 1000) + text.length;
}

function snippet(text: string, at: number, len: number): { text: string; hit: [number, number] } {
  let start = Math.max(0, at - SNIPPET_BEFORE);
  if (start > 0) {
    const space = text.indexOf(' ', start);
    if (space !== -1 && space < at) start = space + 1;
  }
  let end = Math.min(text.length, at + len + SNIPPET_AFTER);
  if (end < text.length) {
    const space = text.lastIndexOf(' ', end);
    if (space > at + len) end = space;
  }
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return { text: prefix + text.slice(start, end) + suffix, hit: [prefix.length + at - start, len] };
}

export class WikiSearch {
  private readonly docs = new Map<string, PageDoc>();
  private readonly mini = new MiniSearch<PageDoc>({
    fields: ['title', 'headingText', 'text'],
    storeFields: [],
    extractField: (doc, field) => {
      switch (field) {
        case 'id':
          return doc.id;
        case 'title':
          return doc.title;
        case 'headingText':
          return doc.headings.map((h) => h.text).join(' ');
        case 'text':
          return doc.text;
        default:
          return '';
      }
    },
    searchOptions: { boost: { title: 3, headingText: 2 }, prefix: true, fuzzy: 0.2 },
  });

  /**
   * @param root   Absolute wiki root, forward slashes; result paths are joined to it.
   * @param title  The wiki's display name.
   */
  constructor(
    private readonly root: string,
    private readonly title: string,
    private readmeAsPage = false,
  ) {}

  /** Follow the "Use README as Folder Page" setting: a folder's README is titled by its folder, or as itself. */
  setReadmeAsPage(on: boolean): void {
    if (on === this.readmeAsPage) return;
    this.readmeAsPage = on;
    for (const doc of [...this.docs.values()]) {
      const named = namingPath(doc.id, on);
      const next: PageDoc = { ...doc, title: titleOf(named), where: whereOf(named, this.title) };
      this.mini.discard(doc.id);
      this.docs.set(doc.id, next);
      this.mini.add(next);
    }
  }

  get size(): number {
    return this.docs.size;
  }

  /** Add or replace a page from its Markdown source. Returns what was parsed, for the link index. */
  upsert(rel: string, markdown: string): DocumentOutline {
    const outline = extractOutline(markdown);
    const named = namingPath(rel, this.readmeAsPage);
    const doc: PageDoc = {
      id: rel,
      title: titleOf(named),
      where: whereOf(named, this.title),
      headings: outline.headings.map((h) => ({ text: h.text, id: h.id })),
      text: outline.text,
    };
    if (this.docs.has(rel)) this.mini.discard(rel);
    this.docs.set(rel, doc);
    this.mini.add(doc);
    return outline;
  }

  remove(rel: string): void {
    if (!this.docs.has(rel)) return;
    this.mini.discard(rel);
    this.docs.delete(rel);
  }

  has(rel: string): boolean {
    return this.docs.has(rel);
  }

  private abs(rel: string): string {
    return `${this.root.replace(/\/$/, '')}/${rel}`;
  }

  query(raw: string): SearchResult[] {
    const q = raw.trim();
    if (q === '') return [];
    const ql = q.toLowerCase();
    const pages: (SearchResult & { s: number })[] = [];
    const headings: (SearchResult & { s: number })[] = [];
    const texts: (SearchResult & { s: number })[] = [];

    for (const doc of this.docs.values()) {
      const path = this.abs(doc.id);
      const t = doc.title.toLowerCase().indexOf(ql);
      if (t !== -1) {
        pages.push({
          kind: 'page',
          path,
          title: doc.title,
          text: doc.title,
          where: doc.where,
          hit: [t, q.length],
          s: score(doc.title, t),
        });
      }
      for (const h of doc.headings) {
        const at = h.text.toLowerCase().indexOf(ql);
        if (at !== -1) {
          headings.push({
            kind: 'heading',
            path,
            title: doc.title,
            text: h.text,
            anchor: h.id,
            where: doc.title,
            hit: [at, q.length],
            s: score(h.text, at),
          });
        }
      }
      const at = doc.text.toLowerCase().indexOf(ql);
      if (at !== -1) {
        const sn = snippet(doc.text, at, q.length);
        texts.push({ kind: 'text', path, title: doc.title, text: sn.text, where: doc.title, hit: sn.hit, s: at });
      }
    }

    const byScore = (a: { s: number; text: string }, b: { s: number; text: string }): number =>
      a.s - b.s || a.text.localeCompare(b.text);
    const strip = ({ s: _s, ...r }: SearchResult & { s: number }): SearchResult => r;
    const results: SearchResult[] = [...pages.sort(byScore), ...headings.sort(byScore), ...texts.sort(byScore)].map(
      strip,
    );

    if (results.length < FILL_BELOW) {
      const seen = new Set(results.filter((r) => r.kind === 'page').map((r) => r.path));
      for (const hit of this.mini.search(q)) {
        const doc = this.docs.get(String(hit.id));
        if (!doc) continue;
        const path = this.abs(doc.id);
        if (seen.has(path)) continue;
        seen.add(path);
        results.push({ kind: 'page', path, title: doc.title, text: doc.title, where: doc.where, fuzzy: true });
        if (results.length >= FILL_BELOW * 2) break;
      }
    }
    return results.slice(0, MAX_RESULTS);
  }
}
