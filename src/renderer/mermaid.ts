import type { Theme } from '@lectern/renderer-core/themes';
import type MermaidDefault from 'mermaid';

/**
 * Mermaid, loaded only when a document contains a diagram, and drawn only when a diagram scrolls into
 * view. Colours come from the theme tokens. `securityLevel: 'strict'` keeps diagram text inert, and the
 * page CSP blocks scripts regardless. On a parse error the source stays visible with the message.
 */

// Type-only import: Mermaid itself is loaded with a dynamic import() below, only when a page needs it.
type MermaidApi = typeof MermaidDefault;

let loading: Promise<MermaidApi> | null = null;
let counter = 0;
let configuredFor = '';

function load(): Promise<MermaidApi> {
  loading ??= import('mermaid').then((m) => m.default);
  return loading;
}

function configure(mermaid: MermaidApi, theme: Theme): void {
  const key = themeKey(theme);
  if (key === configuredFor) return;
  configuredFor = key;
  const t = theme.tokens;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    darkMode: theme.dark,
    fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif",
    flowchart: { htmlLabels: false },
    themeVariables: {
      background: t.surface,
      primaryColor: t.bg,
      primaryTextColor: t.heading,
      primaryBorderColor: t['border-strong'],
      secondaryColor: t['surface-2'],
      tertiaryColor: t.surface,
      lineColor: t.muted,
      textColor: t.text,
      mainBkg: t.bg,
      nodeBorder: t['border-strong'],
      clusterBkg: t.surface,
      clusterBorder: t.border,
      edgeLabelBackground: t.surface,
      noteBkgColor: t['note-bg'],
      noteTextColor: t['note-text'],
      noteBorderColor: t['note-border'],
    },
  });
}

/** Identifies a theme version, so a user theme edited on disk redraws its diagrams. */
function themeKey(theme: Theme): string {
  const s = theme.id + JSON.stringify(theme.tokens);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

async function draw(block: HTMLElement, theme: Theme): Promise<void> {
  const source = block.dataset['source'] ?? block.querySelector('.mermaid-src')?.textContent ?? '';
  block.dataset['source'] = source;
  block.dataset['drawn'] = themeKey(theme);
  const mermaid = await load();
  configure(mermaid, theme);
  try {
    const { svg } = await mermaid.render(`lectern-mermaid-${++counter}`, source);
    block.innerHTML = svg; // Mermaid output in strict mode; scripts are blocked by CSP in any case.
    block.removeAttribute('aria-busy');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    block.replaceChildren();
    const p = document.createElement('p');
    p.className = 'mermaid-error';
    p.textContent = `Diagram could not be drawn: ${message}`;
    const pre = document.createElement('pre');
    pre.className = 'mermaid-src';
    pre.textContent = source;
    block.append(p, pre);
  }
}

/**
 * Draw every diagram in `root` as it becomes visible. Returns a cleanup function. Call again after a
 * theme change: diagrams drawn for another theme are redrawn.
 */
export function drawDiagrams(root: HTMLElement, scroller: HTMLElement, theme: Theme): () => void {
  const key = themeKey(theme);
  const blocks = [...root.querySelectorAll<HTMLElement>('.mermaid')].filter((b) => b.dataset['drawn'] !== key);
  if (blocks.length === 0) return () => undefined;
  const observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting || !(e.target instanceof HTMLElement)) continue;
        observer.unobserve(e.target);
        void draw(e.target, theme);
      }
    },
    { root: scroller, rootMargin: '400px 0px' },
  );
  for (const b of blocks) {
    b.setAttribute('aria-busy', 'true');
    observer.observe(b);
  }
  return () => observer.disconnect();
}

/**
 * Draw every diagram in `root` for `theme` now, visible or not, one at a time (Mermaid's configuration is
 * global). Used before printing, where diagrams below the fold would otherwise print as source.
 */
export async function drawAllDiagrams(root: HTMLElement, theme: Theme): Promise<void> {
  const key = themeKey(theme);
  for (const block of root.querySelectorAll<HTMLElement>('.mermaid')) {
    if (block.dataset['drawn'] !== key) await draw(block, theme);
  }
}
