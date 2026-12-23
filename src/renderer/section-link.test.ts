import { slugify } from '@lectern/renderer-core';
import { WikiIndex } from '@lectern/renderer-core/wiki';
import { describe, expect, it } from 'vitest';
import { matchFileLink, matchLink, parseLinkQuery, sectionLink } from './section-link';

const heading = (text: string, id = slugify(text)): { id: string; text: string } => ({ id, text });
const FILES = [
  'Home.md',
  'Runbooks/Deploy.md',
  'Runbooks/Roll back (v2).md',
  'Ado/Set%2Dup-guide.md',
  '100%.md',
  'C# tips?.md',
  '日本語.md',
  'pic.png',
];
const index = new WikiIndex('/wiki', FILES);
const titleOf = (path: string): string => index.crumbs(index.rel(path) ?? '').at(-1) ?? path;
const match = (query: string): ReturnType<typeof matchLink> => matchLink(query, index, titleOf);

describe('sectionLink', () => {
  it('writes the path from the top folder, and only the name of a single file', () => {
    expect(sectionLink({ path: 'Runbooks/Deploy.md', title: 'Deploy', heading: heading('Roll back') })).toBe(
      '[Deploy › Roll back](/Runbooks/Deploy.md#roll-back)',
    );
    expect(sectionLink({ path: 'notes.md', title: null, heading: heading('Use') })).toBe('[Use](notes.md#use)');
    // The page's own title is not said twice.
    expect(sectionLink({ path: 'Home.md', title: 'Home', heading: heading('Home') })).toBe('[Home](/Home.md#home)');
  });

  it('escapes what Markdown would act on, and leaves names with underscores alone', () => {
    const text = (t: string): string => sectionLink({ path: 'a.md', title: null, heading: { id: 'x', text: t } });
    expect(text('max_size [beta]')).toBe('[max\\_size \\[beta\\]](a.md#x)'.replace('\\_', '_'));
    expect(text('_a_ `b` *c*\n<d>')).toBe('[\\_a\\_ \\`b\\` \\*c\\* \\<d>](a.md#x)');
    expect(text('&lt; &')).toBe('[\\&lt; &](a.md#x)');
  });
});

describe('matchLink', () => {
  it('finds every page again from the link copied for it', () => {
    for (const path of FILES.filter((f) => f.endsWith('.md'))) {
      for (const text of ['Roll back', 'Use [this] (now)', 'max_size › `x`', '説明']) {
        const h = heading(text);
        const found = match(sectionLink({ path, title: titleOf(path), heading: h }));
        expect(found?.result, path).toMatchObject({
          kind: 'heading',
          path: `/wiki/${path}`,
          anchor: h.id,
          where: path,
        });
        expect(found?.only).toBe(true);
      }
    }
  });

  it('shows the heading by its words when the link has them, else by its id', () => {
    expect(match('[Deploy › Roll back](/Runbooks/Deploy.md#roll-back-1)')?.result?.text).toBe('Roll back');
    expect(match('[Something else](/Runbooks/Deploy.md#roll-back)')?.result?.text).toBe('roll-back');
    expect(match('/Runbooks/Deploy.md#roll-back')).toMatchObject({ result: { text: 'roll-back' }, only: false });
    expect(match('[Deploy](/Runbooks/Deploy.md)')?.result).toMatchObject({ kind: 'page', text: 'Deploy' });
  });

  it('shows a heading that has the separator in it', () => {
    const link = sectionLink({ path: 'Home.md', title: 'Home', heading: heading('File › Open') });
    expect(match(link)?.result?.text).toBe('File › Open');
  });

  it('never leaves the wiki', () => {
    expect(match('[x](/Gone.md#a)')).toEqual({ result: null, only: true });
    expect(match('[x](../../etc/passwd.md)')).toEqual({ result: null, only: true });
    expect(match('[x](/../secret.md)')).toEqual({ result: null, only: true });
    for (const q of [
      'https://example.com',
      'file:///wiki/Home.md',
      'lectern://open',
      '//host/a.md',
      '/pic.png',
      '#a',
    ]) {
      expect(match(`[x](${q})`), q).toBeNull();
    }
  });

  it('leaves ordinary searches alone', () => {
    for (const q of ['deploy', '/api/users', 'Home.md', '[draft]', 'see [x](/Home.md) and', '/Gone.md#a', '']) {
      expect(match(q), q).toBeNull();
    }
    expect(parseLinkQuery(`[${'\\'.repeat(20_000)}`)).toBeNull();
  });
});

describe('matchFileLink', () => {
  it('knows only the file that is open', () => {
    const own = sectionLink({ path: 'my notes.md', title: null, heading: heading('Use') });
    expect(matchFileLink(own, '/a/my notes.md')?.result).toMatchObject({
      path: '/a/my notes.md',
      anchor: 'use',
      text: 'Use',
    });
    expect(matchFileLink(own, '/a/other.md')).toEqual({ result: null, only: true });
    expect(matchFileLink(own, null)).toEqual({ result: null, only: true });
    expect(matchFileLink('[x](https://example.com)', '/a/other.md')).toBeNull();
    expect(matchFileLink('other', '/a/other.md')).toBeNull();
  });
});
