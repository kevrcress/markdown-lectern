/** Every token a theme may set, in the order the design's handoff lists them. */
export const TOKEN_NAMES = [
  'bg',
  'surface',
  'surface-2',
  'text',
  'heading',
  'muted',
  'accent',
  'on-accent',
  'link',
  'border',
  'border-strong',
  'inline-code-bg',
  'code-bg',
  'code-text',
  'code-border',
  'syn-keyword',
  'syn-string',
  'syn-comment',
  'syn-flag',
  'note-bg',
  'note-border',
  'note-text',
  'warn-bg',
  'warn-border',
  'warn-text',
  'font-body',
  'font-heading',
  'font-mono',
  'base-size',
  'line-height',
  'content-width',
  'heading-weight',
  'shadow',
] as const;

export type TokenName = (typeof TOKEN_NAMES)[number];
export type ThemeTokens = Readonly<Record<TokenName, string>>;

/** Tokens whose value is a colour; the theme panel shows one row with a swatch for each. */
export const COLOR_TOKENS: readonly TokenName[] = TOKEN_NAMES.slice(0, TOKEN_NAMES.indexOf('font-body'));

/** The seven tokens the code-theme override swaps. */
export const CODE_TOKENS: readonly TokenName[] = [
  'code-bg',
  'code-text',
  'code-border',
  'syn-keyword',
  'syn-string',
  'syn-comment',
  'syn-flag',
];

/** Human labels for the theme panel. */
export const TOKEN_LABELS: Readonly<Record<TokenName, string>> = {
  bg: 'Background',
  surface: 'Surface',
  'surface-2': 'Surface 2',
  text: 'Text',
  heading: 'Headings',
  muted: 'Muted text',
  accent: 'Accent',
  'on-accent': 'Text on accent',
  link: 'Link',
  border: 'Border',
  'border-strong': 'Strong border',
  'inline-code-bg': 'Inline code background',
  'code-bg': 'Code background',
  'code-text': 'Code text',
  'code-border': 'Code border',
  'syn-keyword': 'Syntax: keyword',
  'syn-string': 'Syntax: string',
  'syn-comment': 'Syntax: comment',
  'syn-flag': 'Syntax: flag',
  'note-bg': 'Note callout background',
  'note-border': 'Note callout border',
  'note-text': 'Note callout text',
  'warn-bg': 'Warning callout background',
  'warn-border': 'Warning callout border',
  'warn-text': 'Warning callout text',
  'font-body': 'Body font',
  'font-heading': 'Heading font',
  'font-mono': 'Code font',
  'base-size': 'Base size',
  'line-height': 'Line height',
  'content-width': 'Content width',
  'heading-weight': 'Heading weight',
  shadow: 'Shadow',
};

export function isTokenName(name: string): name is TokenName {
  return (TOKEN_NAMES as readonly string[]).includes(name);
}

/** Reader overrides from the theme panel, stored per theme. */
export interface ReaderPrefs {
  readonly width: 'narrow' | 'std' | 'wide';
  readonly size: 's' | 'm' | 'l';
  readonly font: 'theme' | 'sans' | 'serif';
  readonly code: 'match' | 'paper' | 'night' | 'broadsheet';
}

export const DEFAULT_READER: ReaderPrefs = { width: 'std', size: 'm', font: 'theme', code: 'match' };

/** Root classes for reader overrides, matching `themes.css` (`.mdv.w-narrow`, `.mdv.s-l`, …). */
export function readerClasses(prefs: ReaderPrefs): string[] {
  const out: string[] = [];
  if (prefs.width !== 'std') out.push(`w-${prefs.width}`);
  if (prefs.size !== 'm') out.push(`s-${prefs.size}`);
  if (prefs.font !== 'theme') out.push(`f-${prefs.font}`);
  if (prefs.code !== 'match') out.push(`c-${prefs.code}`);
  return out;
}
