import type { Token } from 'markdown-it';

/** Escape text for HTML element content and double-quoted attributes. */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Plain text of inline child tokens, as headings and anchors see it. */
export function tokensText(children: readonly Token[]): string {
  return children
    .filter((t) => t.type === 'text' || t.type === 'code_inline' || t.type === 'math_inline')
    .map((t) => t.content)
    .join('');
}

/** Plain text of an inline token. */
export function inlineText(inline: Token | undefined): string {
  if (!inline?.children) return inline?.content ?? '';
  return tokensText(inline.children);
}

/** 32-bit FNV-1a, hex. Used to fingerprint blocks so a reload can find the first one that changed. */
export function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** `data-line` attribute for a block token, 1-based, or '' when the token has no source map. */
export function lineAttr(token: Token | undefined): string {
  const line = token?.map?.[0];
  return line === undefined ? '' : ` data-line="${line + 1}"`;
}
