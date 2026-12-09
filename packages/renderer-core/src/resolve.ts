import { dirname, join, safeDecode, schemeOf, splitHref } from './path';
import type { FileContext, ImageResolution, LinkResolution } from './types';

const EXTERNAL_SCHEMES = new Set(['http', 'https']);

/**
 * Resolve a link with no knowledge of which files exist: http(s) is external, `#x` is an in-page anchor,
 * any other scheme is blocked, and a relative path is an internal link resolved against the document's folder.
 */
export function defaultResolveLink(href: string, ctx: Pick<FileContext, 'filePath'>): LinkResolution {
  const raw = href.trim();
  if (raw === '') return { kind: 'blocked', href };
  if (raw.startsWith('#')) return { kind: 'anchor', anchor: safeDecode(raw.slice(1)) };
  if (raw.startsWith('//')) return { kind: 'blocked', href };
  const scheme = schemeOf(raw);
  if (scheme !== null) {
    return EXTERNAL_SCHEMES.has(scheme) ? { kind: 'external', href: raw } : { kind: 'blocked', href };
  }
  const { path, hash } = splitHref(raw);
  const base = ctx.filePath ? dirname(ctx.filePath) : '';
  const target = join(base, safeDecode(path));
  return hash ? { kind: 'internal', target, anchor: safeDecode(hash) } : { kind: 'internal', target };
}

/** Resolve an image with no filesystem knowledge. Local paths are returned as-is; the host must map them to a URL. */
export function defaultResolveImage(src: string, ctx: Pick<FileContext, 'filePath'>): ImageResolution {
  const raw = src.trim();
  if (raw.startsWith('data:image/') && !raw.startsWith('data:image/svg')) return { kind: 'local', url: raw, path: '' };
  if (raw.startsWith('//')) return { kind: 'blocked', src };
  const scheme = schemeOf(raw);
  if (scheme === 'http' || scheme === 'https') return { kind: 'remote', url: raw };
  if (scheme !== null) return { kind: 'blocked', src };
  const { path } = splitHref(raw);
  const base = ctx.filePath ? dirname(ctx.filePath) : '';
  const p = join(base, safeDecode(path));
  return { kind: 'local', url: p, path: p };
}
