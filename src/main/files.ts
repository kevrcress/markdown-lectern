import type { Dirent } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { MARKDOWN_FILE, type FolderContext, type OpenTarget } from '../shared/api';
import { canonical, grantedRealPath, grantRoot, onDiskPath } from './grants';

const MAX_ENTRIES = 5000;
const MAX_DEPTH = 4;
const SKIP_DIRS = new Set(['node_modules', '.git', '.svn', '.hg']);

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

/**
 * List files under a document's folder (bounded), so its links can be checked. When a limit is hit the
 * listing is marked incomplete and the renderer stops calling unknown targets broken.
 */
export async function folderContext(raw: unknown): Promise<FolderContext> {
  if (typeof raw !== 'string') return { root: '', files: [], complete: false };
  const root = path.dirname(path.resolve(raw));
  if (grantedRealPath(root) === null) return { root: toPosix(root), files: [], complete: false };
  const files: string[] = [];
  let complete = true;
  const walk = async (rel: string, depth: number): Promise<void> => {
    if (!complete) return;
    let names: Dirent[];
    try {
      names = await readdir(path.join(root, rel), { withFileTypes: true });
    } catch {
      // An unreadable folder means links into it cannot be checked.
      complete = false;
      return;
    }
    for (const d of names) {
      if (files.length >= MAX_ENTRIES) {
        complete = false;
        return;
      }
      const childRel = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) {
        if (SKIP_DIRS.has(d.name)) continue;
        if (depth >= MAX_DEPTH) {
          complete = false;
          continue;
        }
        await walk(childRel, depth + 1);
      } else if (d.isFile() || d.isSymbolicLink()) {
        files.push(childRel);
      }
    }
  };
  await walk('', 0);
  return { root: toPosix(root), files, complete };
}

/**
 * Accept paths from outside the renderer's trust boundary (dialog, command line, Finder, drag and drop):
 * keep existing Markdown files and grant their folders.
 */
export async function acceptMarkdownPaths(candidates: readonly unknown[]): Promise<string[]> {
  const out: string[] = [];
  for (const c of candidates) {
    if (typeof c !== 'string' || !MARKDOWN_FILE.test(c)) continue;
    try {
      const resolved = path.resolve(c);
      const info = await stat(resolved);
      if (!info.isFile()) continue;
      grantRoot(path.dirname(resolved));
      grantRoot(path.dirname(canonical(resolved) ?? resolved));
      // Tabs and watchers compare paths exactly, so hand the renderer the on-disk spelling.
      out.push(toPosix(onDiskPath(resolved)));
    } catch {
      // Missing or unreadable: skip.
    }
  }
  return out;
}

/**
 * Accept files and folders from outside the renderer's trust boundary: Markdown files open in the
 * single-file view, folders as wikis. Each accepted folder (or file's folder) is granted.
 */
export async function acceptTargets(candidates: readonly unknown[]): Promise<OpenTarget[]> {
  const out: OpenTarget[] = [];
  for (const c of candidates) {
    if (typeof c !== 'string' || c.length === 0 || c.length > 4096) continue;
    try {
      const resolved = path.resolve(c);
      const info = await stat(resolved);
      if (info.isDirectory()) {
        // Wikis are keyed by their canonical root, so the same folder reached two ways is one wiki.
        const real = canonical(resolved);
        if (real === null) continue;
        grantRoot(real);
        out.push({ path: toPosix(real), kind: 'folder' });
      } else if (info.isFile() && MARKDOWN_FILE.test(resolved)) {
        const [file] = await acceptMarkdownPaths([resolved]);
        if (file) out.push({ path: file, kind: 'file' });
      }
    } catch {
      // Missing or unreadable: skip.
    }
  }
  return out;
}

/** Candidate paths in a command line (Windows argv, second instance): everything that is not a flag. */
export function pathArgs(argv: readonly string[], cwd: string = process.cwd()): string[] {
  return argv.filter((a) => a !== '' && a !== '.' && !a.startsWith('-')).map((a) => path.resolve(cwd, a));
}

/** Markdown paths in a command line. */
export function markdownArgs(argv: readonly string[], cwd: string = process.cwd()): string[] {
  return pathArgs(argv, cwd).filter((a) => MARKDOWN_FILE.test(a));
}
