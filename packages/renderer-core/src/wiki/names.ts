import { safeDecode } from '../path';

/** The Markdown file extensions the app opens, everywhere: dialogs, wiki tree, links and search. */
export const MARKDOWN_FILE = /\.(md|markdown|mdown|mkd)$/i;
const MD_EXT = MARKDOWN_FILE;

export function isMarkdownFile(name: string): boolean {
  return MD_EXT.test(name);
}

const GITHUB_WIKI_CHROME = /^_(sidebar|footer|header)\.(md|markdown|mdown|mkd)$/i;

/**
 * A GitHub wiki's page chrome (`_Sidebar.md`, `_Footer.md`, `_Header.md`), which GitHub draws around
 * every page rather than listing as a page. Takes a file name or a relative path.
 */
export function isGitHubWikiChrome(path: string): boolean {
  return GITHUB_WIKI_CHROME.test(path.slice(path.lastIndexOf('/') + 1));
}

const FOLDER_INDEX = /^(readme|index)$/i;

/** A folder's index page by name: `README.md`, `index.md` (any case, any Markdown extension). Takes a name or path. */
export function isFolderIndexName(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return isMarkdownFile(name) && FOLDER_INDEX.test(stripMarkdownExt(name));
}

/** The folder index page to use among a folder's files: README before index, or null. */
export function pickFolderIndex(files: readonly string[]): string | null {
  const candidates = files.filter(isFolderIndexName);
  const readme = candidates.find((f) => /^readme\./i.test(f.slice(f.lastIndexOf('/') + 1)));
  return readme ?? candidates[0] ?? null;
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
