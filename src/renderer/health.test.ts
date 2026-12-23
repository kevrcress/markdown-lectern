import { WikiIndex } from '@lectern/renderer-core/wiki';
import { describe, expect, it } from 'vitest';
import type { PageHealth, WikiHealth } from '../shared/api';
import { healthPages, markOf, monthsBefore, sortPages } from './health';
import type { WikiView } from './state/wikis.svelte';

const NOW = new Date(2026, 11, 23).getTime();

function view(files: string[], orders: Record<string, string> = {}): WikiView {
  return {
    index: new WikiIndex('/wiki', files, { readmeAsPage: true }),
    snapshot: { orders },
    chrome: { sidebar: null, footer: null },
  } as unknown as WikiView;
}

const page = (rel: string, more: Partial<PageHealth> = {}): PageHealth => ({
  path: `/wiki/${rel}`,
  mtimeMs: NOW,
  linked: false,
  problems: [],
  ...more,
});
const health = (...pages: PageHealth[]): WikiHealth => ({
  pages,
  indexing: false,
  incomplete: false,
  unchecked: false,
});

describe('wiki health', () => {
  it('calls a page an orphan when nothing links to it, lists it or opens on it', () => {
    const files = ['Home.md', 'Linked.md', 'Listed-page.md', 'Loose.md', 'guides/README.md', 'guides/Deep.md'];
    const v = view(files, { '': 'Home\nlisted-page.md\nguides\n', guides: 'Other' });
    const pages = files.map((f) => page(f, { linked: f === 'Linked.md' }));
    const found = healthPages(health(...pages), v, '/wiki/Home.md', 12, NOW);
    expect(found.filter((p) => p.orphan).map((p) => [p.title, p.where])).toEqual([
      ['Loose', ''],
      ['Deep', 'guides'],
    ]);
  });

  it('marks pages older than the setting, unless it is 0', () => {
    const v = view(['a.md', 'b.md', 'c.md']);
    const h = health(
      page('a.md', { mtimeMs: new Date(2025, 11, 22).getTime() }),
      page('b.md', { mtimeMs: new Date(2025, 11, 24).getTime() }),
      page('c.md', { mtimeMs: null }),
    );
    expect(healthPages(h, v, null, 12, NOW).map((p) => p.stale)).toEqual([true, false, false]);
    expect(healthPages(h, v, null, 0, NOW).some((p) => p.stale)).toBe(false);
    expect(new Date(monthsBefore(new Date(2026, 2, 31).getTime(), 1))).toEqual(new Date(2026, 1, 28));
  });

  it('sorts pages, and marks each with its most pressing problem', () => {
    const image = { kind: 'image', ref: 'x.png', target: 'x.png', text: '', before: '', after: '' } as const;
    const h = health(
      page('b.md', { mtimeMs: 2, problems: [image] }),
      page('a.md', { mtimeMs: null, linked: true }),
      page('c.md', { mtimeMs: 1, linked: true }),
      page('d.md', { mtimeMs: NOW }),
    );
    const pages = healthPages(h, view(['a.md', 'b.md', 'c.md', 'd.md']), null, 12, NOW);
    expect(pages.map(markOf)).toEqual(['broken', null, 'stale', 'orphan']);
    const names = (key: 'title' | 'changed', reverse: boolean): string =>
      sortPages(pages, key, reverse)
        .map((p) => p.title)
        .join('');
    expect(names('title', false)).toBe('abcd');
    expect(names('title', true)).toBe('dcba');
    expect(names('changed', false)).toBe('cbda');
    expect(names('changed', true)).toBe('dbca');
  });
});
