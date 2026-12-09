import { readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';

/**
 * Folders the renderer may read from. A folder is granted when the user opens a file in it (its folder) or
 * opens it as a wiki.
 *
 * Every check works on canonical paths: `realpath.native` resolves symlinks, `..` and, on macOS and
 * Windows, the true on-disk letter case. Paths are then compared exactly, so a symlink inside a wiki that
 * points elsewhere is not granted, and on a case-sensitive volume `Docs` and `docs` stay different.
 */
const roots = new Set<string>();

/** The canonical path of an existing file or folder, or null when it does not exist or cannot be read. */
export function canonical(p: string): string | null {
  try {
    return realpathSync.native(path.resolve(p));
  } catch {
    return null;
  }
}

/**
 * True when canonical `target` is `root` or lies under it. An exact string comparison on a separator
 * boundary: `path.relative` would compare case-insensitively on Windows.
 */
export function inside(root: string, target: string): boolean {
  if (target === root) return true;
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  return target.startsWith(prefix);
}

/**
 * `p` with its folder canonicalized and its file name in on-disk letter case, without resolving a
 * symlink in the last component. Stable after the file is deleted (the name is then kept as given), so
 * it can key watchers and identify tabs.
 */
export function onDiskPath(p: string): string {
  const resolved = path.resolve(p);
  const dir = path.dirname(resolved);
  const name = path.basename(resolved);
  const realDir = canonical(dir) ?? dir;
  try {
    const names = readdirSync(realDir);
    if (!names.includes(name)) {
      const lower = name.toLowerCase();
      const matches = names.filter((n) => n.toLowerCase() === lower);
      // Only on a case-insensitive volume does the different spelling open the same file.
      if (matches.length === 1 && matches[0] && canonical(path.join(realDir, matches[0])) === canonical(resolved)) {
        return path.join(realDir, matches[0]);
      }
    }
  } catch {
    // Unreadable folder: keep the name as given.
  }
  return path.join(realDir, name);
}

/** Grant a folder (by its canonical path). Missing folders are ignored. */
export function grantRoot(dir: string): void {
  const c = canonical(dir);
  if (c) roots.add(c);
}

/** True when an already-canonical path lies inside a granted folder. */
export function isGrantedCanonical(real: string): boolean {
  for (const root of roots) if (inside(root, real)) return true;
  return false;
}

/**
 * Resolve `p` and return its canonical path if that lies inside a granted folder, else null.
 * Use this for every access on behalf of the renderer.
 */
export function grantedRealPath(p: unknown): string | null {
  if (typeof p !== 'string' || p.length === 0 || p.length > 4096) return null;
  const c = canonical(p);
  return c !== null && isGrantedCanonical(c) ? c : null;
}

/** For tests and diagnostics. */
export function grantedRoots(): string[] {
  return [...roots];
}
