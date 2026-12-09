import path from 'node:path';

/**
 * Absolute filesystem path from a `lectern-asset://local/...` URL (the inverse of `toAssetUrl` in
 * shared/api.ts), or null for anything else. The result is normalized, so `..` segments are resolved
 * before the caller checks it against the granted folders.
 */
export function assetUrlToPath(url: string, platform: NodeJS.Platform = process.platform): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'lectern-asset:' || u.host !== 'local') return null;
  let decoded: string;
  try {
    decoded = u.pathname.split('/').map(decodeURIComponent).join('/');
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  // Windows: "/C:/x" → "C:/x".
  if (platform === 'win32') {
    const p = /^\/[A-Za-z]:\//.test(decoded) ? decoded.slice(1) : decoded;
    return path.win32.normalize(p);
  }
  return path.posix.normalize(decoded);
}
