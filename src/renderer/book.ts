import type { WikiNode } from '@lectern/renderer-core/wiki';

/**
 * "Export as PDF" for a whole folder or wiki: every page under it, in tree order, assembled into one document
 * (a title block, a contents list, then each page on a new sheet) that the print stylesheet then prints.
 * Pure DOM work on already rendered and sanitized page HTML, so it can be tested without the app.
 */

/** The most pages one export takes; a bigger folder asks the reader to export part of it. */
export const MAX_BOOK_PAGES = 400;

/** One entry of an export: a page, or a folder without a page of its own (its title only). */
export interface BookEntry {
  readonly title: string;
  /** Root-relative page path, or null for a folder without a page. */
  readonly page: string | null;
  /** Heading level of the entry's title: 1 at the top of the export, one more per folder below it, at most 3. */
  readonly level: number;
  /** Starts on a new sheet. False when it follows straight on from its folder's title. */
  readonly newSheet: boolean;
}

/** Flatten tree nodes (the export's top level) into entries, depth-first, as the sidebar lists them. */
export function bookEntries(nodes: readonly WikiNode[]): BookEntry[] {
  const out: BookEntry[] = [];
  const walk = (list: readonly WikiNode[], depth: number): void => {
    for (const n of list) {
      const prev = out.at(-1);
      out.push({
        title: n.title,
        page: n.page ?? null,
        level: Math.min(depth + 1, 3),
        newSheet: !(prev && prev.page === null && prev.level === Math.min(depth, 3)),
      });
      walk(n.children, depth + 1);
    }
  };
  walk(nodes, 0);
  return out;
}

/** The first node, depth-first, that `match` accepts. */
export function findNode(nodes: readonly WikiNode[], match: (n: WikiNode) => boolean): WikiNode | null {
  for (const n of nodes) {
    if (match(n)) return n;
    const sub = findNode(n.children, match);
    if (sub) return sub;
  }
  return null;
}

/** Each page's rendered HTML, loaded one at a time in order; pages that fail to load are left out. */
export async function loadBookPages(
  pages: readonly string[],
  load: (rel: string) => Promise<string | null>,
): Promise<Map<string, string>> {
  const html = new Map<string, string>();
  for (const rel of pages) {
    const page = await load(rel);
    if (page !== null) html.set(rel, page);
  }
  return html;
}

export interface BookInput {
  readonly title: string;
  /** Shown under the title, for example the wiki a folder belongs to. */
  readonly subtitle?: string;
  /** Shown under that, for example today's date. */
  readonly note?: string;
  readonly entries: readonly BookEntry[];
  /** Rendered HTML by root-relative page path. A page missing here prints a short notice instead. */
  readonly html: ReadonlyMap<string, string>;
  /** Absolute path of a root-relative page path, to match links' `data-target`. */
  readonly abs: (rel: string) => string;
}

const HEADING = /^H([1-6])$/;

/** Replace `el` with an element of another tag, keeping its attributes and children. */
function retag(el: Element, tag: string): Element {
  if (el.tagName.toLowerCase() === tag) return el;
  const next = el.ownerDocument.createElement(tag);
  for (const a of Array.from(el.attributes)) next.setAttribute(a.name, a.value);
  next.append(...Array.from(el.childNodes));
  el.replaceWith(next);
  return next;
}

/**
 * Build the combined document. Each entry becomes a `section#book-N`; ids inside page N get a `bN-` prefix so
 * they stay unique, and in-page anchors follow them. Links to pages in the export point at their section (or
 * the heading inside it); links to pages left out lose their link, as there is nowhere in the PDF to go.
 * Headings shift so a page's title sits at its entry's level and its own headings nest under it: a page that
 * starts with an `h1` keeps that as its title, others get the tree title.
 */
export function assembleBook(doc: Document, input: BookInput): HTMLElement {
  const root = doc.createElement('div');
  root.className = 'doc book';

  const cover = doc.createElement('header');
  cover.className = 'book-cover';
  for (const [cls, text] of [
    ['book-title', input.title],
    ['book-sub', input.subtitle ?? ''],
    ['book-note', input.note ?? ''],
  ] as const) {
    if (!text) continue;
    const div = doc.createElement('div');
    div.className = cls;
    div.textContent = text;
    cover.append(div);
  }
  root.append(cover);

  const index = new Map<string, number>();
  input.entries.forEach((e, i) => {
    if (e.page !== null) index.set(input.abs(e.page), i);
  });

  const toc = doc.createElement('nav');
  toc.className = 'book-toc';
  toc.setAttribute('aria-label', 'Contents');
  const tocHead = doc.createElement('div');
  tocHead.className = 'book-toc-h';
  tocHead.textContent = 'Contents';
  const list = doc.createElement('ol');
  input.entries.forEach((e, i) => {
    const li = doc.createElement('li');
    li.className = `l${e.level}`;
    const a = doc.createElement('a');
    a.setAttribute('href', `#book-${i}`);
    a.textContent = e.title;
    li.append(a);
    list.append(li);
  });
  toc.append(tocHead, list);
  root.append(toc);

  input.entries.forEach((entry, i) => {
    const section = doc.createElement('section');
    section.id = `book-${i}`;
    section.className = entry.newSheet ? 'book-section sheet' : 'book-section';
    const html = entry.page === null ? null : input.html.get(entry.page);
    const body = doc.createElement('div');
    if (entry.page !== null && html === undefined) {
      const p = doc.createElement('p');
      p.className = 'book-missing';
      p.textContent = 'This page could not be read.';
      body.append(p);
    } else if (html) {
      body.innerHTML = html;
    }

    const prefix = `b${i}-`;
    for (const el of Array.from(body.querySelectorAll('[id]'))) el.id = prefix + el.id;
    for (const a of Array.from(body.querySelectorAll('a[href^="#"]'))) {
      const target = a.getAttribute('href')?.slice(1) ?? '';
      if (target) a.setAttribute('href', `#${prefix}${target}`);
    }
    for (const a of Array.from(body.querySelectorAll<HTMLElement>('a[data-link="internal"], a[data-link="broken"]'))) {
      const j = a.dataset['link'] === 'internal' ? index.get(a.dataset['target'] ?? '') : undefined;
      if (j === undefined) {
        a.removeAttribute('href');
        a.classList.add('book-outside');
      } else {
        const anchor = a.dataset['anchor'];
        a.setAttribute('href', anchor ? `#b${j}-${anchor}` : `#book-${j}`);
      }
    }

    const shift = entry.level - 1;
    const first = body.firstElementChild;
    const ownTitle = first?.tagName === 'H1' ? first : null;
    for (const h of Array.from(body.querySelectorAll('h1, h2, h3, h4, h5, h6'))) {
      const n = Number(HEADING.exec(h.tagName)?.[1] ?? 6);
      retag(h, `h${Math.min(6, n + shift)}`);
    }
    if (!ownTitle) {
      const h = doc.createElement(`h${entry.level}`);
      h.className = 'book-page-title';
      h.textContent = entry.title;
      body.prepend(h);
    }
    section.append(...Array.from(body.childNodes));
    root.append(section);
  });
  return root;
}
