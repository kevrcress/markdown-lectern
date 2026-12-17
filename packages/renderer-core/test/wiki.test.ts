import { describe, expect, it } from 'vitest';
import { render } from '../src/index';
import { normalize, dirname, join } from '../src/path';
import {
  buildTree,
  decodeAdoName,
  encodeAdoName,
  flattenPages,
  parseOrder,
  pathToPage,
  WikiIndex,
  wikiTitle,
  type WikiNode,
} from '../src/wiki';
import { dom, listFolder, SAMPLE_WIKI } from './helpers';
import { readFileSync } from 'node:fs';

const { listing, files, orders } = listFolder(SAMPLE_WIKI);
const tree = buildTree(listing, orders);
const index = new WikiIndex(SAMPLE_WIKI, files);
const toUrl = (abs: string): string => `lectern-asset://local${abs}`;

function titles(nodes: readonly WikiNode[]): string[] {
  return nodes.map((n) => n.title);
}

function find(nodes: readonly WikiNode[], title: string): WikiNode | undefined {
  return nodes.find((n) => n.title === title);
}

describe('Azure DevOps names', () => {
  it.each([
    ['Getting-Started.md', 'Getting Started'],
    ['On%2Dcall-handbook.md', 'On-call handbook'],
    ['Q%3A-and-A', 'Q: and A'],
    ['ADR-001-Use-Markdown.md', 'ADR 001 Use Markdown'],
    ['Plain', 'Plain'],
    ['Already spaced-out.md', 'Already spaced-out'],
    ['bad%ZZescape', 'bad%ZZescape'],
  ])('%s → %s', (name, title) => {
    expect(decodeAdoName(name)).toBe(title);
  });

  it('encodes titles back to file names', () => {
    expect(encodeAdoName('On-call handbook')).toBe('On%2Dcall-handbook');
    expect(decodeAdoName(encodeAdoName('Q: and A-ish'))).toBe('Q: and A-ish');
  });

  it('parses .order files', () => {
    expect(parseOrder('Home\r\n\n  Getting-Started  \n# comment\n')).toEqual(['Home', 'Getting-Started']);
  });

  it('titles the wiki root', () => {
    expect(wikiTitle('platform-docs.wiki')).toBe('platform docs');
    expect(wikiTitle('sample-wiki')).toBe('sample wiki');
  });
});

describe('page tree', () => {
  it('orders root pages by .order, then alphabetically', () => {
    expect(titles(tree)).toEqual([
      'Home',
      'Getting Started',
      'Architecture',
      'Runbooks',
      'Decisions',
      'Appendix',
      'Glossary',
    ]);
  });

  it('merges a page with its same-named folder into one node with children', () => {
    const arch = find(tree, 'Architecture');
    expect(arch?.page).toBe('Architecture.md');
    expect(arch?.dir).toBe('Architecture');
    expect(titles(arch?.children ?? [])).toEqual(['Message bus', 'Data stores']);
  });

  it('decodes encoded names and follows nested .order files', () => {
    const runbooks = find(tree, 'Runbooks');
    expect(titles(runbooks?.children ?? [])).toEqual(['Deploying a service', 'Rolling back', 'On-call handbook']);
    expect(runbooks?.children[2]?.page).toBe('Runbooks/On%2Dcall-handbook.md');
  });

  it('keeps a folder without a page as a folder node', () => {
    const decisions = find(tree, 'Decisions');
    expect(decisions?.page).toBeUndefined();
    expect(decisions?.dir).toBe('Decisions');
    expect(titles(decisions?.children ?? [])).toEqual(['ADR 001 Use Markdown']);
  });

  it('hides .attachments and folders with no Markdown', () => {
    expect(find(tree, 'images')).toBeUndefined();
    expect(tree.some((n) => n.id.startsWith('.attachments'))).toBe(false);
  });

  it('flattens pages in tree order and finds the path to a page', () => {
    expect(flattenPages(tree).map((n) => n.page)).toContain('Runbooks/Rolling-back.md');
    expect(pathToPage(tree, 'Runbooks/Rolling-back.md')).toEqual(['Runbooks.md', 'Runbooks/Rolling-back.md']);
    expect(pathToPage(tree, 'nope.md')).toEqual([]);
  });
});

