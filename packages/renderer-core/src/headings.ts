import type { MarkdownIt } from 'markdown-it';
import { splitFrontMatter } from './frontmatter';
import { createMarkdown } from './markdown/create';
import type { RenderEnv } from './markdown/env';
import { collectLinks, type RawLink } from './markdown/links';
import type { TocEntry } from './types';

let md: MarkdownIt | null = null;

export type { RawLink };

export interface DocumentOutline {
  readonly title: string | null;
  readonly headings: readonly TocEntry[];
  /** Body text with Markdown syntax mostly stripped, for full-text search. */
  readonly text: string;
  /** Links that could lead to a file (not web links or `#anchors`), unresolved, for the link index. */
  readonly links: readonly RawLink[];
  /** `src` of every image, as written. */
  readonly images: readonly string[];
}

/**
 * Parse a document for the search and link indexes without rendering, highlighting or sanitizing.
 * Needs no DOM, so the Electron main process can call it. Heading ids match {@link render}.
 */
export function extractOutline(markdown: string): DocumentOutline {
  const engine = md ?? createMarkdown();
  md = engine;
  const { body } = splitFrontMatter(markdown);
  const env: RenderEnv = {};
  const tokens = engine.parse(body, env);
  const parts: string[] = [];
  for (const t of tokens) {
    if (t.type === 'inline') {
      // Join a block's inline pieces directly (a link's text sits between text tokens), and blocks with a space.
      parts.push(
        (t.children ?? [])
          .map((c) =>
            c.type === 'text' || c.type === 'code_inline' || c.type === 'math_inline'
              ? c.content
              : c.type === 'softbreak' || c.type === 'hardbreak'
                ? ' '
                : '',
          )
          .join(''),
      );
    } else if (t.type === 'fence' || t.type === 'code_block' || t.type === 'math_block') {
      parts.push(t.content);
    }
  }
  const headings = env.toc ?? [];
  return {
    title: headings.find((h) => h.level === 1)?.text ?? null,
    headings,
    text: parts.join(' ').replace(/\s+/g, ' ').trim(),
    ...collectLinks(tokens),
  };
}
