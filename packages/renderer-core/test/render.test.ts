import { describe, expect, it } from 'vitest';
import { extractOutline, render } from '../src/index';
import { dom, fixture } from './helpers';

const ctx = { filePath: '/docs/rendering-sample.md' };

describe('render: the rendering sample', () => {
  it('matches the snapshot', async () => {
    const r = await render(fixture('rendering-sample.md'), ctx);
    expect(r.html).toMatchSnapshot();
  });

  it('renders headings h1 to h4 with GitHub-style ids and returns the outline', async () => {
    const r = await render(fixture('rendering-sample.md'), ctx);
    const el = dom(r.html);
    expect(el.querySelector('h1')?.id).toBe('rendering-sample');
    expect(el.querySelector('h2#lists')).not.toBeNull();
    expect(el.querySelector('h3#task-list')).not.toBeNull();
    expect(el.querySelector('h4#environment-flags')).not.toBeNull();
    expect(r.title).toBe('Rendering sample');
    expect(r.toc.map((h) => [h.level, h.id])).toEqual([
      [1, 'rendering-sample'],
      [2, 'lists'],
      [3, 'task-list'],
      [2, 'code'],
      [4, 'environment-flags'],
      [2, 'diagrams'],
      [2, 'quotes-and-images'],
    ]);
  });

  it('puts the front-matter strip right under the title', async () => {
    const r = await render(fixture('rendering-sample.md'), ctx);
    const strip = dom(r.html).querySelector('h1 + .fm');
    expect([...(strip?.querySelectorAll('span') ?? [])].map((s) => s.textContent)).toEqual([
      'owner: platform-team',
      'updated: 2026-11-18',
      'tags: runbook, deploy',
    ]);
    expect(r.frontMatter.data?.['owner']).toBe('platform-team');
  });

  it('keeps line numbers after front matter so data-line matches the file', async () => {
    const r = await render(fixture('rendering-sample.md'), ctx);
    expect(dom(r.html).querySelector('h1')?.getAttribute('data-line')).toBe('7');
  });

  it('renders nested ordered and unordered lists', async () => {
    const el = dom((await render(fixture('rendering-sample.md'), ctx)).html);
    expect(el.querySelector('ol > li > ul > li')?.textContent).toBe('Wait for the pipeline.');
    expect(el.querySelector('ul > li > ul > li > ul > li')?.textContent).toBe('Deeper item');
  });

  it('renders read-only task lists with the design checkbox icons', async () => {
    const el = dom((await render(fixture('rendering-sample.md'), ctx)).html);
    const list = el.querySelector('ul.tasks');
    expect(list).not.toBeNull();
    const items = [...(list?.querySelectorAll('li.task') ?? [])];
    expect(items).toHaveLength(3);
    expect(items.map((li) => li.querySelector('svg')?.getAttribute('aria-label'))).toEqual([
      'Done',
      'Done',
      'Not done',
    ]);
    expect(items[2]?.textContent).toBe('Release notes drafted');
    expect(el.querySelector('input')).toBeNull();
  });

  it('only marks a list .tasks when every item is a task', async () => {
    const el = dom((await render('- [ ] one\n- two\n')).html);
    expect(el.querySelector('ul.tasks')).toBeNull();
    expect(el.querySelectorAll('li.task')).toHaveLength(1);
  });

  it('wraps tables for horizontal scrolling', async () => {
    const el = dom((await render(fixture('rendering-sample.md'), ctx)).html);
    expect(el.querySelector('.tablewrap > table > thead > tr > th')?.textContent).toBe('Flag');
  });

  it('renders fenced code with a language label, copy button and syntax classes', async () => {
    const el = dom((await render(fixture('rendering-sample.md'), ctx)).html);
    const blocks = [...el.querySelectorAll('.code')];
    expect(blocks.map((b) => b.querySelector('.code-lang')?.textContent)).toEqual(['bash', 'yaml', 'text']);
    const bash = blocks[0];
    expect(bash?.querySelector('button.copy[aria-label="Copy code"]')).not.toBeNull();
    expect(bash?.querySelector('pre.code-body > code')?.textContent).toContain('git tag v2.4.0');
    expect(bash?.querySelector('.c')?.textContent).toBe('# tag and push');
    expect(bash?.querySelector('.k')?.textContent?.trim()).toBe('git');
    expect(bash?.querySelector('.f')?.textContent?.trim()).toBe('--env');
    const yaml = blocks[1];
    expect(yaml?.querySelector('.k')?.textContent).toBe('service');
    expect(yaml?.querySelector('.s')?.textContent).toBe('orders-api');
  });

  it('falls back to escaped text for unknown languages', async () => {
    const el = dom((await render('```nosuchlang\n<b>x</b>\n```\n')).html);
    expect(el.querySelector('.code-lang')?.textContent).toBe('nosuchlang');
    expect(el.querySelector('code')?.textContent).toBe('<b>x</b>');
    expect(el.querySelector('code b')).toBeNull();
  });

  it('renders inline code and plain blockquotes', async () => {
    const el = dom((await render(fixture('rendering-sample.md'), ctx)).html);
    expect(el.querySelector('p code')?.textContent).toBe('inline code');
    expect(el.querySelector('blockquote > p')?.textContent).toContain('A late release is cheaper');
  });

  it('turns GitHub alerts into callouts in the note and warn palettes', async () => {
    const el = dom((await render(fixture('rendering-sample.md'), ctx)).html);
    const callouts = [...el.querySelectorAll('.callout')];
    expect(callouts.map((c) => c.className)).toEqual([
      'callout note note',
      'callout note tip',
      'callout note important',
      'callout warn warning',
      'callout warn caution',
    ]);
    expect(callouts.map((c) => c.querySelector('.callout-title')?.textContent)).toEqual([
      'Note',
      'Tip',
      'Important',
      'Warning',
      'Caution',
    ]);
    expect(callouts[0]?.textContent).not.toContain('[!NOTE]');
    expect(callouts[0]?.querySelector('svg')).not.toBeNull();
  });

  it('keeps alert content that starts on the marker line', async () => {
    const el = dom((await render('> [!WARNING]\n> Careful.\n>\n> Second paragraph.\n')).html);
    const body = el.querySelector('.callout.warn .callout-body');
    expect([...(body?.querySelectorAll('p') ?? [])].map((p) => p.textContent)).toEqual([
      'Warning',
      'Careful.',
      'Second paragraph.',
    ]);
  });

  it('leaves an unknown alert kind as a blockquote', async () => {
    const el = dom((await render('> [!FOO]\n> text\n')).html);
    expect(el.querySelector('.callout')).toBeNull();
    expect(el.querySelector('blockquote')).not.toBeNull();
  });

  it('renders a lone image with a title as a figure with a caption', async () => {
    const el = dom((await render(fixture('rendering-sample.md'), ctx)).html);
    const fig = el.querySelector('figure');
    expect(fig?.querySelector('img')?.getAttribute('alt')).toBe('Release calendar with the change freeze shaded');
    expect(fig?.querySelector('figcaption')?.textContent).toBe('Releases this month, with the change freeze shaded.');
  });

  it('links footnotes both ways', async () => {
    const el = dom((await render(fixture('rendering-sample.md'), ctx)).html);
    const ref = el.querySelector('sup.footnote-ref a');
    expect(ref?.getAttribute('href')).toBe('#fn1');
    expect(ref?.id).toBe('fnref1');
    expect(ref?.textContent).toBe('1');
    const back = el.querySelector('section.footnotes li#fn1 a.footnote-backref');
    expect(back?.getAttribute('href')).toBe('#fnref1');
  });

  it('expands [[_TOC_]] into a nested contents block', async () => {
    const el = dom((await render(fixture('rendering-sample.md'), ctx)).html);
    const nav = el.querySelector('nav.toc-inline');
    expect(nav?.querySelector('div')?.textContent).toBe('Contents');
    expect([...(nav?.querySelectorAll(':scope > ul > li > a') ?? [])].map((a) => a.getAttribute('href'))).toEqual([
      '#lists',
      '#code',
      '#diagrams',
      '#quotes-and-images',
    ]);
    // h4 under an h2 nests one level, never as <ul><ul>.
    expect(nav?.querySelector('ul > ul')).toBeNull();
    expect(nav?.querySelector('li > ul > li > a[href="#environment-flags"]')).not.toBeNull();
  });

  it('sends fenced and ::: mermaid blocks to one renderer', async () => {
    const r = await render(fixture('rendering-sample.md'), ctx);
    const blocks = [...dom(r.html).querySelectorAll('.mermaid > pre.mermaid-src')];
    expect(r.mermaidCount).toBe(2);
    expect(blocks.map((b) => b.textContent?.split('\n')[0])).toEqual(['graph LR', 'graph TD']);
    expect(blocks[1]?.textContent).toContain('A[Staging checks] -->|pass| B[Promote]');
  });

  it('reports zero diagrams for a document without Mermaid', async () => {
    expect((await render('# Hi\n')).mermaidCount).toBe(0);
  });
});

