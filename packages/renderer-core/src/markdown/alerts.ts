import type { MarkdownIt, StateCore } from 'markdown-it';
import { ICONS } from './icons';
import { lineAttr } from './util';

/** GitHub-style alert kinds. Note, tip and important use the note palette; warning and caution use the warn palette. */
const KINDS = {
  note: { title: 'Note', palette: 'note' },
  tip: { title: 'Tip', palette: 'note' },
  important: { title: 'Important', palette: 'note' },
  warning: { title: 'Warning', palette: 'warn' },
  caution: { title: 'Caution', palette: 'warn' },
} as const;

type AlertKind = keyof typeof KINDS;

const MARKER = /^\[!(note|tip|important|warning|caution)\][ \t]*(?:\n|$)/i;

function isKind(s: string): s is AlertKind {
  return s in KINDS;
}

/** Turn `> [!NOTE]` blockquotes into `.callout` blocks, as GitHub renders them. */
export function alertsPlugin(md: MarkdownIt): void {
  md.core.ruler.after('inline', 'gh_alerts', (state: StateCore) => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      const open = tokens[i];
      if (open?.type !== 'blockquote_open') continue;
      const pOpen = tokens[i + 1];
      const inline = tokens[i + 2];
      if (pOpen?.type !== 'paragraph_open' || inline?.type !== 'inline') continue;
      const m = MARKER.exec(inline.content);
      const kind = m?.[1]?.toLowerCase();
      if (!m || kind === undefined || !isKind(kind)) continue;

      // Find the matching close at the same nesting level.
      let depth = 0;
      let close = -1;
      for (let j = i; j < tokens.length; j++) {
        const t = tokens[j];
        if (t?.type === 'blockquote_open') depth++;
        if (t?.type === 'blockquote_close' && --depth === 0) {
          close = j;
          break;
        }
      }
      if (close < 0) continue;

      open.type = 'alert_open';
      open.meta = { kind };
      const closeToken = tokens[close];
      if (closeToken) closeToken.type = 'alert_close';

      // Strip the marker from the first paragraph.
      inline.content = inline.content.slice(m[0].length);
      const children = inline.children ?? [];
      const first = children[0];
      if (first?.type === 'text') {
        first.content = first.content.replace(/^\[![A-Za-z]+\][ \t]*/, '');
        if (first.content === '') {
          children.shift();
          if (children[0]?.type === 'softbreak' || children[0]?.type === 'hardbreak') children.shift();
        }
      }
      if (children.length === 0) {
        // Title-only first paragraph: drop it.
        tokens.splice(i + 1, 3);
      }
    }
  });

  md.renderer.rules['alert_open'] = (tokens, idx) => {
    const token = tokens[idx];
    const kind = (token?.meta as { kind: AlertKind } | undefined)?.kind ?? 'note';
    const { title, palette } = KINDS[kind];
    return (
      `<div class="callout ${palette} ${kind}" role="note"${lineAttr(token)}>${ICONS[kind]}` +
      `<div class="callout-body"><p class="callout-title"><strong>${title}</strong></p>\n`
    );
  };
  md.renderer.rules['alert_close'] = () => '</div></div>\n';
}
