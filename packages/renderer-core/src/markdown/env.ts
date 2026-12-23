import type { TocEntry } from '../types';

/** Per-render state passed to markdown-it as `env`. */
export interface RenderEnv {
  [key: string | symbol]: unknown;
  /** Synchronous highlighter; languages must already be loaded. Returns inner HTML of `<code>`, or null to fall back to plain text. */
  highlight?: (code: string, lang: string) => string | null;
  /** Formula to MathML, or null when it is not valid. Set only when the document has math. */
  renderMath?: (tex: string, display: boolean) => string | null;
  /** Filled during parsing. */
  toc?: TocEntry[];
  mermaidCount?: number;
  hasMath?: boolean;
  /** Fence languages seen during parsing, so the host can preload grammars. */
  langs?: Set<string>;
}
