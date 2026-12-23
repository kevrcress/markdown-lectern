import { slugify } from '@lectern/renderer-core';
import type { WikiIndex } from '@lectern/renderer-core/wiki';
import type { SearchResult } from '../shared/api';

/**
 * Links to one section of a page, as Markdown: **Copy Link to Section** writes them and Quick Open reads them
 * back. A link never holds a path outside the wiki, and one that is pasted reaches only the wiki's listed pages.
 */

const MAX_LINK = 8192;

/**
 * Percent-encode what would end or change a Markdown link's address; other letters stay readable. An escape
 * already in a file name stays too: Azure DevOps names files that way (`A%2DB.md` is the page "A-B").
 */
function encodeAddress(path: string): string {
  return path.replace(/["#()<>?\\\s\p{Cc}]|%(?![\da-f]{2})/giu, (c) =>
    c === '(' ? '%28' : c === ')' ? '%29' : encodeURIComponent(c),
  );
}

/** Escape text so Markdown shows it as it is. An underscore inside a word needs nothing. */
function escapeText(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*[\]<~$]|&(?=#?\w+;)|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\$&');
}

export interface SectionLinkSource {
  /** The page's path from the wiki's top folder; for a single file, its name. */
  readonly path: string;
  /** The page's title in its wiki, or null for a single file. */
  readonly title: string | null;
  readonly heading: { readonly id: string; readonly text: string };
}

/** `[Page › Heading](/folder/Page.md#heading)`, or `[Heading](File.md#heading)` for a single file. */
export function sectionLink({ path, title, heading }: SectionLinkSource): string {
  const text = title === null || title === heading.text ? heading.text : `${title} › ${heading.text}`;
  const address = `${title === null ? '' : '/'}${encodeAddress(path)}#${encodeAddress(heading.id)}`;
  return `[${escapeText(text)}](${address})`;
}

export interface LinkQuery {
  readonly href: string;
  /** The link's words, or null when only an address was typed. */
  readonly label: string | null;
}

/** A Markdown link, or an address such as `/folder/Page.md#heading`, typed or pasted as a query. */
export function parseLinkQuery(query: string): LinkQuery | null {
  const q = query.trim();
  if (q.length > MAX_LINK) return null;
  const md = /^\[((?:\\.|[^\\\]])*)\]\((?:<([^<>]*)>|([^\s()]*))\)$/.exec(q);
  if (md) return { href: md[2] ?? md[3] ?? '', label: (md[1] ?? '').replace(/\\([!-/:-@[-`{-~])/g, '$1') };
  // Without a leading slash or a heading, a file name is an ordinary search.
  const address =
    /^[^\s#][^#]*\.(?:md|markdown|mdown|mkd)(?:#\S*)?$/i.test(q) && (q.startsWith('/') || q.includes('#'));
  return address ? { href: q.replace(/ /g, '%20'), label: null } : null;
}

export interface LinkMatch {
  /** The page the link leads to; null when it is a link to a page that is not here. */
  readonly result: SearchResult | null;
  /** The query is a link and nothing else, so there is nothing to search for. */
  readonly only: boolean;
}

/** The heading's words, when the link's own words show them (after "Page › "); otherwise its id. */
function headingText(label: string | null, anchor: string): string {
  const words = label?.split(' › ') ?? [];
  // Headings with the same words get -1, -2… after the first.
  const ids = [anchor, anchor.replace(/-\d+$/, '')];
  for (const i of words.keys()) {
    const text = words.slice(i).join(' › ').trim();
    if (text !== '' && ids.includes(slugify(text))) return text;
  }
  return anchor;
}

/** Look a pasted link up in the open wiki. Null when the query is not a link to a page. */
export function matchLink(query: string, index: WikiIndex, titleOf: (absPath: string) => string): LinkMatch | null {
  const link = parseLinkQuery(query);
  if (!link) return null;
  // From the top folder, where Copy Link to Section writes its links from.
  const found = index.resolveLink(link.href, '');
  const only = link.label !== null;
  if (found.kind === 'broken') return only ? { result: null, only } : null;
  if (found.kind !== 'internal') return null;
  const title = titleOf(found.target);
  const where = index.rel(found.target) ?? '';
  const { anchor } = found;
  const result: SearchResult = anchor
    ? { kind: 'heading', path: found.target, title, text: headingText(link.label, anchor), anchor, where }
    : { kind: 'page', path: found.target, title, text: title, where };
  return { result, only };
}

/** The same for a file opened on its own: only a link to that file leads anywhere. */
export function matchFileLink(query: string, filePath: string | null): LinkMatch | null {
  const link = parseLinkQuery(query);
  if (!link || /^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(link.href)) return null;
  const only = link.label !== null;
  const name = filePath?.slice(filePath.lastIndexOf('/') + 1);
  const at = link.href.indexOf('#');
  const anchor = at < 0 ? '' : decode(link.href.slice(at + 1));
  const file = at < 0 ? link.href : link.href.slice(0, at);
  if (!filePath || !name || (file !== name && decode(file) !== name)) {
    return only ? { result: null, only } : null;
  }
  const result: SearchResult = anchor
    ? { kind: 'heading', path: filePath, title: name, text: headingText(link.label, anchor), anchor, where: name }
    : { kind: 'page', path: filePath, title: name, text: name, where: '' };
  return { result, only };
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
