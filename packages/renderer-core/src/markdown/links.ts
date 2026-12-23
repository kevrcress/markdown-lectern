import type { Token } from 'markdown-it';

/** A link as written in a document, with the text around it. Nothing is resolved. */
export interface RawLink {
  readonly href: string;
  /** The link's own text; empty for a link around an image. */
  readonly text: string;
  /** Text of the same block before and after the link, cut at a word with `…`. */
  readonly before: string;
  readonly after: string;
}

export interface DocumentLinks {
  readonly links: readonly RawLink[];
  /** `src` of every image, as written. */
  readonly images: readonly string[];
}

/** Characters of context kept on each side of a link. */
const CONTEXT = 70;
/** Links kept per document: enough for any real page, and a bound on a hostile one. */
const MAX_LINKS = 5000;

/** Links to other places on the web, and to this page, are not links within a wiki. */
const ELSEWHERE = /^\s*(?:#|\/\/|[a-z][a-z0-9+.-]*:|$)/i;

// `<` ends an unquoted run in both patterns, so text full of stray `<` is still scanned once.
const TAG = /<(\/?)(a|img)\b((?:"[^"]*"|'[^']*'|[^<>"'])*)>/gi;
const ANY_TAG = /<[^<>]*>/g;

function attribute(attrs: string, name: string): string | null {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(attrs);
  const value = m?.[1] ?? m?.[2] ?? m?.[3];
  return value === undefined ? null : value.replace(/&amp;/g, '&');
}

function attrOf(token: Token, name: string): string | null {
  const value = token.attrGet(name);
  return value === null ? null : String(value);
}

function squash(text: string): string {
  return text.replace(/\s+/g, ' ');
}

/** Collects the links of one block of text, then cuts out the text around each. */
class Block {
  private text = '';
  private open: { href: string; start: number } | null = null;
  private readonly found: { href: string; start: number; end: number }[] = [];

  constructor(private readonly images: string[]) {}

  add(text: string): void {
    this.text += text;
  }

  start(href: string | null): void {
    this.end();
    if (href !== null && !ELSEWHERE.test(href)) this.open = { href, start: this.text.length };
  }

  end(): void {
    if (this.open) this.found.push({ ...this.open, end: this.text.length });
    this.open = null;
  }

  image(src: string | null): void {
    if (src && this.images.length < MAX_LINKS) this.images.push(src);
  }

  /** Raw HTML: its `<a>` and `<img>` tags count, and what is between tags is text. */
  html(source: string): void {
    let at = 0;
    for (const m of source.matchAll(TAG)) {
      this.add(source.slice(at, m.index).replace(ANY_TAG, ' '));
      at = m.index + m[0].length;
      const attrs = m[3] ?? '';
      if (m[2]?.toLowerCase() === 'img') this.image(attribute(attrs, 'src'));
      else if (m[1]) this.end();
      else this.start(attribute(attrs, 'href'));
    }
    this.add(source.slice(at).replace(ANY_TAG, ' '));
  }

  finish(into: RawLink[]): void {
    this.end();
    for (const l of this.found) {
      if (into.length >= MAX_LINKS) return;
      into.push({
        href: l.href,
        text: squash(this.text.slice(l.start, l.end)).trim(),
        before: before(this.text, l.start),
        after: after(this.text, l.end),
      });
    }
  }
}

function before(text: string, end: number): string {
  // Look at a little more than is kept, so runs of spaces do not eat the context.
  const from = Math.max(0, end - CONTEXT * 2);
  const all = squash(text.slice(from, end)).trimStart();
  if (from === 0 && all.length <= CONTEXT) return all;
  const cut = all.slice(-CONTEXT);
  const space = cut.indexOf(' ');
  return `…${space === -1 || space > CONTEXT / 2 ? cut : cut.slice(space + 1)}`;
}

function after(text: string, start: number): string {
  const to = Math.min(text.length, start + CONTEXT * 2);
  const all = squash(text.slice(start, to)).trimEnd();
  if (to === text.length && all.length <= CONTEXT) return all;
  const cut = all.slice(0, CONTEXT);
  const space = cut.lastIndexOf(' ');
  return `${space === -1 || space < CONTEXT / 2 ? cut : cut.slice(0, space)}…`;
}

/** Every link and image in a parsed document that could point at a file: Markdown, `[[wiki]]` and raw HTML. */
export function collectLinks(tokens: readonly Token[]): DocumentLinks {
  const links: RawLink[] = [];
  const images: string[] = [];
  for (const t of tokens) {
    if (t.type === 'html_block') {
      const block = new Block(images);
      block.html(t.content);
      block.finish(links);
      continue;
    }
    if (t.type !== 'inline') continue;
    const block = new Block(images);
    for (const c of t.children ?? []) {
      switch (c.type) {
        case 'link_open':
          block.start(attrOf(c, 'href'));
          break;
        case 'link_close':
          block.end();
          break;
        case 'image':
          block.image(attrOf(c, 'src'));
          break;
        case 'html_inline':
          block.html(c.content);
          break;
        case 'softbreak':
        case 'hardbreak':
          block.add(' ');
          break;
        case 'text':
        case 'code_inline':
        case 'math_inline':
          block.add(c.content);
          break;
      }
    }
    block.finish(links);
  }
  return { links, images };
}
