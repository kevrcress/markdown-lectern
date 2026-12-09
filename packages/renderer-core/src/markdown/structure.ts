import type { MarkdownIt, StateCore, Token } from 'markdown-it';
import type { BlockInfo, TocEntry } from '../types';
import type { RenderEnv } from './env';
import { escapeHtml, hash, inlineText, lineAttr } from './util';

const TOC_MARKER = /^\[\[_toc_\]\]$/i;
/** Block tokens rendered by markdown-it's default renderer, which prints `attrs`; the rest render `data-line` themselves. */
const DEFAULT_RENDERED = new Set([
  'paragraph_open',
  'heading_open',
  'bullet_list_open',
  'ordered_list_open',
  'blockquote_open',
  'hr',
]);

function headingLevel(token: Token): TocEntry['level'] {
  const n = Number(token.tag.slice(1));
  return (n >= 1 && n <= 6 ? n : 6) as TocEntry['level'];
}

/** Build the `[[_TOC_]]` block: h2 to h4, nested, in the design's `.toc-inline` style. */
export function renderInlineToc(toc: readonly TocEntry[]): string {
  const entries = toc.filter((h) => h.level >= 2 && h.level <= 4);
  if (entries.length === 0) return '';
  let html = '<nav class="toc-inline" aria-label="Contents"><div>Contents</div><ul>';
  let depth: number = entries[0]?.level ?? 2;
  const base = depth;
  let first = true;
  for (const h of entries) {
    // Clamp jumps (h2 straight to h4) to one level so the list nests validly.
    const level = Math.min(Math.max(h.level, base), depth + 1);
    if (first) {
      first = false;
    } else if (level > depth) {
      html += '<ul>'.repeat(level - depth);
    } else {
      html += '</li>' + '</ul></li>'.repeat(depth - level);
    }
    depth = level;
    html += `<li><a href="#${escapeHtml(h.id)}">${escapeHtml(h.text)}</a>`;
  }
  html += '</li>' + '</ul></li>'.repeat(depth - base) + '</ul></nav>\n';
  return html;
}

/**
 * Collects the outline, expands `[[_TOC_]]`, turns lone images into figures, wraps tables for horizontal
 * scrolling, and marks top-level blocks with `data-line`. Must run after markdown-it-anchor.
 */
export function structurePlugin(md: MarkdownIt): void {
  md.core.ruler.after('anchor', 'lectern_structure', (state: StateCore) => {
    const env = state.env as RenderEnv;
    const tokens = state.tokens;
    const toc: TocEntry[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t?.type === 'heading_open') {
        toc.push({ level: headingLevel(t), text: inlineText(tokens[i + 1]).trim(), id: String(t.attrGet('id') ?? '') });
      }
      if (t?.type === 'fence') {
        const lang = (t.info.trim().split(/\s+/)[0] ?? '').toLowerCase();
        if (lang) (env.langs ??= new Set()).add(lang);
      }
    }
    env.toc = toc;

    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      const inline = tokens[i + 1];
      const close = tokens[i + 2];
      if (t?.type !== 'paragraph_open' || inline?.type !== 'inline' || close?.type !== 'paragraph_close') continue;

      if (TOC_MARKER.test(inline.content.trim())) {
        const block = new state.Token('html_block', '', 0);
        block.content = renderInlineToc(toc);
        block.map = t.map;
        block.level = t.level;
        tokens.splice(i, 3, block);
        continue;
      }

      const kids = (inline.children ?? []).filter(
        (c) => !(c.type === 'text' && c.content.trim() === '') && c.type !== 'softbreak',
      );
      if (kids.length === 1 && kids[0]?.type === 'image') {
        t.type = 'figure_open';
        close.type = 'figure_close';
        close.meta = { caption: kids[0].attrGet('title') ?? '' };
      }
    }

    for (const t of tokens) {
      if (t.level === 0 && t.map && DEFAULT_RENDERED.has(t.type)) t.attrSet('data-line', String(t.map[0] + 1));
    }
  });

  md.renderer.rules['figure_open'] = (tokens, idx) => `<figure${lineAttr(tokens[idx])}>`;
  md.renderer.rules['figure_close'] = (tokens, idx) => {
    const caption = (tokens[idx]?.meta as { caption?: string } | undefined)?.caption ?? '';
    return (caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : '') + '</figure>\n';
  };
  md.renderer.rules.table_open = (tokens, idx) => `<div class="tablewrap"${lineAttr(tokens[idx])}><table>\n`;
  md.renderer.rules.table_close = () => '</table></div>\n';

  md.renderer.rules['footnote_caption'] = (tokens, idx) => {
    const meta = tokens[idx]?.meta as { id: number; subId: number } | undefined;
    const n = String((meta?.id ?? 0) + 1);
    return meta && meta.subId > 0 ? `${n}:${meta.subId}` : n;
  };
  md.renderer.rules['footnote_block_open'] = () => '<section class="footnotes" aria-label="Footnotes">\n<ol>\n';
  md.renderer.rules['footnote_block_close'] = () => '</ol>\n</section>\n';
  md.renderer.rules['footnote_anchor'] = (tokens, idx, options, env, slf) => {
    const nameRule = slf.rules['footnote_anchor_name'];
    let id = nameRule ? nameRule(tokens, idx, options, env, slf) : '';
    const meta = tokens[idx]?.meta as { subId: number } | undefined;
    if (meta && meta.subId > 0) id += `:${meta.subId}`;
    return ` <a href="#fnref${id}" class="footnote-backref" aria-label="Back to text">↩</a>`;
  };
}

/** Fingerprint each top-level block so a reload can find the first one that changed. */
export function computeBlocks(tokens: readonly Token[], source: string): BlockInfo[] {
  const lines = source.split('\n');
  const blocks: BlockInfo[] = [];
  for (const t of tokens) {
    if (t.level !== 0 || !t.map || t.nesting === -1 || t.type === 'inline') continue;
    const [start, end] = t.map;
    blocks.push({ line: start + 1, hash: hash(lines.slice(start, end).join('\n')) });
  }
  return blocks;
}
