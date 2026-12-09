import { safeDecode } from '../path';

/** The Markdown file extensions the app opens, everywhere: dialogs, wiki tree, links and search. */
export const MARKDOWN_FILE = /\.(md|markdown|mdown|mkd)$/i;
const MD_EXT = MARKDOWN_FILE;

export function isMarkdownFile(name: string): boolean {
  return MD_EXT.test(name);
}

/** File name without a Markdown extension. */
export function stripMarkdownExt(name: string): string {
  return name.replace(MD_EXT, '');
}

/**
 * Azure DevOps page name from a file or folder name: hyphens are spaces, and `%XX` escapes
 * (`%2D` for a literal hyphen, `%3A` for a colon…) are decoded afterwards.
 *
 * `Getting-Started%2Dv2.md` → `Getting Started-v2`
 *
 * A name that already contains spaces (`On-call handbook`, or `On-call%20handbook` in a link) was written
 * as a title, not an Azure DevOps file name, so its hyphens are kept.
 */
export function decodeAdoName(name: string): string {
  const stem = stripMarkdownExt(name);
  const decoded = safeDecode(stem);
  if (decoded.includes(' ')) return decoded;
  return safeDecode(stem.replace(/-/g, ' '));
}

/** Inverse of {@link decodeAdoName}, for building links: spaces become hyphens, hyphens and reserved characters are escaped. */
export function encodeAdoName(title: string): string {
  return title
    .split(' ')
    .map((part) => encodeURIComponent(part).replace(/-/g, '%2D'))
    .join('-');
}

/** Case-insensitive lookup key for a wiki-relative path: each segment decoded as a page title. */
export function pageKey(relPath: string): string {
  return relPath
    .split('/')
    .filter((s) => s !== '')
    .map((s) => decodeAdoName(s).toLowerCase())
    .join('/');
}

/** Display name for a wiki root folder: `platform-docs.wiki` → `platform docs`. */
export function wikiTitle(folderName: string): string {
  return decodeAdoName(folderName.replace(/\.wiki$/i, '')) || folderName;
}

/** Parse a `.order` file: one page name per line, blank lines and surrounding whitespace ignored. */
export function parseOrder(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'));
}
