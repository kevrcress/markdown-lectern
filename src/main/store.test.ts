import { describe, expect, it } from 'vitest';
import { parseBookmark, parseVersion, sameBookmark } from './store';

describe('bookmarks', () => {
  it('keeps a wiki page inside its wiki, and single files', () => {
    expect(parseBookmark({ path: '/w/Runbooks/Deploy.md', title: 'Deploy', wikiRoot: '/w', folderTitle: 'W' })).toEqual(
      { path: '/w/Runbooks/Deploy.md', title: 'Deploy', wikiRoot: '/w', folderTitle: 'W' },
    );
    expect(parseBookmark({ path: '/notes/a.md', title: 'a.md', wikiRoot: null, folderTitle: 'notes' })).toEqual({
      path: '/notes/a.md',
      title: 'a.md',
      wikiRoot: null,
      folderTitle: 'notes',
    });
  });

  it('rejects a page outside the wiki it claims, and malformed entries', () => {
    expect(parseBookmark({ path: '/secret/a.md', title: '', wikiRoot: '/w', folderTitle: '' })).toBeNull();
    expect(parseBookmark({ path: '/wiki-other/a.md', title: '', wikiRoot: '/wiki', folderTitle: '' })).toBeNull();
    expect(parseBookmark({ path: 42, wikiRoot: null })).toBeNull();
    expect(parseBookmark({ path: '/a.md', wikiRoot: 7 })).toBeNull();
    expect(parseBookmark(null)).toBeNull();
  });

  it('remembers a section, and tells it from the page', () => {
    const page = { path: '/a.md', title: 'a', wikiRoot: null, folderTitle: '' };
    const section = parseBookmark({ ...page, heading: { id: 'setup', text: 'Setup', extra: 1 } });
    expect(section).toEqual({ ...page, heading: { id: 'setup', text: 'Setup' } });
    // Without a usable heading it is the page's bookmark, as written by older versions.
    for (const heading of [undefined, null, 'setup', { id: 7 }, { id: '' }]) {
      expect(parseBookmark({ ...page, heading })).toEqual(page);
    }
    if (!section) return;
    expect(sameBookmark(section, page)).toBe(false);
    expect(sameBookmark(section, { ...page, heading: { id: 'setup', text: 'Set up' } })).toBe(true);
    expect(sameBookmark(section, { ...page, heading: { id: 'use', text: 'Use' } })).toBe(false);
  });

  it('clips long titles', () => {
    const item = parseBookmark({ path: '/a.md', title: 'x'.repeat(1000), wikiRoot: null, folderTitle: '' });
    expect(item?.title).toHaveLength(300);
  });
});

describe('release notes version', () => {
  it('accepts version strings and rejects anything else', () => {
    expect(parseVersion('0.1.0')).toBe('0.1.0');
    expect(parseVersion('1.2.0-beta.1')).toBe('1.2.0-beta.1');
    expect(parseVersion('')).toBeNull();
    expect(parseVersion('../x')).toBeNull();
    expect(parseVersion('1'.repeat(65))).toBeNull();
    expect(parseVersion(1)).toBeNull();
    expect(parseVersion(null)).toBeNull();
  });
});
