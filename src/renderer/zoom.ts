/** What the zoom view (ZoomView.svelte) shows: a copy of an image, or of a drawn diagram's SVG. */
export type ZoomItem =
  | { kind: 'image'; src: string; alt: string; width: number; height: number }
  | { kind: 'diagram'; svg: SVGSVGElement; label: string; width: number; height: number };

/**
 * Which images and diagrams on the page open in the zoom view, and what it shows for each. An image inside
 * a link follows the link instead. Diagrams open once Mermaid has drawn them; an error or the waiting source
 * does not.
 */

const HINT = 'Press Enter to enlarge';

function isZoomableImage(el: Element): el is HTMLImageElement {
  return el instanceof HTMLImageElement && el.closest('a') === null;
}

function drawnSvg(block: Element): SVGSVGElement | null {
  if (block.querySelector('.mermaid-error')) return null;
  const svg = block.querySelector(':scope > svg');
  return svg instanceof SVGSVGElement ? svg : null;
}

/** The image or diagram block a click or key press on `target` inside `body` should enlarge, if any. */
export function zoomTarget(target: Element, body: Element): HTMLElement | null {
  if (!body.contains(target)) return null;
  if (isZoomableImage(target)) return target;
  const block = target.closest('.mermaid');
  if (block instanceof HTMLElement && body.contains(block) && drawnSvg(block)) return block;
  return null;
}

/** Make the page's images and diagrams reachable with the keyboard. Run after each render. */
export function markZoomable(body: Element): void {
  const els = [...body.querySelectorAll('img'), ...body.querySelectorAll('.mermaid')];
  for (const el of els) {
    if (el instanceof HTMLImageElement && !isZoomableImage(el)) continue;
    el.setAttribute('data-zoom', '');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-description', HINT);
  }
}

/**
 * A copy of a drawn diagram for the zoom view. Mermaid scopes its styles and arrowheads by the SVG's id, so
 * the copy gets its own id everywhere it appears; the size comes from the viewBox.
 */
export function copyDiagram(svg: SVGSVGElement): { svg: SVGSVGElement; width: number; height: number } {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const id = svg.id;
  if (id) {
    const next = `${id}-zoom`;
    for (const el of [copy, ...copy.querySelectorAll('*')]) {
      for (const attr of [...el.attributes]) {
        if (attr.value.includes(id)) el.setAttribute(attr.name, attr.value.replaceAll(id, next));
      }
      if (el.localName === 'style' && el.textContent) el.textContent = el.textContent.replaceAll(id, next);
    }
  }
  copy.removeAttribute('style');
  copy.removeAttribute('width');
  copy.removeAttribute('height');
  const box = svg.viewBox?.baseVal;
  const rect = svg.getBoundingClientRect();
  const width = box && box.width > 0 ? box.width : rect.width;
  const height = box && box.height > 0 ? box.height : rect.height;
  return { svg: copy, width: Math.max(1, width), height: Math.max(1, height) };
}

/** What the zoom view shows for `el` (from zoomTarget), or null if there is nothing to show yet. */
export function zoomItem(el: HTMLElement): ZoomItem | null {
  if (el instanceof HTMLImageElement) {
    if (!el.complete || el.naturalWidth === 0) return null;
    return {
      kind: 'image',
      src: el.currentSrc || el.src,
      alt: el.getAttribute('alt') ?? '',
      width: el.naturalWidth,
      height: el.naturalHeight,
    };
  }
  const svg = drawnSvg(el);
  if (!svg) return null;
  // Mermaid's role description names the kind of diagram ("flowchart-v2", "sequence"…).
  const label = (svg.getAttribute('aria-roledescription') ?? 'diagram').replace(/-v\d+$/, '').replaceAll('-', ' ');
  return { kind: 'diagram', label: `${label[0]?.toUpperCase() ?? ''}${label.slice(1)}`, ...copyDiagram(svg) };
}
