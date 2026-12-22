import type { MarkdownIt } from 'markdown-it';
import { splitFrontMatter } from './frontmatter';
import { ensureLanguages, highlightSync } from './highlight';
import { createMarkdown } from './markdown/create';
import type { RenderEnv } from './markdown/env';
import { loadMath } from './math';
import { computeBlocks } from './markdown/structure';
import { sanitize } from './sanitize';
import type { FileContext, RenderResult } from './types';

let md: MarkdownIt | null = null;

function getMarkdown(): MarkdownIt {
  const engine = md ?? createMarkdown();
  md = engine;
  return engine;
}

/**
 * Render a Markdown document to sanitized HTML plus its outline, front matter and block fingerprints.
 * Needs a DOM (for DOMPurify). Async only because code grammars load on first use.
 */
export async function render(markdown: string, ctx: FileContext = {}): Promise<RenderResult> {
  const { frontMatter, body } = splitFrontMatter(markdown);
  const env: RenderEnv = {};
  const engine = getMarkdown();
  const tokens = engine.parse(body, env);
  if (env.langs && env.langs.size > 0) await ensureLanguages(env.langs);
  env.highlight = highlightSync;
  if (env.hasMath || env.langs?.has('math')) env.renderMath = await loadMath();
  const raw = engine.renderer.render(tokens, engine.options, env);

  const { root, blockedRemoteImages } = sanitize(raw, ctx);

  if (frontMatter.chips.length > 0) {
    const doc = root.ownerDocument;
    const strip = doc.createElement('div');
    strip.className = 'fm';
    strip.setAttribute('aria-label', 'Front matter');
    for (const chip of frontMatter.chips) {
      const span = doc.createElement('span');
      span.textContent = chip;
      strip.append(span);
    }
    const first = root.firstElementChild;
    if (first?.tagName === 'H1') first.after(strip);
    else root.prepend(strip);
  }

  const toc = env.toc ?? [];
  return {
    html: root.innerHTML,
    title: toc.find((h) => h.level === 1)?.text ?? null,
    toc,
    frontMatter,
    blocks: computeBlocks(tokens, body),
    mermaidCount: env.mermaidCount ?? 0,
    blockedRemoteImages,
  };
}
