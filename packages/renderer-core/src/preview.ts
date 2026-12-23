import type { MarkdownIt, Token } from 'markdown-it';
import { splitFrontMatter } from './frontmatter';
import { createMarkdown } from './markdown/create';
import type { RenderEnv } from './markdown/env';
import { render } from './render';
import type { FileContext } from './types';

/** Past this a page is parsed only from the top, so a preview never holds the window up. */
const MAX_PARSED = 300_000;
/** A preview stops after the block that reaches this many characters, or after this many blocks. */
const ENOUGH = 400;
const MAX_BLOCKS = 4;
/** A single longer block is cut: by lines, then by characters. */
const MAX_LINES = 12;
const MAX_CHARS = 1500;

const SHOWN = new Set([
  'paragraph_open',
  'bullet_list_open',
  'ordered_list_open',
  'blockquote_open',
  'table_open',
  'fence',
  'code_block',
  'math_block',
]);

let md: MarkdownIt | null = null;

export interface PreviewSource {
  /** The page's first top-level heading. */
  readonly title: string | null;
  /** The heading the link points to, or null: no anchor, or no such heading. */
  readonly heading: string | null;
  /** The Markdown to show: the start of that section, or of the page. */
  readonly source: string;
}

/** Whether a paragraph has words: not only images or raw HTML. */
function hasText(inline: Token | undefined): boolean {
  return (inline?.children ?? []).some(
    (c) => (c.type === 'text' && c.content.trim() !== '') || c.type === 'code_inline' || c.type === 'math_inline',
  );
}

function shown(tokens: readonly Token[], i: number): boolean {
  const t = tokens[i];
  if (!t || !SHOWN.has(t.type)) return false;
  if (t.type === 'fence') return !/^\s*mermaid\b/i.test(t.info);
  return t.type !== 'paragraph_open' || hasText(tokens[i + 1]);
}

function cut(block: string): string {
  const lines = block.split('\n', MAX_LINES).join('\n').trimEnd();
  if (lines.length <= MAX_CHARS) return lines;
  const space = lines.lastIndexOf(' ', MAX_CHARS);
  return `${lines.slice(0, space > 0 ? space : MAX_CHARS)}…`;
}

/**
 * The few blocks of a page that a preview shows: the start of the section headed `anchor`, or else the page's
 * opening text. Only this much is rendered, however long the page is.
 */
export function previewSource(markdown: string, anchor: string | null = null): PreviewSource {
  const engine = md ?? createMarkdown();
  md = engine;
  const body = splitFrontMatter(markdown).body.slice(0, MAX_PARSED);
  const env: RenderEnv = {};
  const tokens = engine.parse(body, env);
  const toc = env.toc ?? [];
  const at = anchor === null ? undefined : toc.find((h) => h.id === anchor);
  const from = at ? tokens.findIndex((t) => t.type === 'heading_open' && t.attrGet('id') === at.id) + 1 : 0;

  const lines = body.split('\n');
  const blocks: string[] = [];
  let size = 0;
  for (let i = from; i < tokens.length && blocks.length < MAX_BLOCKS && size < ENOUGH; i++) {
    const t = tokens[i];
    if (!t || t.level !== 0) continue;
    // A section ends at the next heading. A page's opening text may come after a few.
    if (t.type === 'heading_open' && (at || blocks.length > 0)) break;
    if (!t.map || !shown(tokens, i)) continue;
    const block = cut(lines.slice(...t.map).join('\n'));
    blocks.push(block);
    size += block.length;
  }

  // Links written [like][this] need their definitions, which may be anywhere on the page. Footnotes are left out.
  const text = blocks.join('\n\n').replace(/\[\^[^\]\s]{1,100}\]/g, '');
  const labels = text.toUpperCase();
  const references = Object.entries((env['references'] ?? {}) as Record<string, { href: string }>)
    .filter(([label]) => labels.includes(`[${label}]`))
    .slice(0, 50)
    .map(([label, { href }]) => `[${label}]: <${href}>`);
  return {
    title: toc.find((h) => h.level === 1)?.text ?? null,
    heading: at?.text ?? null,
    source: [text, references.join('\n')].filter(Boolean).join('\n\n'),
  };
}

/**
 * Make sanitized HTML fit for a preview card: words and formatting only. Images and diagrams go, so nothing is
 * loaded; links and buttons lose what makes them work; ids go, since the page itself may use the same ones.
 */
export function previewHtml(sanitized: string): string {
  // A document of its own, so images in it do not start loading.
  const { body } = new DOMParser().parseFromString(sanitized, 'text/html');
  const drop =
    'img, .missing, figure, .mermaid, .mermaid-src, .toc-inline, .code-head, .footnote-ref, .footnote-backref, button';
  for (const el of body.querySelectorAll(drop)) el.remove();
  for (const a of body.querySelectorAll('a')) {
    const span = body.ownerDocument.createElement('span');
    span.className = 'preview-link';
    span.append(...a.childNodes);
    a.replaceWith(span);
  }
  for (const el of body.querySelectorAll('[id], [title], [tabindex]')) {
    for (const name of ['id', 'title', 'tabindex']) el.removeAttribute(name);
  }
  return body.innerHTML.trim();
}

/** Render a preview's Markdown. It goes through the same sanitizer as the page. */
export async function renderPreview(source: string, ctx: FileContext): Promise<string> {
  return source === '' ? '' : previewHtml((await render(source, ctx)).html);
}
