import type { MarkdownIt, StateBlock } from 'markdown-it';
import { ICONS } from './icons';
import { escapeHtml, lineAttr } from './util';
import type { RenderEnv } from './env';
import { renderMathBlock } from './math';

/**
 * Azure DevOps `::: mermaid` blocks. The body is kept as raw text and turned into a `mermaid` fence,
 * so both syntaxes go through one renderer.
 */
function adoMermaidRule(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  const lineText = (line: number): string => {
    const start = (state.bMarks[line] ?? 0) + (state.tShift[line] ?? 0);
    return state.src.slice(start, state.eMarks[line]);
  };
  if ((state.sCount[startLine] ?? 0) - state.blkIndent >= 4) return false;
  if (!/^:::\s*mermaid\s*$/i.test(lineText(startLine))) return false;
  if (silent) return true;

  let next = startLine + 1;
  const body: string[] = [];
  let closed = false;
  for (; next < endLine; next++) {
    const text = lineText(next);
    if (/^:::\s*$/.test(text)) {
      closed = true;
      break;
    }
    const start = state.bMarks[next] ?? 0;
    body.push(state.src.slice(start, state.eMarks[next]));
  }
  state.line = closed ? next + 1 : next;
  const token = state.push('fence', 'code', 0);
  token.info = 'mermaid';
  token.markup = ':::';
  token.content = body.length ? body.join('\n') + '\n' : '';
  token.map = [startLine, state.line];
  return true;
}

/** Fenced code: the design's `.code` block with a language label and copy button; mermaid fences become diagram slots. */
export function codePlugin(md: MarkdownIt): void {
  md.block.ruler.before('fence', 'ado_mermaid', adoMermaidRule, {
    alt: ['paragraph', 'reference', 'blockquote', 'list'],
  });

  const renderCode = (content: string, lang: string, env: RenderEnv | undefined, line: string): string => {
    const highlighted = env?.highlight?.(content, lang) ?? null;
    const body = highlighted ?? escapeHtml(content.replace(/\n$/, ''));
    const label = escapeHtml(lang || 'text');
    return (
      `<div class="code"${line}><div class="code-head"><span class="code-lang">${label}</span>` +
      `<button class="ibtn copy" type="button" aria-label="Copy code">${ICONS.copy}<span>Copy</span></button></div>` +
      `<pre class="code-body"><code>${body}</code></pre></div>\n`
    );
  };

  md.renderer.rules.fence = (tokens, idx, _options, env: RenderEnv | undefined) => {
    const token = tokens[idx];
    if (!token) return '';
    const lang = (token.info.trim().split(/\s+/)[0] ?? '').toLowerCase();
    if (lang === 'mermaid') {
      if (env) env.mermaidCount = (env.mermaidCount ?? 0) + 1;
      return `<div class="mermaid"${lineAttr(token)}><pre class="mermaid-src">${escapeHtml(token.content)}</pre></div>\n`;
    }
    if (lang === 'math') return renderMathBlock(token.content.trim(), env, lineAttr(token));
    return renderCode(token.content, lang, env, lineAttr(token));
  };

  md.renderer.rules.code_block = (tokens, idx, _options, env: RenderEnv | undefined) => {
    const token = tokens[idx];
    return token ? renderCode(token.content, '', env, lineAttr(token)) : '';
  };
}
