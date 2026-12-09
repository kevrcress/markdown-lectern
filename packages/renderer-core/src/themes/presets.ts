import type { ThemeTokens } from './tokens';

/** The three preset themes, copied from the design handoff's token table and `themes.css`. */

export const PAPER: ThemeTokens = {
  bg: '#FFFFFF',
  surface: '#F6F7F9',
  'surface-2': '#E9EDF3',
  text: '#1C2028',
  heading: '#12151B',
  muted: '#5C6370',
  accent: '#2457C5',
  'on-accent': '#FFFFFF',
  link: '#2457C5',
  border: '#E3E6EB',
  'border-strong': '#C9CED6',
  'inline-code-bg': '#F1F3F6',
  'code-bg': '#F7F8FA',
  'code-text': '#1C2028',
  'code-border': '#E3E6EB',
  'syn-keyword': '#7B3FB3',
  'syn-string': '#A1480B',
  'syn-comment': '#6A7280',
  'syn-flag': '#0B6E6E',
  'note-bg': '#EEF3FD',
  'note-border': '#C9D8F7',
  'note-text': '#173F94',
  'warn-bg': '#FFF6E3',
  'warn-border': '#EBCF94',
  'warn-text': '#6E4200',
  'font-body': "'Inter',system-ui,sans-serif",
  'font-heading': "'Inter',system-ui,sans-serif",
  'font-mono': "'JetBrains Mono',ui-monospace,monospace",
  'base-size': '16px',
  'line-height': '1.65',
  'content-width': '70ch',
  'heading-weight': '650',
  shadow: '0 16px 48px rgba(20,30,50,.18)',
};

export const LATE_NIGHT: ThemeTokens = {
  bg: '#1A1C21',
  surface: '#15171B',
  'surface-2': '#22262D',
  text: '#B7BCC6',
  heading: '#DDE0E6',
  muted: '#8E95A3',
  accent: '#86B8AC',
  'on-accent': '#15171B',
  link: '#8CB4E8',
  border: '#272A31',
  'border-strong': '#3A3F48',
  'inline-code-bg': '#24272E',
  'code-bg': '#15171B',
  'code-text': '#B7BCC6',
  'code-border': '#272A31',
  'syn-keyword': '#C3A6E0',
  'syn-string': '#D9B88A',
  'syn-comment': '#8E95A3',
  'syn-flag': '#86B8AC',
  'note-bg': '#1E242C',
  'note-border': '#2F3D4F',
  'note-text': '#A9C6EC',
  'warn-bg': '#25211A',
  'warn-border': '#4A3F28',
  'warn-text': '#E0C49B',
  'font-body': "'IBM Plex Sans',system-ui,sans-serif",
  'font-heading': "'IBM Plex Sans',system-ui,sans-serif",
  'font-mono': "'JetBrains Mono',ui-monospace,monospace",
  'base-size': '16px',
  'line-height': '1.7',
  'content-width': '72ch',
  'heading-weight': '600',
  shadow: '0 16px 48px rgba(0,0,0,.5)',
};

export const BROADSHEET: ThemeTokens = {
  bg: '#F5EFE3',
  surface: '#EEE6D6',
  'surface-2': '#E4D9C3',
  text: '#2A241D',
  heading: '#1E1914',
  muted: '#62574A',
  accent: '#8C2F1B',
  'on-accent': '#FBF7EE',
  link: '#8C2F1B',
  border: '#D8CDB9',
  'border-strong': '#B8AA92',
  'inline-code-bg': '#EAE1D0',
  'code-bg': '#EAE1D0',
  'code-text': '#2A241D',
  'code-border': '#D8CDB9',
  'syn-keyword': '#8C2F1B',
  'syn-string': '#4F5F1E',
  'syn-comment': '#62574A',
  'syn-flag': '#3F5B73',
  'note-bg': '#FBF7EE',
  'note-border': '#C9BCA4',
  'note-text': '#3F5B73',
  'warn-bg': '#F8ECD2',
  'warn-border': '#C9A46A',
  'warn-text': '#7A4A00',
  'font-body': "'Newsreader',Georgia,serif",
  'font-heading': "'Fraunces',Georgia,serif",
  'font-mono': "'JetBrains Mono',ui-monospace,monospace",
  'base-size': '19px',
  'line-height': '1.6',
  'content-width': '64ch',
  'heading-weight': '600',
  shadow: '0 16px 48px rgba(60,45,20,.2)',
};

export type PresetId = 'paper' | 'night' | 'broadsheet';

export interface PresetInfo {
  readonly id: PresetId;
  readonly name: string;
  readonly tokens: ThemeTokens;
}

/** Presets in the order the theme panel shows them. Paper is the default and the fallback for missing tokens. */
export const PRESETS: readonly PresetInfo[] = [
  { id: 'paper', name: 'Paper', tokens: PAPER },
  { id: 'night', name: 'Late Night', tokens: LATE_NIGHT },
  { id: 'broadsheet', name: 'Broadsheet', tokens: BROADSHEET },
];

export function isPresetId(id: string): id is PresetId {
  return id === 'paper' || id === 'night' || id === 'broadsheet';
}

export function presetTokens(id: PresetId): ThemeTokens {
  return PRESETS.find((p) => p.id === id)?.tokens ?? PAPER;
}
