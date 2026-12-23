import { describe, expect, it } from 'vitest';
import { extractOutline } from '../src/headings';

const links = (md: string): { href: string; text: string; before: string; after: string }[] => [
  ...extractOutline(md).links,
];

describe('links for the link index', () => {
  it('collects Markdown, reference and [[wiki]] links with the text around them', () => {
    const md =
      'See the [deploy guide](Runbooks/Deploy.md#steps) first, then [[Home]].\n\n[Ref][r] here.\n\n[r]: ./Ref.md';
    expect(links(md)).toEqual([
      { href: 'Runbooks/Deploy.md#steps', text: 'deploy guide', before: 'See the ', after: ' first, then Home.' },
      { href: 'Home', text: 'Home', before: 'See the deploy guide first, then ', after: '.' },
      { href: './Ref.md', text: 'Ref', before: '', after: ' here.' },
    ]);
  });

  it('collects links in lists, tables, headings, footnotes and raw HTML', () => {
    const md = [
      '# About [A](a.md)',
      '- item [B](b.md)',
      '| x |\n| - |\n| [C](c.md) |',
      'Note[^1] and <a class="x" href="d.md?a=1&amp;b=2">D</a>.',
      "<div><a href='e.md'><b>E</b> page</a></div>",
      '[^1]: See [F](f.md).',
    ].join('\n\n');
    expect(links(md).map((l) => [l.href, l.text])).toEqual([
      ['a.md', 'A'],
      ['b.md', 'B'],
      ['c.md', 'C'],
      ['d.md?a=1&b=2', 'D'],
      ['e.md', 'E page'],
      ['f.md', 'F'],
    ]);
  });

  it('leaves out web links, other schemes, links on the page and code', () => {
    const md =
      '[w](https://example.com) https://example.org [m](mailto:a@b.c) [h](#part) [p](//x.y/z) `[c](c.md)`\n\n```\n[d](d.md)\n```';
    expect(links(md)).toEqual([]);
  });

  it('collects images, including one inside a link', () => {
    const { images, links: found } = extractOutline('![a](a.png) [![b](b.png)](b.md) <img src="c.png">\n\n[[d.png]]');
    expect(images).toEqual(['a.png', 'b.png', 'c.png', 'd.png']);
    expect(found.map((l) => [l.href, l.text])).toEqual([['b.md', '']]);
  });

  it('cuts long context at words', () => {
    const [l] = links(`${'word '.repeat(60)}[here](x.md)${' more'.repeat(60)}`);
    expect(l?.before).toMatch(/^…word (word )+$/);
    expect(l?.after).toMatch(/^( more)+…$/);
    expect(l?.before.length).toBeLessThanOrEqual(72);
    expect(l?.after.length).toBeLessThanOrEqual(72);
  });

  it('stays fast on hostile input and keeps a bounded number of links', () => {
    const start = performance.now();
    extractOutline(`<div>\n${'<a '.repeat(100_000)}`);
    extractOutline(`<div>\n${'<'.repeat(200_000)}`);
    expect(links('[a](a.md) '.repeat(6000))).toHaveLength(5000);
    expect(performance.now() - start).toBeLessThan(3000);
  });
});
