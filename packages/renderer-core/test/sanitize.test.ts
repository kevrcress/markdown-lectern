import { describe, expect, it } from 'vitest';
import { render } from '../src/index';
import { dom, fixture } from './helpers';

describe('sanitize: hostile documents', () => {
  it('strips scripts, event handlers, frames, styles and forms', async () => {
    const { html } = await render(fixture('malicious.md'), { filePath: '/docs/malicious.md' });
    const el = dom(html);
    for (const tag of ['script', 'iframe', 'style', 'form', 'input', 'object', 'embed']) {
      expect(el.querySelector(tag), tag).toBeNull();
    }
    for (const node of el.querySelectorAll('*')) {
      for (const attr of node.getAttributeNames()) {
        expect(attr.startsWith('on'), `${node.tagName} ${attr}`).toBe(false);
        // A dangerous scheme may survive as inert text, never as an attribute value.
        expect(node.getAttribute(attr), `${node.tagName} ${attr}`).not.toMatch(
          /^\s*(javascript|vbscript|data:text|file):/i,
        );
      }
      expect(node.hasAttribute('style'), node.tagName).toBe(false);
    }
    expect(html).not.toContain('window.pwned');
  });

  it('drops class names the renderer does not emit, so documents cannot fake app chrome', async () => {
    const { html } = await render(fixture('malicious.md'));
    const fake = [...dom(html).querySelectorAll('div')].find((d) => d.textContent === 'Fake overlay');
    expect(fake?.hasAttribute('class')).toBe(false);
  });

  it('drops popover and invoker attributes, which open content above the app chrome', async () => {
    const md = [
      '<button popovertarget="fake" popovertargetaction="show" command="show-popover" commandfor="fake">Go</button>',
      '<div id="fake" popover="manual" inert>Fake dialog</div>',
      '',
    ].join('\n');
    const el = dom((await render(md)).html);
    for (const node of el.querySelectorAll('*')) {
      for (const attr of ['popover', 'popovertarget', 'popovertargetaction', 'command', 'commandfor', 'inert']) {
        expect(node.hasAttribute(attr), `${node.tagName} ${attr}`).toBe(false);
      }
    }
  });

  it('keeps harmless raw HTML', async () => {
    const { html } = await render(fixture('malicious.md'));
    expect(dom(html).querySelector('details > summary')?.textContent).toBe('Raw HTML that is fine');
  });

  it('removes the href of links with a non-http scheme in raw HTML', async () => {
    const { html } = await render(fixture('malicious.md'));
    const a = [...dom(html).querySelectorAll('a')].find((x) => x.textContent === 'javascript link');
    expect(a?.hasAttribute('href')).toBe(false);
  });
});

describe('sanitize: images', () => {
  it('holds back remote images behind a placeholder with a "Load images" action', async () => {
    const r = await render('![remote](https://example.com/tracker.png)');
    const el = dom(r.html);
    expect(r.blockedRemoteImages).toBe(1);
    expect(el.querySelector('img')).toBeNull();
    const ph = el.querySelector('.missing.remote');
    expect(ph?.getAttribute('data-remote-src')).toBe('https://example.com/tracker.png');
    expect(ph?.querySelector('button.load-images')?.textContent).toBe('Load images');
    expect(ph?.textContent).toContain('Alt text: remote');
  });

  it('loads remote images when allowed, without a referrer', async () => {
    const r = await render('![remote](https://example.com/a.png)', { allowRemoteImages: true });
    const img = dom(r.html).querySelector('img');
    expect(img?.getAttribute('src')).toBe('https://example.com/a.png');
    expect(img?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(r.blockedRemoteImages).toBe(0);
  });

  it('shows the missing-image placeholder with path and alt text', async () => {
    const r = await render('![Pager flow](.attachments/pager-flow.png)', {
      resolveImage: () => ({ kind: 'missing', path: '.attachments/pager-flow.png' }),
    });
    const ph = dom(r.html).querySelector('.missing');
    expect(ph?.querySelector('strong')?.textContent).toBe('Image not found');
    expect(ph?.querySelector('code')?.textContent).toBe('.attachments/pager-flow.png');
    expect(ph?.textContent).toContain('Alt text: Pager flow');
  });

  it('blocks SVG data URIs and file: images in raw HTML', async () => {
    const r = await render(
      '<img src="data:image/svg+xml;base64,PHN2Zy8+" alt="a"> <img src="file:///etc/x.png" alt="b">',
    );
    const el = dom(r.html);
    expect(el.querySelector('img')).toBeNull();
    expect([...el.querySelectorAll('.missing strong')].map((s) => s.textContent)).toEqual(['Image blocked']);
  });

  it('does not parse Markdown images with dangerous schemes at all', async () => {
    const r = await render('![b](file:///etc/x.png) ![c](javascript:alert(1))');
    expect(dom(r.html).querySelector('img')).toBeNull();
  });

  it('maps local images through the host resolver', async () => {
    const r = await render('![a](img/a.png)', {
      resolveImage: (src) => ({ kind: 'local', url: `lectern-asset://local/docs/${src}`, path: `/docs/${src}` }),
    });
    expect(dom(r.html).querySelector('img')?.getAttribute('src')).toBe('lectern-asset://local/docs/img/a.png');
  });
});
