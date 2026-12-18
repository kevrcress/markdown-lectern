import { dirname, join, normalize, safeDecode, schemeOf, splitHref } from '../path';
import { defaultResolveLink } from '../resolve';
import type { ImageResolution, LinkResolution } from '../types';
import { isGitHubWiki } from './github';
import { decodeAdoName, isFolderIndexName, isMarkdownFile, pageKey, stripMarkdownExt } from './names';

export interface WikiIndexOptions {
  /** Treat the folder as a GitHub wiki. Detected from the files when left out ({@link isGitHubWiki}). */
  readonly github?: boolean;
  /** A folder's `README.md` / `index.md` is the folder's page: `folder/` links reach it, crumbs leave it out. */
  readonly readmeAsPage?: boolean;
}

/**
 * Resolves links and images inside a folder of Markdown files (an Azure DevOps wiki or any docs folder).
 *
 * `files` lists every file under the root, relative and with forward slashes. Link targets in results are
 * absolute (root-joined) so the host can open them directly.
 *
 * Page links match on the page *title*, the way Azure DevOps does: `/Runbooks/Deploying-a-service`,
 * `../Runbooks/Deploying a service.md` and `Deploying%2Da%2Dservice` style names all reach the right file,
 * with or without `.md`, URL-encoded or not, case-insensitively.
 *
 * In a GitHub wiki, page names are one namespace whatever folder a page sits in, so a bare page name
 * (`Getting-Started`, or `[[Getting Started]]`) that is not beside the linking page is looked up everywhere.
 */
export class WikiIndex {
  readonly root: string;
  /** The folder is a GitHub wiki: bare page names resolve anywhere in it. */
  readonly github: boolean;
  /** A folder's README (or index) is the folder's own page. */
  readonly readmeAsPage: boolean;
  private readonly files: Set<string>;
  private readonly filesLower = new Map<string, string>();
  private readonly pages = new Map<string, string>();
  /** Page by its own name, shallowest first, for GitHub wikis. */
  private readonly byName = new Map<string, string>();

