import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COLOR_TOKENS,
  contrastRatio,
  parseThemeCss,
  parseThemeFile,
  parseThemeJson,
  PAPER,
  PRESETS,
  presetTheme,
  readerClasses,
  TOKEN_NAMES,
  toCssBlock,
  toThemeJson,
  updateCssToken,
} from '../src/themes';

const designThemesCss = readFileSync(resolve(process.cwd(), '../../docs/design/themes.css'), 'utf8');

function designRule(selector: string): string {
  const m = new RegExp(`\\${selector}\\{([^}]*)\\}`).exec(designThemesCss);
  if (!m?.[1]) throw new Error(`no ${selector} rule in themes.css`);
  return `:root{${m[1]}}`;
}

describe('presets', () => {
  it.each([
    ['paper', '.t-paper'],
    ['night', '.t-night'],
    ['broadsheet', '.t-broadsheet'],
  ])('%s matches the design handoff token for token', (id, selector) => {
    const fromDesign = parseThemeCss(designRule(selector), `${id}.css`);
    expect(fromDesign.warnings).toEqual([]);
    const preset = PRESETS.find((p) => p.id === id);
    expect(preset?.tokens).toEqual(fromDesign.theme.tokens);
  });

  it('defines every token in every preset', () => {
    for (const p of PRESETS) expect(Object.keys(p.tokens).sort()).toEqual([...TOKEN_NAMES].sort());
  });

  it('knows which presets are dark', () => {
    expect(presetTheme('paper').dark).toBe(false);
    expect(presetTheme('night').dark).toBe(true);
    expect(presetTheme('broadsheet').dark).toBe(false);
  });

  // The handoff: "All text colours were chosen to meet 4.5:1 contrast on their backgrounds."
  it.each(PRESETS.map((p) => [p.name, p] as const))('%s text colours meet 4.5:1', (_name, preset) => {
    const t = preset.tokens;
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
    for (const [label, fg, bg] of pairs) {
      expect(contrastRatio(fg, bg), label).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('JSON themes', () => {
  it('falls back to Paper for missing tokens', () => {
    const { theme, warnings } = parseThemeJson(
      '{"name":"Mine","tokens":{"bg":"#000000","--text":"#eeeeee"}}',
      'mine.json',
    );
    expect(warnings).toEqual([]);
    expect(theme.name).toBe('Mine');
    expect(theme.source).toBe('json');
    expect(theme.tokens.bg).toBe('#000000');
    expect(theme.tokens.text).toBe('#eeeeee');
    expect(theme.tokens.accent).toBe(PAPER.accent);
    expect(theme.dark).toBe(true);
  });

  it('can fall back to another preset with "base"', () => {
    const { theme } = parseThemeJson('{"base":"night","tokens":{"accent":"#ff8800"}}', 'warm-night.json');
    expect(theme.tokens.bg).toBe('#1A1C21');
    expect(theme.tokens.accent).toBe('#ff8800');
    expect(theme.name).toBe('warm night');
  });

  it('skips unknown tokens and unsafe values with warnings', () => {
    const { theme, warnings } = parseThemeJson(
      '{"tokens":{"nope":"#fff","bg":"url(https://evil.test/x)","text":"red;}body{display:none","link":"#123456"}}',
      't.json',
    );
    expect(warnings).toHaveLength(3);
    expect(theme.tokens.bg).toBe(PAPER.bg);
    expect(theme.tokens.text).toBe(PAPER.text);
    expect(theme.tokens.link).toBe('#123456');
  });

  it('rejects any CSS function that could load a resource', () => {
    const loaders = [
      'image-set("https://evil.test/a.png" 1x)',
      '-webkit-image-set(url(x) 1x)',
      'cross-fade(#fff, #000 50%)',
      'paint(beacon)',
      'element(#x)',
      'URL(https://evil.test/x)',
      'src("https://evil.test/x")',
    ];
    for (const value of loaders) {
      const { theme, warnings } = parseThemeJson(JSON.stringify({ tokens: { bg: value } }), 'x.json');
      expect(warnings, value).toHaveLength(1);
      expect(theme.tokens.bg, value).toBe(PAPER.bg);
    }
  });

  it('accepts colour and arithmetic functions', () => {
    const ok = {
      bg: 'rgb(10 20 30)',
      text: 'oklch(0.3 0.02 250)',
      accent: 'color-mix(in oklab, #3366ff 80%, white)',
      link: 'var(--accent)',
    };
    const { theme, warnings } = parseThemeJson(JSON.stringify({ tokens: ok }), 'ok.json');
    expect(warnings).toEqual([]);
    expect(theme.tokens.accent).toBe(ok.accent);
  });

  it('keeps valid reader defaults', () => {
    const { theme } = parseThemeJson('{"tokens":{},"reader":{"width":"wide","size":"xl","code":"night"}}', 'r.json');
    expect(theme.reader).toEqual({ width: 'wide', code: 'night' });
  });

  it('throws on JSON that does not parse', () => {
    expect(() => parseThemeJson('{', 'bad.json')).toThrow();
    expect(() => parseThemeJson('[]', 'bad.json')).toThrow(/JSON object/);
  });

  it('writes only the tokens that differ from the base, and reads back the same theme', () => {
    const { theme } = parseThemeJson('{"name":"Mine","tokens":{"bg":"#101010","accent":"#00ff00"}}', 'mine.json');
    const json = toThemeJson(theme);
    expect(JSON.parse(json)).toEqual({ name: 'Mine', base: 'paper', tokens: { bg: '#101010', accent: '#00ff00' } });
    expect(parseThemeJson(json, 'mine.json').theme.tokens).toEqual(theme.tokens);
  });
});

describe('CSS themes', () => {
  const css = `/* @name Solar */\n/* @base night */\n.my-theme {\n  --bg: #002b36;\n  --accent: #b58900;\n  --nope: 1px;\n}\n.doc h1 { color: hotpink; }\n`;

  it('reads custom properties and the @name and @base comments', () => {
    const { theme, warnings } = parseThemeCss(css, 'solar.css');
    expect(theme.name).toBe('Solar');
    expect(theme.source).toBe('css');
    expect(theme.tokens.bg).toBe('#002b36');
    expect(theme.tokens.accent).toBe('#b58900');
    expect(theme.tokens.text).toBe('#B7BCC6'); // from Late Night
    expect(warnings).toEqual(['Unknown token "nope" ignored.']);
  });

  it('dispatches on file extension', () => {
    expect(parseThemeFile(css, 'solar.css').theme.source).toBe('css');
    expect(parseThemeFile('{"tokens":{}}', 'x.json').theme.source).toBe('json');
    expect(() => parseThemeFile('', 'x.txt')).toThrow();
  });

  it('rewrites one declaration in place and leaves the rest of the file alone', () => {
    const out = updateCssToken(css, 'accent', '#ff0000');
    expect(out).toContain('--accent: #ff0000;');
    expect(out).toContain('.doc h1 { color: hotpink; }');
    expect(out.replace('#ff0000', '#b58900')).toBe(css);
  });

  it('adds a missing declaration to the first rule', () => {
    const out = updateCssToken(css, 'link', '#268bd2');
    expect(parseThemeCss(out, 'solar.css').theme.tokens.link).toBe('#268bd2');
    expect(out.indexOf('--link')).toBeLessThan(out.indexOf('.doc h1'));
  });

  it('creates a :root rule when the file has none', () => {
    expect(parseThemeCss(updateCssToken('/* empty */', 'bg', '#111111'), 'e.css').theme.tokens.bg).toBe('#111111');
  });

  it('refuses unsafe values', () => {
    expect(() => updateCssToken(css, 'bg', 'url(x)')).toThrow();
  });

  it('serializes a full token block', () => {
    const block = toCssBlock(PAPER, '.mdv');
    expect(block.startsWith('.mdv{--bg:#FFFFFF;')).toBe(true);
    expect(parseThemeCss(block, 'p.css').theme.tokens).toEqual(PAPER);
  });
});

describe('reader overrides', () => {
  it('maps to the classes in themes.css', () => {
    expect(readerClasses({ width: 'std', size: 'm', font: 'theme', code: 'match' })).toEqual([]);
    expect(readerClasses({ width: 'wide', size: 'l', font: 'serif', code: 'night' })).toEqual([
      'w-wide',
      's-l',
      'f-serif',
      'c-night',
    ]);
    for (const cls of ['w-narrow', 'w-wide', 's-s', 's-l', 'f-sans', 'f-serif', 'c-paper', 'c-night', 'c-broadsheet']) {
      expect(designThemesCss).toContain(`.mdv.${cls}`);
    }
  });

  it('lists the colour tokens for the theme panel', () => {
    expect(COLOR_TOKENS[0]).toBe('bg');
    expect(COLOR_TOKENS).toContain('warn-text');
    expect(COLOR_TOKENS).not.toContain('font-body');
  });
});
