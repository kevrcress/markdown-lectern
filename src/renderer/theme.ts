import {
  CODE_TOKENS,
  COLOR_TOKENS,
  DEFAULT_READER,
  PRESETS,
  toCssBlock,
  type ReaderPrefs,
  type Theme,
  type TokenName,
} from '@lectern/renderer-core/themes';

const STYLE_ID = 'lectern-theme-tokens';

/** `.mdv.c-paper{…}` and friends: the code-theme override swaps in another preset's seven code tokens. */
function codeThemeRules(): string {
  return PRESETS.map((p) => `.mdv.c-${p.id}{${CODE_TOKENS.map((t) => `--${t}:${p.tokens[t]}`).join(';')}}`).join('\n');
}

/**
 * The theme a document prints with. Light themes print as they look (on a white page). A dark theme keeps
 * its fonts and sizes but takes Paper's colours, so a PDF is not light grey text on a white page.
 */
export function printTheme(theme: Theme): Theme {
  if (!theme.dark) return theme;
  const paper = PRESETS.find((p) => p.id === 'paper');
  if (!paper) return theme;
  const tokens: Record<TokenName, string> = { ...theme.tokens };
  for (const t of COLOR_TOKENS) tokens[t] = paper.tokens[t];
  return { ...theme, dark: false, tokens };
}

/**
 * Apply a theme's tokens as one generated `.mdv{…}` rule, so the reader-override classes (`.mdv.w-wide`,
 * `.mdv.c-night`…), which are more specific, still win. Root classes are set by App.svelte.
 */
export function applyThemeTokens(theme: Theme): void {
  let style = document.getElementById(STYLE_ID);
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    document.head.append(style);
  }
  const print = theme.dark ? `\n@media print{${toCssBlock(printTheme(theme).tokens, '.mdv')}}` : '';
  style.textContent = `${toCssBlock(theme.tokens, '.mdv')}\n${codeThemeRules()}${print}`;
  document.documentElement.style.colorScheme = theme.dark ? 'dark' : 'light';
  document.documentElement.style.background = theme.tokens.bg;
}

/** Reader prefs for a theme: what the user chose, else the theme's own defaults, else the global defaults. */
export function readerForTheme(theme: Theme, saved: ReaderPrefs | undefined): ReaderPrefs {
  return saved ?? { ...DEFAULT_READER, ...theme.reader };
}

const SIZES: readonly ReaderPrefs['size'][] = ['s', 'm', 'l'];

/** Step the text size (⌘+ / ⌘−) through the design's three sizes. */
export function stepSize(size: ReaderPrefs['size'], delta: 1 | -1): ReaderPrefs['size'] {
  const i = SIZES.indexOf(size) + delta;
  return SIZES[Math.max(0, Math.min(SIZES.length - 1, i))] ?? 'm';
}
