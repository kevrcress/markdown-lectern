import { isGitHubWikiChrome, isMarkdownFile, stripMarkdownExt } from './names';

/**
 * GitHub wikis (a clone of `https://github.com/OWNER/REPO.wiki.git`): a flat namespace of pages with `Home.md`
 * as the front page and `_Sidebar.md` / `_Footer.md` drawn around every page.
 */

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** A root-level `Home` page (`Home.md`, `home.markdown`…). */
export function isHomePage(rel: string): boolean {
  return !rel.includes('/') && isMarkdownFile(rel) && stripMarkdownExt(rel).toLowerCase() === 'home';
}

/**
 * Whether a folder listing (relative file paths) looks like a GitHub wiki: a root `Home` page or root
 * `_Sidebar` / `_Footer`, and no root `.order` (an Azure DevOps wiki, which wins when both apply).
 */
export function isGitHubWiki(files: Iterable<string>): boolean {
  let marker = false;
  for (const f of files) {
    if (f === '.order') return false;
    if (!f.includes('/') && (isHomePage(f) || isGitHubWikiChrome(f))) marker = true;
  }
  return marker;
}

/** The root-level `_Sidebar` or `_Footer` page of a GitHub wiki, if there is one. */
export function gitHubWikiChromeFile(files: Iterable<string>, which: 'sidebar' | 'footer'): string | null {
  const want = `_${which}`;
  for (const f of files) {
    if (!f.includes('/') && isGitHubWikiChrome(f) && stripMarkdownExt(nameOf(f)).toLowerCase() === want) return f;
  }
  return null;
}
