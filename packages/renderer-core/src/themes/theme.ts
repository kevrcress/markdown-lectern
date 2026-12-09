import { isPresetId, PAPER, presetTokens, PRESETS, type PresetId } from './presets';
import { isTokenName, TOKEN_NAMES, type ReaderPrefs, type TokenName, type ThemeTokens } from './tokens';

export type ThemeSource = 'preset' | 'json' | 'css';

/** A fully resolved theme: every token has a value. */
export interface Theme {
  /** Preset id, or the user theme's file name (for example `my-theme.json`). */
  readonly id: string;
  readonly name: string;
  readonly source: ThemeSource;
  readonly tokens: ThemeTokens;
  /** True when the background is dark; drives `color-scheme` and the Mermaid base theme. */
  readonly dark: boolean;
  /** Reader defaults shipped with a user theme, if any. */
  readonly reader?: Partial<ReaderPrefs>;
}

export interface ThemeParseResult {
  readonly theme: Theme;
  /** Problems that were skipped over: unknown tokens, unsafe values. The theme still loads. */
  readonly warnings: readonly string[];
}

/** Values may not break out of a declaration or fetch anything. */
/** Values may not break out of a declaration. */
const UNSAFE_VALUE = /[;{}<>]|@import|\\/i;

/**
 * The only CSS functions a token value may use: colours and arithmetic. Anything else (`url()`,
 * `image-set()`, `cross-fade()`, `paint()`, `element()`…) could load a resource, so the value is rejected.
 */
const ALLOWED_FUNCTIONS = new Set([
  'rgb',
  'rgba',
  'hsl',
  'hsla',
  'hwb',
  'lab',
  'lch',
  'oklab',
  'oklch',
  'color',
  'color-mix',
  'calc',
  'min',
  'max',
  'clamp',
  'var',
]);

function cleanValue(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const v = String(value).trim();
  if (v === '' || v.length > 300 || UNSAFE_VALUE.test(v)) return null;
  for (const m of v.matchAll(/([a-z_-][a-z0-9_-]*)\s*\(/gi)) {
    if (!ALLOWED_FUNCTIONS.has((m[1] ?? '').toLowerCase())) return null;
  }
  return v;
}

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m?.[1]) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** WCAG relative luminance of a `#rgb` / `#rrggbb` colour, or null for any other format. */
export function luminance(color: string): number | null {
  const rgb = hexToRgb(color);
  if (!rgb) return null;
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two hex colours, or null when either is not hex. The design's bar is 4.5. */
export function contrastRatio(a: string, b: string): number | null {
  const la = luminance(a);
  const lb = luminance(b);
  if (la === null || lb === null) return null;
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

function isDark(tokens: ThemeTokens): boolean {
  const l = luminance(tokens.bg);
  return l !== null && l < 0.2;
}

/**
 * Merge a partial token map over a base preset (Paper unless the theme names another), dropping unknown
 * names and unsafe values with a warning each.
 */
export function resolveTokens(
  partial: Readonly<Record<string, unknown>>,
  base: PresetId = 'paper',
): { tokens: ThemeTokens; warnings: string[] } {
  const warnings: string[] = [];
  const tokens: Record<TokenName, string> = { ...presetTokens(base) };
  for (const [rawName, rawValue] of Object.entries(partial)) {
    const name = rawName.replace(/^--/, '');
    if (!isTokenName(name)) {
      warnings.push(`Unknown token "${rawName}" ignored.`);
      continue;
    }
    const value = cleanValue(rawValue);
    if (value === null) {
      warnings.push(`Token "${name}" has an unsupported value and falls back to ${base}.`);
      continue;
    }
    tokens[name] = value;
  }
  return { tokens, warnings };
}

export function presetTheme(id: PresetId): Theme {
  const preset = PRESETS.find((p) => p.id === id) ?? { id: 'paper', name: 'Paper', tokens: PAPER };
  return { id: preset.id, name: preset.name, source: 'preset', tokens: preset.tokens, dark: isDark(preset.tokens) };
}

function baseOf(value: unknown, warnings: string[]): PresetId {
  if (value === undefined) return 'paper';
  if (typeof value === 'string' && isPresetId(value)) return value;
  warnings.push(`Unknown base "${String(value)}"; using paper.`);
  return 'paper';
}

function readerOf(value: unknown): Partial<ReaderPrefs> | undefined {
  if (value === null || typeof value !== 'object') return undefined;
  const r = value as Record<string, unknown>;
  const out: { -readonly [K in keyof ReaderPrefs]?: ReaderPrefs[K] } = {};
  if (r['width'] === 'narrow' || r['width'] === 'std' || r['width'] === 'wide') out.width = r['width'];
  if (r['size'] === 's' || r['size'] === 'm' || r['size'] === 'l') out.size = r['size'];
  if (r['font'] === 'theme' || r['font'] === 'sans' || r['font'] === 'serif') out.font = r['font'];
  if (r['code'] === 'match' || (typeof r['code'] === 'string' && isPresetId(r['code']))) out.code = r['code'];
  return Object.keys(out).length ? out : undefined;
}

function nameFromFile(fileName: string): string {
  return (
    fileName
      .replace(/\.(json|css)$/i, '')
      .replace(/[-_]+/g, ' ')
      .trim() || 'Custom theme'
  );
}

/**
 * Parse a JSON theme: `{ "name": "…", "base": "night", "tokens": { "bg": "#000", … }, "reader": { … } }`.
 * Throws only on JSON that does not parse; everything else degrades to warnings and Paper fallback.
 */
export function parseThemeJson(text: string, fileName: string): ThemeParseResult {
  const data: unknown = JSON.parse(text);
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`${fileName}: a theme must be a JSON object.`);
  }
  const obj = data as Record<string, unknown>;
  const warnings: string[] = [];
  const base = baseOf(obj['base'], warnings);
  const rawTokens = obj['tokens'];
  const partial =
    rawTokens !== null && typeof rawTokens === 'object' && !Array.isArray(rawTokens)
      ? (rawTokens as Record<string, unknown>)
      : {};
  if (rawTokens === undefined) warnings.push('No "tokens" object; every token falls back.');
  const { tokens, warnings: tokenWarnings } = resolveTokens(partial, base);
  const name = typeof obj['name'] === 'string' && obj['name'].trim() ? obj['name'].trim() : nameFromFile(fileName);
  const reader = readerOf(obj['reader']);
  return {
    theme: { id: fileName, name, source: 'json', tokens, dark: isDark(tokens), ...(reader ? { reader } : {}) },
    warnings: [...warnings, ...tokenWarnings],
  };
}

