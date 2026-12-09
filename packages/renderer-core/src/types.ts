/** A heading collected from a document, used for the outline rail, scroll-spy and `[[_TOC_]]`. */
export interface TocEntry {
  readonly level: 1 | 2 | 3 | 4 | 5 | 6;
  readonly text: string;
  readonly id: string;
}

/** How a link in a document should behave. The host decides; renderer-core only records the answer. */
export type LinkResolution =
  | { readonly kind: 'external'; readonly href: string }
  | { readonly kind: 'anchor'; readonly anchor: string }
  | { readonly kind: 'internal'; readonly target: string; readonly anchor?: string }
  | { readonly kind: 'asset'; readonly target: string }
  | { readonly kind: 'broken'; readonly target: string; readonly anchor?: string }
  | { readonly kind: 'blocked'; readonly href: string };

/** How an image source should be loaded. */
export type ImageResolution =
  | { readonly kind: 'local'; readonly url: string; readonly path: string }
  | { readonly kind: 'remote'; readonly url: string }
  | { readonly kind: 'missing'; readonly path: string }
  | { readonly kind: 'blocked'; readonly src: string };

/**
 * Everything renderer-core needs to know about where a document lives.
 * The host (Electron main, a browser extension) supplies the resolvers; renderer-core never touches a filesystem.
 */
export interface FileContext {
  /** Absolute path (or URL) of the document, forward slashes. Used only for display and as a cache key. */
  readonly filePath?: string;
  /** Turn a link `href` into a resolution. Defaults to {@link defaultResolveLink}. */
  readonly resolveLink?: (href: string) => LinkResolution;
  /** Turn an image `src` into a resolution. Defaults to {@link defaultResolveImage}. */
  readonly resolveImage?: (src: string) => ImageResolution;
  /** Load `http(s)` images. Default false: they render as a placeholder with a "Load images" action. */
  readonly allowRemoteImages?: boolean;
}

export interface FrontMatter {
  /** Parsed YAML, or null when the block is absent or not a mapping. */
  readonly data: Readonly<Record<string, unknown>> | null;
  /** `key: value` pairs as shown in the metadata strip. */
  readonly chips: readonly string[];
  /** Set when YAML failed to parse; the strip is hidden and the raw block is ignored. */
  readonly error?: string;
}

/** A top-level block of the rendered document, used to find what changed on reload. */
export interface BlockInfo {
  readonly line: number;
  readonly hash: string;
}

export interface RenderResult {
  /** Sanitized HTML for the document body. */
  readonly html: string;
  /** The first h1's text, or null. */
  readonly title: string | null;
  /** All headings h1 to h6 in document order. The outline shows h2 to h4. */
  readonly toc: readonly TocEntry[];
  readonly frontMatter: FrontMatter;
  readonly blocks: readonly BlockInfo[];
  /** Number of Mermaid diagrams, so the host can lazy-load Mermaid only when needed. */
  readonly mermaidCount: number;
  /** Number of remote images held back because `allowRemoteImages` was false. */
  readonly blockedRemoteImages: number;
}
