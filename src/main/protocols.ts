import { net, protocol } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP_SCHEME, ASSET_SCHEME } from '../shared/api';
import { assetUrlToPath } from './asset-url';
import { canonical, isGrantedCanonical } from './grants';
import { contentSecurityPolicy } from '../shared/csp';

/** Must run before `app.ready`. */
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } },
    { scheme: ASSET_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  ]);
}

const IMAGE_TYPES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};

function notFound(): Response {
  return new Response('Not found', { status: 404 });
}

/**
 * `lectern-asset:` serves images under granted folders only, with symlinks resolved before the check.
 * SVG is served with a sandboxing CSP so script inside an SVG cannot run even if opened directly.
 */
export function handleAssetProtocol(): void {
  protocol.handle(ASSET_SCHEME, async (request) => {
    const requested = assetUrlToPath(request.url);
    if (!requested) return notFound();
    // Canonical path: symlinks, `..` and letter case resolved before the grant check.
    const real = canonical(requested);
    if (real === null) return notFound();
    if (!isGrantedCanonical(real)) return new Response('Forbidden', { status: 403 });
    const type = IMAGE_TYPES[path.extname(real).toLowerCase()];
    if (!type) return new Response('Unsupported type', { status: 415 });
    const res = await net.fetch(pathToFileURL(real).toString());
    const headers = new Headers(res.headers);
    headers.set('Content-Type', type);
    headers.set('X-Content-Type-Options', 'nosniff');
    if (type === 'image/svg+xml')
      headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    return new Response(res.body, { status: res.status, headers });
  });
}

/**
 * In production the renderer is served from `lectern://app/` rather than `file://`, so it has a real
 * origin and every response carries the CSP header.
 */
export function handleAppProtocol(rendererDir: string): void {
  const root = path.resolve(rendererDir);
  protocol.handle(APP_SCHEME, async (request) => {
    const u = new URL(request.url);
    if (u.host !== 'app') return notFound();
    const rel = decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname);
    const file = path.resolve(root, '.' + rel);
    if (file !== root && !file.startsWith(root + path.sep)) return new Response('Forbidden', { status: 403 });
    const res = await net.fetch(pathToFileURL(file).toString());
    if (!res.ok) return notFound();
    const headers = new Headers(res.headers);
    headers.set('Content-Security-Policy', contentSecurityPolicy(false));
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(res.body, { status: res.status, headers });
  });
}
