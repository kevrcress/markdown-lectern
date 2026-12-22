import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { grantRoot } from './grants';
import { grantedSession, parseSession } from './session';

const tab = (p: string): { path: string; wikiRoot: null; title: string; place: null } => ({
  path: p,
  wikiRoot: null,
  title: p,
  place: null,
});

describe('window sessions', () => {
  it('drops malformed tabs and keeps the same tab active', () => {
    const session = parseSession({ tabs: [tab('/a.md'), { path: 3 }, tab('/x.exe'), tab('/b.md')], active: 3 });
    expect(session?.tabs.map((t) => t.path)).toEqual(['/a.md', '/b.md']);
    expect(session?.active).toBe(1);
    expect(parseSession({ tabs: [{ path: 3 }], active: 0 })).toEqual({ tabs: [], active: -1 });
    expect(parseSession(null)).toBeNull();
    expect(parseSession({ tabs: 'x' })).toBeNull();
  });

  it('keeps a reading position only when it is well formed', () => {
    const place = (raw: unknown): unknown =>
      parseSession({ tabs: [{ ...tab('/a.md'), place: raw }], active: 0 })?.tabs[0]?.place;
    expect(place({ id: 'setup', offset: 12.5 })).toEqual({ id: 'setup', offset: 12.5 });
    expect(place({ id: null, offset: 300 })).toEqual({ id: null, offset: 300 });
    expect(place({ id: 4, offset: 1 })).toBeNull();
    expect(place({ id: 'x', offset: 'far' })).toBeNull();
    expect(place(undefined)).toBeNull();
  });

  it('keeps only pages inside opened folders', () => {
    const open = mkdtempSync(path.join(tmpdir(), 'lectern-session-'));
    const other = mkdtempSync(path.join(tmpdir(), 'lectern-session-other-'));
    const a = path.join(open, 'a.md');
    const b = path.join(other, 'b.md');
    writeFileSync(a, '# A\n');
    writeFileSync(b, '# B\n');
    grantRoot(open);
    const session = grantedSession({
      tabs: [tab(b), tab(a), tab(path.join(open, 'gone.md')), { ...tab(a), wikiRoot: other }],
      active: 1,
    });
    expect(session.tabs.map((t) => t.path)).toEqual([a]);
    expect(session.active).toBe(0);
  });
});
