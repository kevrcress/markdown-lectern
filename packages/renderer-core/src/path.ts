/**
 * Small POSIX-style path helpers. renderer-core has no Node dependency, so it cannot use `node:path`.
 * Every path handled here uses forward slashes; hosts convert Windows paths before calling in.
 */

/** Convert backslashes to forward slashes. */
export function toPosix(path: string): string {
  return path.replace(/\\/g, '/');
}

/** Everything before the last slash, or '' for a bare name. A root such as '/' or 'C:/' is kept. */
export function dirname(path: string): string {
  const p = toPosix(path);
  const i = p.lastIndexOf('/');
  if (i < 0) return '';
  if (i === 0) return '/';
  if (/^[A-Za-z]:$/.test(p.slice(0, i))) return p.slice(0, i + 1);
  return p.slice(0, i);
}

/** The part after the last slash. */
export function basename(path: string): string {
  const p = toPosix(path);
  return p.slice(p.lastIndexOf('/') + 1);
}

/** Resolve `.` and `..` segments. Leading slashes and drive letters are kept; `..` never climbs above the root. */
export function normalize(path: string): string {
  const p = toPosix(path);
  const drive = /^[A-Za-z]:/.exec(p)?.[0] ?? '';
  const rest = p.slice(drive.length);
  const absolute = rest.startsWith('/');
  const out: string[] = [];
  for (const seg of rest.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (out.length > 0 && out[out.length - 1] !== '..') out.pop();
      else if (!absolute) out.push('..');
      continue;
    }
    out.push(seg);
  }
  const body = out.join('/');
  return drive + (absolute ? '/' : '') + body;
}

/** Join segments and normalize. */
export function join(...parts: readonly string[]): string {
  return normalize(parts.filter((p) => p !== '').join('/'));
}

/** True when `child` is `parent` or inside it. Both should already be normalized. */
export function isInside(parent: string, child: string): boolean {
  const a = normalize(parent).replace(/\/$/, '');
  const b = normalize(child);
  return b === a || b.startsWith(a + '/');
}

/** `decodeURIComponent` that returns the input unchanged on malformed escapes. */
export function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Split `href` into path, query and fragment. */
export function splitHref(href: string): { path: string; query: string; hash: string } {
  const hashAt = href.indexOf('#');
  const beforeHash = hashAt < 0 ? href : href.slice(0, hashAt);
  const hash = hashAt < 0 ? '' : href.slice(hashAt + 1);
  const queryAt = beforeHash.indexOf('?');
  return {
    path: queryAt < 0 ? beforeHash : beforeHash.slice(0, queryAt),
    query: queryAt < 0 ? '' : beforeHash.slice(queryAt + 1),
    hash,
  };
}

/** The URL scheme in lower case (without the colon), or null for a relative reference. Windows drive letters are not schemes. */
export function schemeOf(href: string): string | null {
  const m = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(href.trim());
  if (!m?.[1] || m[1].length === 1) return null;
  return m[1].toLowerCase();
}
