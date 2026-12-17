import type { MarkdownIt, StateInline } from 'markdown-it';
import { slug } from 'github-slugger';

/** File types a `[[...]]` link embeds as an image rather than linking to. */
const IMAGE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
const TOC = /^_toc_$/i;

/** A page or file name as a link href: each path segment percent-encoded, `#heading` slugged as GitHub does. */
function wikiHref(target: string): string {
  const hash = target.indexOf('#');
  const page = (hash === -1 ? target : target.slice(0, hash)).trim();
  const heading = hash === -1 ? '' : target.slice(hash + 1).trim();
  const path = page
    .split('/')
    .map((s) => encodeURIComponent(s))
    .join('/');
  return heading ? `${path}#${encodeURIComponent(slug(heading))}` : path;
}

/**
 * GitHub (gollum) wiki links: `[[Page Name]]`, `[[Link text|Page Name]]`, `[[Page Name#Heading]]`,
 * `[[Text|https://…]]`, and `[[image.png]]` / `[[Alt text|images/logo.png]]` image embeds. They become ordinary
 * links and images, so the host's resolver decides where they lead (a GitHub wiki resolves bare page names
 * anywhere in the wiki).
 * `[[_TOC_]]` (Azure DevOps) is left alone for the structure plugin.
 */
export function wikiLinksPlugin(md: MarkdownIt): void {
  md.inline.ruler.before('link', 'wikilink', (state: StateInline, silent: boolean) => {
    const { src, pos } = state;
    if (src.charCodeAt(pos) !== 0x5b /* [ */ || src.charCodeAt(pos + 1) !== 0x5b) return false;
    const end = src.indexOf(']]', pos + 2);
    if (end === -1) return false;
    // `[[1]](https://…)` and `[[x]][ref]` are ordinary links whose text has brackets in it.
    const next = src.charCodeAt(end + 2);
    if (next === 0x28 /* ( */ || next === 0x5b /* [ */) return false;
    const inner = src.slice(pos + 2, end);
    if (inner.trim() === '' || /[[\]\n]/.test(inner) || TOC.test(inner.trim())) return false;
    const bar = inner.indexOf('|');
    const text = bar === -1 ? null : inner.slice(0, bar).trim();
    const target = (bar === -1 ? inner : inner.slice(bar + 1)).trim();
    if (target === '') return false;
    // `[[Text|https://…]]`: the URL as written; the host's resolver decides what a scheme may do.
    const url = /^[a-z][a-z0-9+.-]*:/i.test(target);

    if (!silent) {
      if (!url && IMAGE.test(target.split('#')[0] ?? '')) {
        const img = state.push('image', 'img', 0);
        const alt = text ?? '';
        img.attrs = [
          ['src', wikiHref(target)],
          ['alt', alt],
        ];
        const child = new state.Token('text', '', 0);
        child.content = alt;
        img.children = alt ? [child] : [];
        img.content = alt;
      } else {
        const open = state.push('link_open', 'a', 1);
        const href = url
          ? target
          : target.startsWith('#')
            ? `#${encodeURIComponent(slug(target.slice(1)))}`
            : wikiHref(target);
        open.attrs = [['href', href]];
        open.markup = 'wikilink';
        const label = state.push('text', '', 0);
        label.content = text ?? target;
        state.push('link_close', 'a', -1).markup = 'wikilink';
      }
    }
    state.pos = end + 2;
    return true;
  });
}