describe('wiki links', () => {
  const abs = (rel: string): string => `${SAMPLE_WIKI}/${rel}`;

  it.each([
    ['/Getting-Started', 'Home.md', 'Getting-Started.md'],
    ['./Runbooks/Deploying-a-service.md', 'Home.md', 'Runbooks/Deploying-a-service.md'],
    ['/Runbooks/On%2Dcall-handbook', 'Home.md', 'Runbooks/On%2Dcall-handbook.md'],
    ['/Runbooks/On-call%20handbook', 'Home.md', 'Runbooks/On%2Dcall-handbook.md'],
    ['/Architecture/Message%20bus', 'Home.md', 'Architecture/Message-bus.md'],
    ['Rolling-back', 'Runbooks/Deploying-a-service.md', 'Runbooks/Rolling-back.md'],
    ['On%2Dcall-handbook.md', 'Runbooks/Deploying-a-service.md', 'Runbooks/On%2Dcall-handbook.md'],
    ['../Runbooks/Deploying-a-service.md', 'Architecture/Message-bus.md', 'Runbooks/Deploying-a-service.md'],
    ['/runbooks/rolling-back.MD', 'Home.md', 'Runbooks/Rolling-back.md'],
    ['Architecture/Data-stores', 'Architecture.md', 'Architecture/Data-stores.md'],
  ])('%s from %s → %s', (href, from, target) => {
    expect(index.resolveLink(href, from)).toEqual({ kind: 'internal', target: abs(target) });
  });

  it('keeps the heading anchor', () => {
    expect(index.resolveLink('Glossary.md#tooling', 'Home.md')).toEqual({
      kind: 'internal',
      target: abs('Glossary.md'),
      anchor: 'tooling',
    });
  });

  it('reports links to pages that do not exist as broken', () => {
    expect(index.resolveLink('/Runbooks/Escalation-matrix.md', 'Runbooks/On%2Dcall-handbook.md')).toEqual({
      kind: 'broken',
      target: '/Runbooks/Escalation-matrix.md',
    });
    expect(index.resolveLink('/Architecture/Message%2Dbus', 'Home.md').kind).toBe('broken');
    expect(index.resolveLink('../../outside.md', 'Runbooks/Rolling-back.md').kind).toBe('broken');
  });

  it('treats non-Markdown files as assets', () => {
    expect(index.resolveLink('/.attachments/release-calendar.png', 'Home.md')).toEqual({
      kind: 'asset',
      target: abs('.attachments/release-calendar.png'),
    });
  });

  it('passes external, anchor and blocked links through', () => {
    expect(index.resolveLink('https://example.com', 'Home.md').kind).toBe('external');
    expect(index.resolveLink('#top', 'Home.md')).toEqual({ kind: 'anchor', anchor: 'top' });
    expect(index.resolveLink('mailto:a@b.c', 'Home.md').kind).toBe('blocked');
  });

  it('builds breadcrumbs from decoded names', () => {
    expect(index.crumbs('Runbooks/On%2Dcall-handbook.md')).toEqual(['Runbooks', 'On-call handbook']);
  });

  it('maps absolute paths to and from wiki-relative ones', () => {
    expect(index.rel(abs('Runbooks/Rolling-back.md'))).toBe('Runbooks/Rolling-back.md');
    expect(index.rel('/somewhere/else.md')).toBeNull();
  });
});

describe('wiki images', () => {
  it('resolves /.attachments from the root', () => {
    expect(index.resolveImage('/.attachments/release-calendar.png', 'Runbooks/Deploying-a-service.md', toUrl)).toEqual({
      kind: 'local',
      url: toUrl(`${SAMPLE_WIKI}/.attachments/release-calendar.png`),
      path: `${SAMPLE_WIKI}/.attachments/release-calendar.png`,
    });
  });

  it('resolves relative paths from the page, and .attachments/ from the root as a fallback', () => {
    expect(index.resolveImage('images/architecture-overview.png', 'Architecture.md', toUrl).kind).toBe('local');
    expect(index.resolveImage('.attachments/release-calendar.png', 'Runbooks/Rolling-back.md', toUrl).kind).toBe(
      'local',
    );
  });

  it('reports missing images', () => {
    expect(index.resolveImage('.attachments/pager-flow.png', 'Runbooks/On%2Dcall-handbook.md', toUrl)).toEqual({
      kind: 'missing',
      path: '.attachments/pager-flow.png',
    });
  });
});

