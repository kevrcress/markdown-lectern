import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio, parseThemeFile } from '../src/themes';

// The example themes shipped in docs/themes, which the README points people at.
const DIR = resolve(process.cwd(), '../../docs/themes');
const files = readdirSync(DIR).filter((f) => /\.(json|css)$/.test(f));

describe.each(files)('example theme %s', (file) => {
  const { theme, warnings } = parseThemeFile(readFileSync(join(DIR, file), 'utf8'), file);

  it('parses without warnings', () => {
    expect(warnings).toEqual([]);
  });

  // The design's bar for every text colour: 4.5:1 on its background.
  it('meets 4.5:1 contrast for text', () => {
    const t = theme.tokens;
    const pairs: [string, string, string][] = [
      ['text', t.text, t.bg],
      ['heading', t.heading, t.bg],
      ['muted', t.muted, t.bg],
      ['muted on surface', t.muted, t.surface],
      ['link', t.link, t.bg],
      ['on-accent', t['on-accent'], t.accent],
      ['code-text', t['code-text'], t['code-bg']],
      ['syn-keyword', t['syn-keyword'], t['code-bg']],
      ['syn-string', t['syn-string'], t['code-bg']],
      ['syn-comment', t['syn-comment'], t['code-bg']],
      ['syn-flag', t['syn-flag'], t['code-bg']],
      ['note-text', t['note-text'], t['note-bg']],
      ['warn-text', t['warn-text'], t['warn-bg']],
    ];
    for (const [label, fg, bg] of pairs) expect(contrastRatio(fg, bg), label).toBeGreaterThanOrEqual(4.5);
  });
});

it('ships at least one JSON and one CSS example', () => {
  expect(files.some((f) => f.endsWith('.json'))).toBe(true);
  expect(files.some((f) => f.endsWith('.css'))).toBe(true);
});
