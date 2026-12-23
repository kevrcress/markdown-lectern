import {
  defaultResolveImage,
  defaultResolveLink,
  paths,
  previewSource,
  render,
  renderPreview,
  type BlockInfo,
  type FileContext,
  type LinkResolution,
  type RenderResult,
} from '@lectern/renderer-core';
import { isGitHubWikiChrome, isMarkdownFile, WikiIndex } from '@lectern/renderer-core/wiki';
import type { FolderContext } from '../shared/api';
import type { WikiView } from './state/wikis.svelte';

/**
 * Rendering a single document: renderer-core plus resolvers built from a listing of the document's folder.
 * Links into that folder are checked; links that climb out of it, or into a folder too big to list, are
 * treated as ordinary internal links and checked when clicked.
 */
export function singleFileContext(filePath: string, folder: FolderContext | null, allowRemote: boolean): FileContext {
  const assetUrl = (p: string): string => window.lectern.assetUrl(p);
  const fallbackImage = (src: string): ReturnType<NonNullable<FileContext['resolveImage']>> => {
    const r = defaultResolveImage(src, { filePath });
    return r.kind === 'local' && r.path ? { ...r, url: assetUrl(r.path) } : r;
  };
  if (!folder || folder.root === '') {
    return {
      filePath,
      allowRemoteImages: allowRemote,
      resolveLink: (href) => defaultResolveLink(href, { filePath }),
      resolveImage: fallbackImage,
    };
  }
  const index = new WikiIndex(folder.root, folder.files);
  const rel = index.rel(filePath) ?? paths.basename(filePath);
  const resolveLink = (href: string): LinkResolution => {
    const r = index.resolveLink(href, rel);
    if (r.kind !== 'broken') return r;
    const plain = defaultResolveLink(href, { filePath });
    if (plain.kind !== 'internal') return r;
    // Outside the listed folder, or the listing was cut short: we cannot know, so let the click decide.
    if (!folder.complete || !paths.isInside(folder.root, plain.target)) return plain;
    return plain.anchor
      ? { kind: 'broken', target: plain.target, anchor: plain.anchor }
      : { kind: 'broken', target: plain.target };
  };
  return {
    filePath,
    allowRemoteImages: allowRemote,
    resolveLink,
    resolveImage: (src) => {
      const r = index.resolveImage(src, rel, assetUrl);
      return r.kind === 'missing' && !folder.complete ? fallbackImage(src) : r;
    },
  };
}

/**
 * Rendering a wiki page: links and images resolve through the wiki's index (Azure DevOps rules: relative
 * and root-absolute links, with or without `.md`, encoded or not; `.attachments` from the root).
 */
export function wikiContext(filePath: string, view: WikiView, allowRemote: boolean): FileContext {
  const rel = view.index.rel(filePath) ?? paths.basename(filePath);
  const assetUrl = (p: string): string => window.lectern.assetUrl(p);
  return {
    filePath,
    allowRemoteImages: allowRemote,
    resolveLink: (href) => {
      const r = view.index.resolveLink(href, rel);
      // An incomplete scan cannot prove a target is missing: pages when pages were left out, any other
      // file when other files were.
      const unproven = view.truncated || (view.filesTruncated && !isMarkdownFile(href.split(/[?#]/)[0] ?? ''));
      if (r.kind === 'broken' && unproven) return defaultResolveLink(href, { filePath });
      return r;
    },
    resolveImage: (src) => {
      const r = view.index.resolveImage(src, rel, assetUrl);
      if (r.kind !== 'missing' || !(view.truncated || view.filesTruncated)) return r;
      const d = defaultResolveImage(src, { filePath });
      return d.kind === 'local' && d.path ? { ...d, url: assetUrl(d.path) } : d;
    },
  };
}

export async function renderWikiPage(
  text: string,
  filePath: string,
  view: WikiView,
  allowRemote: boolean,
): Promise<RenderResult> {
  const result = await render(text, wikiContext(filePath, view, allowRemote));
  // A GitHub wiki's `_Footer` goes under every page but its own. Both are sanitized renders, so joining is safe;
  // the footer is not a top-level block, so it never takes part in reload highlighting.
  const footer = view.chrome.footer;
  if (!footer || isGitHubWikiChrome(filePath)) return result;
  return { ...result, html: `${result.html}<footer class="wiki-footer" aria-label="Wiki footer">${footer}</footer>` };
}

export function renderSingle(
  text: string,
  filePath: string,
  folder: FolderContext | null,
  allowRemote: boolean,
): Promise<RenderResult> {
  return render(text, singleFileContext(filePath, folder, allowRemote));
}

/** What a card over a link to a page shows. */
export type PagePreview =
  | { readonly ok: true; readonly title: string | null; readonly heading: string | null; readonly html: string }
  | { readonly ok: false; readonly error: string };

/**
 * The start of a page, or of the section headed `anchor`. The file is read when asked for, so an edit always
 * shows, and only the few blocks on the card are rendered.
 */
export async function previewPage(
  path: string,
  anchor: string | null,
  view: WikiView | undefined,
): Promise<PagePreview> {
  const read = await window.lectern.readDocument(path);
  if (!read.ok) return { ok: false, error: read.error };
  const { title, heading, source } = previewSource(read.file.text, anchor);
  // Previews carry no images, so there is nothing to allow.
  const ctx = view ? wikiContext(path, view, false) : singleFileContext(path, null, false);
  return { ok: true, title, heading, html: await renderPreview(source, ctx) };
}

/** Line of the first block that differs between two renders, or null when nothing changed. */
export function firstChangedLine(before: readonly BlockInfo[], after: readonly BlockInfo[]): number | null {
  const n = Math.max(before.length, after.length);
  for (let i = 0; i < n; i++) {
    if (after[i]?.hash === before[i]?.hash) continue;
    // A block was added or changed here, or (past the end of `after`) blocks were deleted at the end:
    // point at the nearest block that is still there.
    return (after[i] ?? after[after.length - 1])?.line ?? null;
  }
  return null;
}

/** `~/Documents/notes` style folder label for breadcrumbs. */
export function displayFolder(dir: string, homeDir: string | undefined): string {
  if (homeDir && (dir === homeDir || dir.startsWith(homeDir + '/'))) return '~' + dir.slice(homeDir.length);
  return dir;
}