describe('rendering wiki pages end to end', () => {
  async function renderPage(rel: string): Promise<HTMLElement> {
    const md = readFileSync(`${SAMPLE_WIKI}/${rel}`, 'utf8');
    const r = await render(md, {
      filePath: `${SAMPLE_WIKI}/${rel}`,
      resolveLink: (href) => index.resolveLink(href, rel),
      resolveImage: (src) => index.resolveImage(src, rel, toUrl),
    });
    return dom(r.html);
  }

  it('renders a page with [[_TOC_]], ::: mermaid, an attachment and working links', async () => {
    const el = await renderPage('Runbooks/Deploying-a-service.md');
    expect(el.querySelector('nav.toc-inline a[href="#verify"]')).not.toBeNull();
    expect(el.querySelector('.mermaid pre')?.textContent).toContain('Tag --> Staging');
    expect(el.querySelector('figure img')?.getAttribute('src')).toBe(
      toUrl(`${SAMPLE_WIKI}/.attachments/release-calendar.png`),
    );
    const links = [...el.querySelectorAll('a[data-link="internal"]')].map((a) => a.getAttribute('data-target'));
    expect(links).toContain(`${SAMPLE_WIKI}/Runbooks/Rolling-back.md`);
    expect(links).toContain(`${SAMPLE_WIKI}/Runbooks/On%2Dcall-handbook.md`);
    expect(links).toContain(`${SAMPLE_WIKI}/Architecture/Message-bus.md`);
    expect(el.querySelector('a.broken')).toBeNull();
  });

  it('renders the broken link and missing image states', async () => {
    const el = await renderPage('Runbooks/On%2Dcall-handbook.md');
    const broken = el.querySelector('a.broken');
    expect(broken?.textContent).toBe('escalation matrix');
    expect(broken?.getAttribute('data-target')).toBe('/Runbooks/Escalation-matrix.md');
    expect(el.querySelector('.missing code')?.textContent).toBe('.attachments/pager-flow.png');
  });

  it('resolves every link on the home page', async () => {
    const el = await renderPage('Home.md');
    const kinds = [...el.querySelectorAll('a')].map((a) => a.getAttribute('data-link'));
    expect(kinds.every((k) => k === 'internal')).toBe(true);
    expect(kinds).toHaveLength(7);
  });
});

describe('path helpers', () => {
  it('normalizes POSIX and Windows-style paths', () => {
    expect(normalize('/a/b/../c/./d')).toBe('/a/c/d');
    expect(normalize('C:/a/../b')).toBe('C:/b');
    expect(normalize('C:\\a\\b')).toBe('C:/a/b');
    expect(normalize('/../x')).toBe('/x');
    expect(normalize('a/../../x')).toBe('../x');
    expect(dirname('C:/x.md')).toBe('C:/');
    expect(dirname('/x.md')).toBe('/');
    expect(join('/a', '../b', 'c.md')).toBe('/b/c.md');
  });
});

describe('Markdown extensions', () => {
  it('uses one list everywhere: md, markdown, mdown and mkd', async () => {
    const { MARKDOWN_FILE, isMarkdownFile, stripMarkdownExt } = await import('../src/wiki/index');
    for (const name of ['a.md', 'b.MARKDOWN', 'c.mdown', 'd.mkd']) {
      expect(isMarkdownFile(name), name).toBe(true);
      expect(MARKDOWN_FILE.test(name), name).toBe(true);
      expect(stripMarkdownExt(name), name).toBe(name.slice(0, name.indexOf('.')));
    }
    for (const name of ['a.txt', 'b.md.bak', 'c.mkdn']) expect(isMarkdownFile(name), name).toBe(false);
  });
});