describe('render: links', () => {
  it('classifies internal, external, anchor and blocked links', async () => {
    const md = '[a](./other.md) [b](https://example.com) [c](#top) [d](mailto:x@y.z) [e](ftp://x)';
    const links = [...dom((await render(md, { filePath: '/docs/sub/page.md' })).html).querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('data-link'))).toEqual([
      'internal',
      'external',
      'anchor',
      'blocked',
      'blocked',
    ]);
    expect(links[0]?.getAttribute('data-target')).toBe('/docs/sub/other.md');
    expect(links[1]?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(links[3]?.hasAttribute('href')).toBe(false);
  });

  it('marks links the host reports as broken', async () => {
    const r = await render('[x](missing.md#part)', {
      resolveLink: () => ({ kind: 'broken', target: '/missing.md', anchor: 'part' }),
    });
    const a = dom(r.html).querySelector('a');
    expect(a?.classList.contains('broken')).toBe(true);
    expect(a?.getAttribute('data-target')).toBe('/missing.md');
    expect(a?.getAttribute('data-anchor')).toBe('part');
  });
});

describe('render: front matter', () => {
  it('shows no strip without front matter', async () => {
    const r = await render('# Title\n');
    expect(dom(r.html).querySelector('.fm')).toBeNull();
    expect(r.frontMatter.data).toBeNull();
  });

  it('hides the strip and reports the error when YAML is invalid', async () => {
    const r = await render('---\nkey: [unclosed\n---\n# Title\n');
    expect(dom(r.html).querySelector('.fm')).toBeNull();
    expect(r.frontMatter.error).toBeTruthy();
    expect(dom(r.html).querySelector('h1')?.textContent).toBe('Title');
  });

  it('puts the strip at the top when the document has no leading h1', async () => {
    const r = await render('---\na: 1\n---\nIntro.\n');
    expect(dom(r.html).firstElementChild?.className).toBe('fm');
  });
});

describe('render: block fingerprints', () => {
  it('finds the first changed block after an edit', async () => {
    const before = await render('# T\n\nOne.\n\nTwo.\n\nThree.\n');
    const after = await render('# T\n\nOne.\n\nTwo, edited.\n\nThree.\n');
    const i = after.blocks.findIndex((b, k) => b.hash !== before.blocks[k]?.hash);
    expect(after.blocks[i]?.line).toBe(5);
    expect(dom(after.html).querySelector('[data-line="5"]')?.textContent).toBe('Two, edited.');
  });
});

describe('extractOutline', () => {
  it('returns the same heading ids as render, and searchable text, without a DOM-dependent step', async () => {
    const md = fixture('rendering-sample.md');
    const outline = extractOutline(md);
    const r = await render(md, ctx);
    expect(outline.headings).toEqual(r.toc);
    expect(outline.title).toBe('Rendering sample');
    expect(outline.text).toContain('Deploys are blocked during a change freeze');
    expect(outline.text).toContain('git push origin v2.4.0');
    expect(outline.text).not.toContain('owner: platform-team');
    // Link text joins its sentence without stray spaces before punctuation.
    expect(outline.text).toContain('Back to the top.');
  });
});