const CSS_DECL = /--([a-z0-9-]+)\s*:\s*([^;{}]+?)\s*(?:;|(?=}))/gi;
const CSS_META = /\/\*\s*@(name|base)\s+([^*]+?)\s*\*\//gi;

/**
 * Parse a CSS theme. Every `--token: value` declaration in the file is read, whatever selector it sits in.
 * Name and base come from comments: `/* @name Solarized *\/`, `/* @base night *\/`. Other rules are ignored.
 */
export function parseThemeCss(text: string, fileName: string): ThemeParseResult {
  const meta: Record<string, string> = {};
  for (const m of text.matchAll(CSS_META)) if (m[1] && m[2]) meta[m[1].toLowerCase()] = m[2].trim();
  const stripped = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const partial: Record<string, string> = {};
  for (const m of stripped.matchAll(CSS_DECL)) if (m[1] && m[2] !== undefined) partial[m[1]] = m[2];
  const warnings: string[] = [];
  const base = baseOf(meta['base'], warnings);
  const { tokens, warnings: tokenWarnings } = resolveTokens(partial, base);
  return {
    theme: { id: fileName, name: meta['name'] ?? nameFromFile(fileName), source: 'css', tokens, dark: isDark(tokens) },
    warnings: [...warnings, ...tokenWarnings],
  };
}

/** Parse a user theme file by extension. */
export function parseThemeFile(text: string, fileName: string): ThemeParseResult {
  if (/\.json$/i.test(fileName)) return parseThemeJson(text, fileName);
  if (/\.css$/i.test(fileName)) return parseThemeCss(text, fileName);
  throw new Error(`${fileName}: themes must be .json or .css files.`);
}

/** Serialize tokens as one CSS rule. Values were validated on the way in. */
export function toCssBlock(tokens: ThemeTokens, selector = ':root'): string {
  return `${selector}{${TOKEN_NAMES.map((n) => `--${n}:${tokens[n]}`).join(';')}}`;
}

/** The JSON a theme is saved as. Only tokens that differ from the base preset are written. */
export function toThemeJson(theme: Pick<Theme, 'name' | 'tokens' | 'reader'>, base: PresetId = 'paper'): string {
  const baseTokens = presetTokens(base);
  const tokens: Partial<Record<TokenName, string>> = {};
  for (const n of TOKEN_NAMES) if (theme.tokens[n] !== baseTokens[n]) tokens[n] = theme.tokens[n];
  const out: Record<string, unknown> = { name: theme.name, base, tokens };
  if (theme.reader) out['reader'] = theme.reader;
  return JSON.stringify(out, null, 2) + '\n';
}

/**
 * Change one token in a CSS theme file in place: rewrite its declaration if present, otherwise add it to
 * the end of the first rule (or a new `:root` rule). The rest of the file is left untouched.
 */
export function updateCssToken(css: string, token: TokenName, value: string): string {
  const clean = cleanValue(value);
  if (clean === null) throw new Error(`Unsupported value for --${token}.`);
  const decl = new RegExp(`(--${token}\\s*:\\s*)([^;{}]+?)(\\s*(?:;|(?=})))`, 'i');
  if (decl.test(css))
    return css.replace(decl, (_m, pre: string, _old: string, post: string) => `${pre}${clean}${post}`);
  const close = css.indexOf('}');
  if (close >= 0) {
    const before = css.slice(0, close).replace(/\s*$/, '');
    const sep = before.endsWith(';') || before.endsWith('{') ? '' : ';';
    return `${before}${sep}\n  --${token}: ${clean};\n${css.slice(close)}`;
  }
  return `${css.replace(/\s*$/, '')}\n:root {\n  --${token}: ${clean};\n}\n`;
}
