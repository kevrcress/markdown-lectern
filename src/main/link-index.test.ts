import { extractOutline } from '@lectern/renderer-core/headings';
import { WikiIndex } from '@lectern/renderer-core/wiki';
import { describe, expect, it, vi } from 'vitest';
import { LinkIndex } from './link-index';

const ROOT = '/wiki';

function build(pages: Record<string, string>, options = {}): { index: LinkIndex; changed: ReturnType<typeof vi.fn> } {
  const changed = vi.fn();
  const index = new LinkIndex(new WikiIndex(ROOT, Object.keys(pages), options), changed);
  for (const [rel, md] of Object.entries(pages)) index.setPage(rel, extractOutline(md).links);
  return { index, changed };
}

const from = (index: LinkIndex, rel: string): string[] => index.backlinks(rel).map((b) => b.from);

describe('LinkIndex', () => {
  it('finds the pages that link to a page, however the link is written', () => {
    const { index } = build({
      'Home.md': '[guide](/Guides/Getting-Started) and again [here](Guides/Getting%20Started.md#setup)',
      'Guides/Getting-Started.md': '[self](Getting-Started.md) [home](../Home.md)',
      'Guides/Other.md': '[start](./Getting-Started)',
      'Alone.md': '[web](https://example.com) [gone](Missing.md)',
    });
    expect(from(index, 'Guides/Getting-Started.md')).toEqual(['Guides/Other.md', 'Home.md']);
    expect(index.backlinks('Guides/Getting-Started.md')[1]?.links.map((l) => l.text)).toEqual(['guide', 'here']);
    expect(from(index, 'Home.md')).toEqual(['Guides/Getting-Started.md']);
    expect(from(index, 'Alone.md')).toEqual([]);
    expect([...index.pairs()].sort()).toEqual([
      ['Guides/Getting-Started.md', 'Home.md'],
      ['Guides/Other.md', 'Guides/Getting-Started.md'],
      ['Home.md', 'Guides/Getting-Started.md'],
    ]);
  });

  it('follows GitHub wiki names and READMEs that stand for their folder', () => {
    const github = build({ 'Home.md': '[[Deep Page]]', 'guides/Deep-Page.md': '' }, { github: true });
    expect(from(github.index, 'guides/Deep-Page.md')).toEqual(['Home.md']);
    const readme = build({ 'a.md': '[g](guides/)', 'guides/README.md': '' }, { readmeAsPage: true });
    expect(from(readme.index, 'guides/README.md')).toEqual(['a.md']);
  });

  it('follows edits and deletions, and says nothing when no link changed', () => {
    const { index, changed } = build({ 'a.md': '[b](b.md)', 'b.md': '', 'c.md': '' });
    changed.mockClear();
    index.setPage('a.md', extractOutline('[b](b.md)').links);
    index.setPage('b.md', []);
    expect(changed).not.toHaveBeenCalled();
    index.setPage('a.md', extractOutline('[c](c.md)').links);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(from(index, 'b.md')).toEqual([]);
    expect(from(index, 'c.md')).toEqual(['a.md']);
    index.removePage('a.md');
    expect(from(index, 'c.md')).toEqual([]);
  });

  it('resolves every link again when pages come or go, keeping edits made meanwhile', async () => {
    const pages: Record<string, string> = { 'a.md': '[new](new.md)' };
    for (let i = 0; i < 40; i++) pages[`p${i}.md`] = '[a](a.md) '.repeat(100);
    const { index } = build(pages);
    expect(from(index, 'new.md')).toEqual([]);
    const done = index.setWiki(new WikiIndex(ROOT, [...Object.keys(pages), 'new.md']));
    // Still working: the old answers stand, and an edit now is in the new ones too.
    expect(from(index, 'new.md')).toEqual([]);
    index.setPage('p39.md', extractOutline('[new](new.md)').links);
    await done;
    expect(from(index, 'new.md')).toEqual(['a.md', 'p39.md']);
    expect(from(index, 'a.md')).toHaveLength(39);
  });

  it('keeps only the newest listing when two arrive together', async () => {
    const pages: Record<string, string> = { 'a.md': '[b](b.md)' };
    for (let i = 0; i < 40; i++) pages[`p${i}.md`] = '[a](a.md) '.repeat(100);
    const { index } = build(pages);
    const first = index.setWiki(new WikiIndex(ROOT, [...Object.keys(pages), 'b.md']));
    const second = index.setWiki(new WikiIndex(ROOT, Object.keys(pages)));
    await Promise.all([first, second]);
    expect(from(index, 'b.md')).toEqual([]);
    expect(from(index, 'a.md')).toHaveLength(40);
  });

  it('reports links and images that lead nowhere, until the file appears', async () => {
    const md =
      'See [gone](Missing.md#top), [pdf](files/a.pdf), [ok](b.md), [web](https://x.test). ![p](img/no%20ne.png)';
    const index = new LinkIndex(new WikiIndex(ROOT, ['a.md', 'b.md']), vi.fn());
    const { links, images } = extractOutline(md);
    index.setPage('a.md', links, images);
    expect(index.problems('a.md')).toMatchObject([
      { kind: 'link', ref: 'Missing.md#top', target: '/Missing.md', text: 'gone', before: 'See ' },
      { kind: 'link', ref: 'files/a.pdf', target: '/files/a.pdf' },
      { kind: 'image', ref: 'img/no ne.png', target: 'img/no ne.png' },
    ]);
    expect(index.isLinked('b.md')).toBe(true);
    expect(index.isLinked('a.md')).toBe(false);
    await index.setWiki(new WikiIndex(ROOT, ['a.md', 'b.md', 'Missing.md', 'img/no ne.png']));
    expect(index.problems('a.md').map((p) => p.ref)).toEqual(['files/a.pdf']);
    index.setPage('a.md', links.slice(2));
    expect(index.problems('a.md')).toEqual([]);
  });
});