  constructor(root: string, files: Iterable<string>, options: WikiIndexOptions = {}) {
    this.root = normalize(root).replace(/\/$/, '') || '/';
    this.files = new Set(files);
    this.github = options.github ?? isGitHubWiki(this.files);
    this.readmeAsPage = options.readmeAsPage === true;
    for (const f of this.files) {
      const lower = f.toLowerCase();
      if (!this.filesLower.has(lower)) this.filesLower.set(lower, f);
      if (isMarkdownFile(f)) {
        const key = pageKey(stripMarkdownExt(f));
        if (!this.pages.has(key)) this.pages.set(key, f);
      }
    }
    if (this.github) {
      const depth = (f: string): number => f.split('/').length;
      const pages = [...this.files].filter(isMarkdownFile).sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : 1));
      for (const f of pages) {
        const key = pageKey(stripMarkdownExt(f.slice(f.lastIndexOf('/') + 1)));
        if (!this.byName.has(key)) this.byName.set(key, f);
      }
    }
  }

  /** Absolute path of a root-relative path. */
  abs(rel: string): string {
    return join(this.root, rel);
  }

  /** Root-relative path of an absolute path inside the root, or null when it is outside. */
  rel(absPath: string): string | null {
    const p = normalize(absPath);
    if (p === this.root) return '';
    const prefix = this.root.endsWith('/') ? this.root : this.root + '/';
    return p.startsWith(prefix) ? p.slice(prefix.length) : null;
  }

  hasFile(rel: string): boolean {
    return this.files.has(rel);
  }

  /** Every listed file, root-relative. */
  listed(): IterableIterator<string> {
    return this.files.values();
  }

  /** Find the page a root-relative path names, by title. Returns the page file's relative path. */
  findPage(relNoExt: string): string | null {
    return this.pages.get(pageKey(relNoExt)) ?? null;
  }

  /** With README as folder page, the page a link to a folder (`guides/`, `guides`) reaches: its README or index. */
  private findFolderPage(rel: string): string | null {
    if (!this.readmeAsPage || rel === '') return null;
    return this.findPage(`${rel}/README`) ?? this.findPage(`${rel}/index`);
  }

  /** Whether a page is its folder's README (or index) standing in for the folder, with no `Folder.md` beside it. */
  isFolderPage(pageRel: string): boolean {
    if (!this.readmeAsPage || !pageRel.includes('/') || !isFolderIndexName(pageRel)) return false;
    return this.findPage(pageRel.slice(0, pageRel.lastIndexOf('/'))) === null;
  }

  /** In a GitHub wiki, the page a bare name (no folder) refers to, wherever it is. */
  private findByName(path: string): string | null {
    if (!this.github) return null;
    const name = path.replace(/^\.\//, '');
    if (name.includes('/')) return null;
    return this.byName.get(pageKey(stripMarkdownExt(name))) ?? null;
  }

  private findFile(rel: string): string | null {
    for (const candidate of [rel, safeDecode(rel)]) {
      if (this.files.has(candidate)) return candidate;
      const loose = this.filesLower.get(candidate.toLowerCase());
      if (loose !== undefined) return loose;
    }
    return null;
  }

  /** Turn an href into a root-relative path, or null when it climbs out of the root. */
  private target(path: string, fromRel: string): string | null {
    const joined = path.startsWith('/') ? normalize(path.slice(1)) : join(dirname(fromRel), path);
    if (joined === '..' || joined.startsWith('../')) return null;
    return joined;
  }

  /** Resolve a link found in the page at root-relative path `fromRel`. */
  resolveLink(href: string, fromRel: string): LinkResolution {
    const raw = href.trim();
    if (raw.startsWith('#') || raw.startsWith('//') || schemeOf(raw) !== null || raw === '') {
      return defaultResolveLink(raw, { filePath: this.abs(fromRel) });
    }
    const { path, hash } = splitHref(raw);
    const anchor = hash ? safeDecode(hash) : undefined;
    const withAnchor = <T extends object>(r: T): T & { anchor?: string } => (anchor ? { ...r, anchor } : r);
    if (path === '') return anchor ? { kind: 'anchor', anchor } : { kind: 'blocked', href };

    const rel = this.target(path.replace(/\/$/, ''), fromRel);
    if (rel === null) return withAnchor({ kind: 'broken' as const, target: path });

    const page = this.findPage(stripMarkdownExt(rel)) ?? this.findByName(path) ?? this.findFolderPage(rel);
    if (page !== null) return withAnchor({ kind: 'internal' as const, target: this.abs(page) });

    const file = isMarkdownFile(rel) ? null : this.findFile(rel);
    if (file !== null) return { kind: 'asset', target: this.abs(file) };

    const shown = isMarkdownFile(rel) || /\.[a-z0-9]{1,8}$/i.test(rel) ? rel : `${rel}.md`;
    return withAnchor({ kind: 'broken' as const, target: '/' + safeDecode(shown) });
  }

  /**
   * Resolve an image `src` in the page at `fromRel`. Paths resolve relative to the page; `.attachments/...`
   * also resolves from the wiki root. `toUrl` maps an absolute file path to a URL the renderer may load.
   */
  resolveImage(src: string, fromRel: string, toUrl: (absPath: string) => string): ImageResolution {
    const raw = src.trim();
    const scheme = schemeOf(raw);
    if (scheme === 'http' || scheme === 'https') return { kind: 'remote', url: raw };
    if (raw.startsWith('data:image/') && !raw.startsWith('data:image/svg'))
      return { kind: 'local', url: raw, path: '' };
    if (scheme !== null || raw.startsWith('//')) return { kind: 'blocked', src };
    const { path } = splitHref(raw);
    const candidates: string[] = [];
    const rel = this.target(path, fromRel);
    if (rel !== null) candidates.push(rel);
    const attach = /^(?:\.\/)?(?:\.\.\/)*\.attachments\/(.+)$/.exec(path);
    if (attach?.[1]) candidates.push(`.attachments/${attach[1]}`);
    for (const c of candidates) {
      const file = this.findFile(c);
      if (file !== null) {
        const abs = this.abs(file);
        return { kind: 'local', url: toUrl(abs), path: abs };
      }
    }
    return { kind: 'missing', path: safeDecode(path) };
  }

  /** Breadcrumb titles from the root down to a page: `['Runbooks', 'Deploying a service']`. */
  crumbs(pageRel: string): string[] {
    const segments = pageRel.split('/').filter((s) => s !== '');
    // A folder's README standing in for the folder is titled by the folder.
    if (this.isFolderPage(pageRel)) segments.pop();
    return segments.map((s) => decodeAdoName(s));
  }
}
