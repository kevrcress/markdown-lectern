import type { MarkdownIt, StateBlock, StateInline } from 'markdown-it';
import type { RenderEnv } from './env';
import { escapeHtml, lineAttr } from './util';

/**
 * `$…$`, `$$…$$` and ```` ```math ```` formulas, as on GitHub and Azure DevOps.
 *
 * Dollar signs are far more often money or shell variables, so the inline rule is strict: no letter, digit or
 * `$` may touch the outside of either dollar sign, and no space the inside. "$5 to $10" and "$HOME/$PATH" stay text.
 */

const WORD = /[\w$]/;
const SPACE = /\s/;

function note(env: unknown): void {
  (env as RenderEnv).hasMath = true;
}

/** Index of the next unescaped `mark` before `max`, or -1. */
function closing(src: string, from: number, max: number, mark: string): number {
  for (let i = from; i < max; i++) {
    if (src[i] === '\\') i++;
    else if (src[i] === '$') return src.startsWith(mark, i) && i + mark.length <= max ? i : -1;
  }
  return -1;
}

function inlineRule(state: StateInline, silent: boolean): boolean {
  const { src, pos, posMax } = state;
  if (src[pos] !== '$' || (pos > 0 && WORD.test(src[pos - 1] ?? ''))) return false;
  const mark = src[pos + 1] === '$' ? '$$' : '$';
  const start = pos + mark.length;
  const end = closing(src, start, posMax, mark);
  if (end <= start) return false;
  const after = end + mark.length;
  if (after < src.length && WORD.test(src[after] ?? '')) return false;
  let content = src.slice(start, end);
  if (mark === '$') {
    if (SPACE.test(content[0] ?? '') || SPACE.test(content.at(-1) ?? '')) return false;
    // GitHub's $`…`$ form; any other backtick means a code span that only happens to sit between dollars.
    if (/^`[^`]+`$/.test(content)) content = content.slice(1, -1);
    else if (content.includes('`')) return false;
  }
  if (content.trim() === '') return false;
  if (!silent) {
    const token = state.push('math_inline', 'math', 0);
    token.content = content.trim();
    token.markup = mark;
    note(state.env);
  }
  state.pos = after;
  return true;
}

function blockRule(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  const lineText = (line: number): string =>
    state.src.slice((state.bMarks[line] ?? 0) + (state.tShift[line] ?? 0), state.eMarks[line]).trim();
  if ((state.sCount[startLine] ?? 0) - state.blkIndent >= 4) return false;
  let text = lineText(startLine);
  if (!text.startsWith('$$')) return false;
  text = text.slice(2);
  const body: string[] = [];
  let line = startLine;
  for (;;) {
    const at = text.indexOf('$$');
    if (at !== -1) {
      // Text after the closing marks: this is a paragraph, for the inline rule.
      if (at !== text.length - 2) return false;
      body.push(text.slice(0, at));
      break;
    }
    body.push(text);
    line++;
    // A formula never spans a blank line, so a stray `$$` cannot swallow the rest of the page.
    if (line >= endLine || (state.sCount[line] ?? 0) < state.blkIndent) return false;
    text = lineText(line);
    if (text === '') return false;
  }
  const content = body.join('\n').trim();
  if (content === '') return false;
  if (silent) return true;
  state.line = line + 1;
  const token = state.push('math_block', 'math', 0);
  token.block = true;
  token.content = content;
  token.map = [startLine, state.line];
  token.markup = '$$';
  note(state.env);
  return true;
}

/** A formula as MathML, or its source when it is not valid. */
function formula(content: string, display: boolean, env: RenderEnv | undefined): string {
  const mark = display ? '$$' : '$';
  return (
    env?.renderMath?.(content, display) ??
    `<code class="math-error" title="This formula could not be shown">${escapeHtml(mark + content + mark)}</code>`
  );
}

export function renderMathBlock(content: string, env: RenderEnv | undefined, line: string): string {
  return `<div class="math-block"${line}>${formula(content, true, env)}</div>\n`;
}

export function mathPlugin(md: MarkdownIt): void {
  md.inline.ruler.after('escape', 'math_inline', inlineRule);
  md.block.ruler.before('fence', 'math_block', blockRule, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
  md.renderer.rules['math_inline'] = (tokens, idx, _options, env: RenderEnv | undefined) => {
    const token = tokens[idx];
    if (!token) return '';
    const display = token.markup === '$$';
    const html = formula(token.content, display, env);
    return display ? `<span class="math-block">${html}</span>` : html;
  };
  md.renderer.rules['math_block'] = (tokens, idx, _options, env: RenderEnv | undefined) =>
    renderMathBlock(tokens[idx]?.content ?? '', env, lineAttr(tokens[idx]));
}
