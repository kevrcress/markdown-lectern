// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { previewHtml, previewSource, renderPreview } from '../src/index';

const PAGE = `---
owner: ops
---

# Releases

![badge](badge.svg)

[[_TOC_]]

The **first** paragraph[^1], see [the guide][g].

## Setup

Install it.

- one
- two

### Detail

Not in the setup preview.

## Setup

The second one.

\`\`\`mermaid
graph TD; A-->B
\`\`\`

## Empty

## Last

End.

[g]: ./Guide.md "Guide"
[^1]: A note.
`;

describe('page previews', () => {
  it("starts with the page's opening text, skipping images and contents", () => {
    const p = previewSource(PAGE);
    expect(p.title).toBe('Releases');
    expect(p.heading).toBeNull();
    expect(p.source).toBe('The **first** paragraph, see [the guide][g].\n\n[G]: <./Guide.md>');
  });

  it('shows only the section a link points to', () => {
    expect(previewSource(PAGE, 'setup')).toMatchObject({ heading: 'Setup', source: 'Install it.\n\n- one\n- two' });
    expect(previewSource(PAGE, 'setup-1')).toMatchObject({ heading: 'Setup', source: 'The second one.' });
    expect(previewSource(PAGE, 'empty')).toMatchObject({ heading: 'Empty', source: '' });
    // No such heading: the top of the page, where the link would land.
    expect(previewSource(PAGE, 'nope').source).toContain('first');
  });

  it('stays small and quick for a long page', () => {
    const long = `# Long\n\n${'word '.repeat(5000)}\n\n${'para\n\n'.repeat(100_000)}`;
    const started = performance.now();
    expect(previewSource(long).source.length).toBeLessThan(1600);
    expect(performance.now() - started).toBeLessThan(3000);
    expect(previewSource(`${'- item\n'.repeat(500)}`).source.split('\n').length).toBe(12);
  });

  it('is sanitized, and nothing in it loads, links or clashes with the page', async () => {
    const html = await renderPreview(
      'Hi <img src="https://x.test/a.png" onerror="alert(1)"> ![b](https://x.test/b.png) ' +
        '<b id="intro" onclick="alert(1)">bold</b> [site](https://x.test) <script>alert(1)</script>' +
        '<span class="toast">x</span>',
      { allowRemoteImages: true },
    );
    expect(html).toContain('<b>bold</b>');
    expect(html).toContain('<span class="preview-link">site</span>');
    expect(html).not.toMatch(/<img|<a\b|<script|onclick|onerror|\bid=|x\.test|toast/);
    expect(previewHtml('<p>Note <a href="#fnref1" class="footnote-backref">↩</a></p>')).toBe('<p>Note </p>');
  });
});
