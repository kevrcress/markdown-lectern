import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { render } from '../src/index';
import { buildTree, gitHubWikiChromeFile, isGitHubWiki, isHomePage, WikiIndex } from '../src/wiki';
import { dom, FIXTURES, listFolder, SAMPLE_WIKI } from './helpers';

const ROOT = join(FIXTURES, 'github-wiki').replace(/\\/g, '/');
const { listing, files, orders } = listFolder(ROOT);
const index = new WikiIndex(ROOT, files);
const toUrl = (abs: string): string => `lectern-asset://local${abs}`;

async function renderPage(rel: string, text = readFileSync(`${ROOT}/${rel}`, 'utf8')): Promise<HTMLElement> {
  const r = await render(text, {
    filePath: `${ROOT}/${rel}`,
    resolveLink: (href) => index.resolveLink(href, rel),
    resolveImage: (src) => index.resolveImage(src, rel, toUrl),
  });
  return dom(r.html);
}

describe('GitHub wiki detection', () => {
  it('knows a GitHub wiki from its Home page or chrome, and an Azure DevOps wiki by its .order', () => {
    expect(isGitHubWiki(files)).toBe(true);
    expect(index.github).toBe(true);
    expect(isGitHubWiki(['Home.md', 'Other.md'])).toBe(true);
    expect(isGitHubWiki(['Notes.md', '_Sidebar.md'])).toBe(true);
    expect(isGitHubWiki(['Home.md', '.order'])).toBe(false);
    expect(isGitHubWiki(['docs/Home.md', 'README.md'])).toBe(false);
    expect(isGitHubWiki(listFolder(SAMPLE_WIKI).files)).toBe(false);
    expect(isHomePage('home.markdown')).toBe(true);
    expect(isHomePage('guides/Home.md')).toBe(false);
  });

  it('finds the sidebar and footer at the root only', () => {
    expect(gitHubWikiChromeFile(files, 'sidebar')).toBe('_Sidebar.md');
    expect(gitHubWikiChromeFile(files, 'footer')).toBe('_Footer.md');
    expect(gitHubWikiChromeFile(['guides/_Sidebar.md'], 'sidebar')).toBeNull();
  });

  it('lists Home first, and leaves the chrome out of the tree', () => {
    const titles = buildTree(listing, orders, { homeFirst: true }).map((n) => n.title);
    expect(titles[0]).toBe('Home');
    expect(titles).not.toContain('_Sidebar');
    expect(buildTree(listing, orders).map((n) => n.title)[0]).toBe('Getting Started');
  });
});

describe('GitHub wiki links', () => {
  it('resolves bare page names anywhere in a GitHub wiki, but only beside the page elsewhere', () => {
    expect(index.resolveLink('Deep-Page', 'Home.md')).toEqual({
      kind: 'internal',
      target: `${ROOT}/guides/Deep-Page.md`,
    });
    expect(index.resolveLink('Home', 'guides/Deep-Page.md')).toEqual({ kind: 'internal', target: `${ROOT}/Home.md` });
    const plain = new WikiIndex(ROOT, files, { github: false });
    expect(plain.resolveLink('Deep-Page', 'Home.md').kind).toBe('broken');
  });

  it('renders [[Page]], [[text|Page]], [[Page#Heading]], external and missing pages as links', async () => {
    const el = await renderPage('Home.md');
    const links = [...el.querySelectorAll('a')].map((a) => ({
      text: a.textContent,
      kind: a.getAttribute('data-link'),
      target: a.getAttribute('data-target'),
      anchor: a.getAttribute('data-anchor'),
      href: a.getAttribute('href'),
    }));
    expect(links).toContainEqual(
      expect.objectContaining({ text: 'Getting Started', kind: 'internal', target: `${ROOT}/Getting-Started.md` }),
    );
    expect(links).toContainEqual(
      expect.objectContaining({ text: 'deployment guide', kind: 'internal', target: `${ROOT}/guides/Deep-Page.md` }),
    );
    expect(links).toContainEqual(
      expect.objectContaining({
        text: 'Install the tool first',
        target: `${ROOT}/Getting-Started.md`,
        anchor: 'install-the-tool',
      }),
    );
    expect(links).toContainEqual(expect.objectContaining({ text: 'Missing Page', kind: 'broken' }));
    expect(links).toContainEqual(
      expect.objectContaining({ text: 'Project site', kind: 'external', href: 'https://example.com/docs' }),
    );
    expect(el.querySelector('code')?.textContent).toBe('[[Not a link]]');
  });

  it('leaves an ordinary link whose text is in brackets alone', async () => {
    const el = await renderPage(
      'Home.md',
      'See [[1]](https://askubuntu.com/a/446484) and [[2]][ref].\n\n[ref]: https://example.com\n',
    );
    const links = [...el.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')]);
    expect(links).toEqual([
      ['[1]', 'https://askubuntu.com/a/446484'],
      ['[2]', 'https://example.com'],
    ]);
  });

  it('embeds [[image.png]] as an image', async () => {
    const el = await renderPage('Home.md');
    expect(el.querySelector('img')?.getAttribute('src')).toBe(toUrl(`${ROOT}/images/logo.png`));
  });

  it('leaves [[_TOC_]] to the Azure DevOps contents block, and plain brackets alone', async () => {
    const el = await renderPage(
      'Getting-Started.md',
      '[[_TOC_]]\n\n## One\n\nA [single] bracket and [[ ]] empty ones.\n',
    );
    expect(el.querySelector('nav.toc-inline a[href="#one"]')).not.toBeNull();
    expect(el.textContent).toContain('[[ ]]');
    expect(el.querySelectorAll('a[data-link="internal"], a.broken')).toHaveLength(0);
  });
});
