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

  it('keeps the page beside a tab, with the divider within its limits', () => {
    const split = (side: unknown): unknown => parseSession({ tabs: [{ ...tab('/a.md'), side }], active: 0 })?.tabs[0];
    expect(split({ ...tab('/b.md'), focused: true, share: 0.3 })).toEqual({
      ...tab('/a.md'),
      side: { ...tab('/b.md'), focused: true, share: 0.3 },
    });
    expect(split({ ...tab('/b.md'), share: 7 })).toMatchObject({ side: { focused: false, share: 0.8 } });
    expect(split({ ...tab('/b.md'), share: 'x' })).toMatchObject({ side: { share: 0.5 } });
    expect(split({ path: '/b.exe' })).toEqual(tab('/a.md'));
    expect(split(null)).toEqual(tab('/a.md'));
  });

  it('keeps the half of a split tab that is still there', () => {
    const open = mkdtempSync(path.join(tmpdir(), 'lectern-session-split-'));
    const a = path.join(open, 'a.md');
    const gone = path.join(open, 'gone.md');
    writeFileSync(a, '# A\n');
    grantRoot(open);
    const side = (p: string): object => ({ side: { ...tab(p), focused: true, share: 0.5 } });
    const session = grantedSession({
      tabs: [{ ...tab(a), ...side(gone) }, { ...tab(gone), ...side(a) }, { ...tab(gone), ...side(gone) }, tab(a)],
      active: 3,
    });
    expect(session.tabs).toEqual([tab(a), tab(a), tab(a)]);
    expect(session.active).toBe(2);
  });
});
