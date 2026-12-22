import { describe, expect, it } from 'vitest';
import { parseBookmark, parseVersion } from './store';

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
