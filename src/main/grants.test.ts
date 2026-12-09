import { existsSync, mkdtempSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { acceptMarkdownPaths, markdownArgs } from './files';
import { grantedRealPath, grantRoot, inside, onDiskPath } from './grants';
import { decodeText } from './text';

const granted = (p: string): boolean => grantedRealPath(p) !== null;

describe('granted folders', () => {
  const base = mkdtempSync(path.join(tmpdir(), 'lectern-grants-'));
  const docs = path.join(base, 'docs');
  const secret = path.join(base, 'secret');
  mkdirSync(path.join(docs, 'sub'), { recursive: true });
  mkdirSync(path.join(base, 'docs-private'));
  mkdirSync(secret);
  writeFileSync(path.join(docs, 'a.md'), '# A\n');
  writeFileSync(path.join(docs, 'sub', 'b.png'), '');
  writeFileSync(path.join(base, 'docs-private', 'a.md'), '');
  writeFileSync(path.join(base, 'other.md'), '');
  writeFileSync(path.join(secret, 'key.md'), 'secret\n');
  symlinkSync(path.join(secret, 'key.md'), path.join(docs, 'link.md'));
  symlinkSync(secret, path.join(docs, 'linked-folder'));
  symlinkSync(path.join(docs, 'a.md'), path.join(docs, 'alias.md'));
  grantRoot(docs);

  it('allows files inside a granted folder and nothing beside it', () => {
    expect(granted(path.join(docs, 'a.md'))).toBe(true);
    expect(granted(path.join(docs, 'sub', 'b.png'))).toBe(true);
    expect(granted(docs)).toBe(true);
    expect(granted(path.join(base, 'docs-private', 'a.md'))).toBe(false);
    expect(granted(path.join(base, 'other.md'))).toBe(false);
    expect(granted(path.join(docs, '..', 'other.md'))).toBe(false);
  });

  it('refuses symlinks inside a granted folder that point outside it', () => {
    expect(granted(path.join(docs, 'link.md'))).toBe(false);
    expect(granted(path.join(docs, 'linked-folder', 'key.md'))).toBe(false);
    // A symlink that stays inside is fine, and resolves to its target.
    expect(grantedRealPath(path.join(docs, 'alias.md'))).toBe(grantedRealPath(path.join(docs, 'a.md')));
  });

  it('compares canonical paths exactly, never by lower-casing', () => {
    const upper = path.join(base, 'DOCS', 'a.md');
    if (existsSync(upper)) {
      // Case-insensitive volume: the different spelling resolves to the same canonical file.
      expect(grantedRealPath(upper)).toBe(grantedRealPath(path.join(docs, 'a.md')));
    } else {
      // Case-sensitive volume: `DOCS` is a different (missing) folder.
      expect(granted(upper)).toBe(false);
    }
  });

  it('contains by exact string boundary', () => {
    const root = path.join(path.sep, 'data', 'Docs');
    expect(inside(root, root)).toBe(true);
    expect(inside(root, path.join(root, 'a.md'))).toBe(true);
    expect(inside(root, path.join(path.sep, 'data', 'Docs-private', 'a.md'))).toBe(false);
    // Exact case: on a case-sensitive folder `docs` is somewhere else.
    expect(inside(root, path.join(path.sep, 'data', 'docs', 'a.md'))).toBe(false);
  });

  it('gives paths their on-disk spelling without resolving a symlinked file name', () => {
    const real = realpathSync.native(docs);
    expect(onDiskPath(path.join(docs, 'alias.md'))).toBe(path.join(real, 'alias.md'));
    expect(onDiskPath(path.join(docs, 'gone.md'))).toBe(path.join(real, 'gone.md'));
    const upper = path.join(docs, 'A.MD');
    if (existsSync(upper)) expect(onDiskPath(upper)).toBe(path.join(real, 'a.md'));
  });

  it('rejects missing paths and non-strings', () => {
    expect(granted(path.join(docs, 'missing.md'))).toBe(false);
    expect(grantedRealPath(42)).toBeNull();
    expect(grantedRealPath('')).toBeNull();
  });
});

describe('decoding documents', () => {
  it('reads UTF-8 and drops the BOM', () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x63, 0x61, 0x66, 0xc3, 0xa9]))).toEqual({ text: 'café' });
  });

  it('falls back to Windows-1252 for bytes that are not UTF-8', () => {
    expect(decodeText(new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x20, 0x93, 0x71, 0x94]))).toEqual({
      text: 'café “q”',
      encoding: 'windows-1252',
    });
  });
});

describe('accepting paths from outside the renderer', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lectern-test-'));
  mkdirSync(path.join(dir, 'folder.md'));
  writeFileSync(path.join(dir, 'note.md'), '# Note\n');
  writeFileSync(path.join(dir, 'script.sh'), 'echo hi\n');

  it('keeps existing Markdown files only, and grants their folders', async () => {
    const accepted = await acceptMarkdownPaths([
      path.join(dir, 'note.md'),
      path.join(dir, 'script.sh'),
      path.join(dir, 'missing.md'),
      path.join(dir, 'folder.md'),
      42,
    ]);
    // Returned with their on-disk spelling (canonical folder), e.g. /private/var/... on macOS.
    expect(accepted).toEqual([path.join(realpathSync.native(dir), 'note.md').replace(/\\/g, '/')]);
    expect(granted(path.join(dir, 'note.md'))).toBe(true);
  });

  it('picks Markdown paths out of a command line', () => {
    expect(markdownArgs(['--inspect', 'a.md', 'b.txt', 'docs/c.markdown'], '/work')).toEqual([
      path.resolve('/work', 'a.md'),
      path.resolve('/work', 'docs/c.markdown'),
    ]);
  });
});