describe('hidden folders in the tree', () => {
  it('are left out by default and shown on request; .attachments never', async () => {
    const { buildTree, flattenPages } = await import('../src/wiki/index');
    const listing = [
      { path: 'Home.md', kind: 'file' as const },
      { path: '.claude', kind: 'dir' as const },
      { path: '.claude/skills', kind: 'dir' as const },
      { path: '.claude/skills/review', kind: 'dir' as const },
      { path: '.claude/skills/review/SKILL.md', kind: 'file' as const },
      { path: '.attachments', kind: 'dir' as const },
      { path: '.attachments/notes.md', kind: 'file' as const },
    ];
    const pages = (showHidden: boolean): string[] =>
      flattenPages(buildTree(listing, {}, { showHidden })).map((n) => n.page ?? '');
    expect(pages(false)).toEqual(['Home.md']);
    expect(pages(true)).toContain('.claude/skills/review/SKILL.md');
    expect(pages(true)).not.toContain('.attachments/notes.md');
  });

  it('leave out GitHub wiki chrome (_Sidebar, _Footer, _Header) unless hidden pages are shown', async () => {
    const { buildTree, flattenPages, isGitHubWikiChrome } = await import('../src/wiki/index');
    const listing = [
      { path: 'Home.md', kind: 'file' as const },
      { path: '_Sidebar.md', kind: 'file' as const },
      { path: '_footer.markdown', kind: 'file' as const },
      { path: 'Guides', kind: 'dir' as const },
      { path: 'Guides/_Header.md', kind: 'file' as const },
      { path: 'Guides/_Notes.md', kind: 'file' as const },
    ];
    const pages = (showHidden: boolean): string[] =>
      flattenPages(buildTree(listing, {}, { showHidden })).map((n) => n.page ?? '');
    expect(pages(false)).toEqual(['Guides/_Notes.md', 'Home.md']);
    expect(pages(true)).toEqual(expect.arrayContaining(['_Sidebar.md', '_footer.markdown', 'Guides/_Header.md']));
    expect(isGitHubWikiChrome('Guides/_Header.md')).toBe(true);
    expect(isGitHubWikiChrome('_Sidebar-Old.md')).toBe(false);
    expect(isGitHubWikiChrome('_Sidebar.txt')).toBe(false);
  });
});

describe('README as folder page', () => {
  const listing = [
    { path: 'README.md', kind: 'file' as const },
    { path: 'Overview.md', kind: 'file' as const },
    { path: 'guides', kind: 'dir' as const },
    { path: 'guides/README.md', kind: 'file' as const },
    { path: 'guides/setup.md', kind: 'file' as const },
    { path: 'notes', kind: 'dir' as const },
    { path: 'notes/index.md', kind: 'file' as const },
    { path: 'Runbooks.md', kind: 'file' as const },
    { path: 'Runbooks', kind: 'dir' as const },
    { path: 'Runbooks/README.md', kind: 'file' as const },
    { path: 'Runbooks/deploy.md', kind: 'file' as const },
  ];
  const files = listing.filter((e) => e.kind === 'file').map((e) => e.path);
  const on = buildTree(listing, {}, { readmeAsPage: true });
  const off = buildTree(listing, {});
  const byTitle = (nodes: readonly WikiNode[], t: string): WikiNode | undefined => nodes.find((n) => n.title === t);

  it('makes a folder’s README its page, and an index when there is no README', () => {
    const guides = byTitle(on, 'guides');
    expect(guides?.page).toBe('guides/README.md');
    expect(titles(guides?.children ?? [])).toEqual(['setup']);
    // A folder whose only page is its index becomes a plain page named after the folder.
    expect(byTitle(on, 'notes')).toMatchObject({ page: 'notes/index.md', children: [] });
  });

  it('lets an Azure DevOps Folder.md win, and lists the README under it as before', () => {
    const runbooks = byTitle(on, 'Runbooks');
    expect(runbooks?.page).toBe('Runbooks.md');
    expect(titles(runbooks?.children ?? [])).toEqual(['deploy', 'README']);
  });

  it('puts the root README first unless a root .order decides', () => {
    expect(titles(on)[0]).toBe('README');
    expect(titles(buildTree(listing, { '': 'Overview\n' }, { readmeAsPage: true }))[0]).toBe('Overview');
  });

  it('leaves everything as it was when the setting is off', () => {
    expect(byTitle(off, 'guides')?.page).toBeUndefined();
    expect(titles(byTitle(off, 'guides')?.children ?? [])).toEqual(['README', 'setup']);
  });

  it('resolves links to a folder to its README, and titles the README by its folder', () => {
    const index = new WikiIndex('/w', files, { readmeAsPage: true });
    expect(index.resolveLink('guides/', 'Overview.md')).toEqual({ kind: 'internal', target: '/w/guides/README.md' });
    expect(index.resolveLink('../notes', 'guides/setup.md')).toEqual({ kind: 'internal', target: '/w/notes/index.md' });
    expect(index.crumbs('guides/README.md')).toEqual(['guides']);
    expect(index.crumbs('Runbooks/README.md')).toEqual(['Runbooks', 'README']);
    const plain = new WikiIndex('/w', files);
    expect(plain.resolveLink('guides/', 'Overview.md').kind).toBe('broken');
    expect(plain.crumbs('guides/README.md')).toEqual(['guides', 'README']);
  });
});
