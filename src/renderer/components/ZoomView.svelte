<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { ZoomItem } from '../zoom';

  interface Props {
    item: ZoomItem;
    onClose: () => void;
  }

  let { item, onClose }: Props = $props();

  /*
   * A modal <dialog> sits in the browser's top layer, so nothing in the document can cover it, and documents
   * cannot make dialogs or popovers of their own (see sanitize.ts). Zooming changes the content's layout size
   * rather than scaling it, so diagrams and SVG images are redrawn sharp at every size; panning scrolls the
   * stage, by dragging, scrolling or the arrow keys.
   */

  const MIN = 0.1;
  const MAX = 8;
  const PAD = 32;

  let dialog: HTMLDialogElement | undefined = $state();
  let stage: HTMLDivElement | undefined = $state();
  let content: HTMLDivElement | undefined = $state();
  let scale = $state(1);
  let fitScale = $state(1);

  const name = $derived(item.kind === 'image' ? item.alt || 'Image' : item.label);

  function fit(): number {
    if (!stage) return 1;
    const w = Math.max(1, stage.clientWidth - PAD * 2);
    const h = Math.max(1, stage.clientHeight - PAD * 2);
    const s = Math.min(w / item.width, h / item.height);
    // Images are not blown up past their own pixels; diagrams are drawn larger, up to three times.
    return Math.max(MIN, Math.min(s, item.kind === 'image' ? 1 : 3));
  }

  /** Zoom to `next`, keeping the point under (x, y), or the middle of the stage, where it is. */
  async function zoomTo(next: number, x?: number, y?: number): Promise<void> {
    if (!stage || !content) return;
    const s = stage.getBoundingClientRect();
    const cx = x ?? s.left + s.width / 2;
    const cy = y ?? s.top + s.height / 2;
    const before = content.getBoundingClientRect();
    const fx = (cx - before.left) / before.width;
    const fy = (cy - before.top) / before.height;
    scale = Math.max(MIN, Math.min(MAX, next));
    await tick();
    const after = content.getBoundingClientRect();
    stage.scrollLeft += after.left + fx * after.width - cx;
    stage.scrollTop += after.top + fy * after.height - cy;
  }

  const zoomBy = (factor: number, x?: number, y?: number): Promise<void> => zoomTo(scale * factor, x, y);

  function onWheel(event: WheelEvent): void {
    // A trackpad pinch arrives as a wheel event with ctrlKey; a plain wheel scrolls (pans).
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    void zoomBy(Math.exp(-event.deltaY * 0.01), event.clientX, event.clientY);
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const actions: Record<string, () => unknown> = {
      '+': () => zoomBy(1.25),
      '=': () => zoomBy(1.25),
      '-': () => zoomBy(0.8),
      _: () => zoomBy(0.8),
      '0': () => zoomTo(fitScale),
      '1': () => zoomTo(1),
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    void action();
  }

  // Drag to pan. A click that did not drag, on the empty stage around the content, closes the view.
  let drag = $state<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || !stage) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    stage.setPointerCapture(event.pointerId);
  }
  function onPointerMove(event: PointerEvent): void {
    if (!drag || drag.id !== event.pointerId || !stage) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    stage.scrollLeft -= dx;
    stage.scrollTop -= dy;
    drag.x = event.clientX;
    drag.y = event.clientY;
  }
  function onPointerUp(event: PointerEvent): void {
    if (!drag || drag.id !== event.pointerId) return;
    const clickedOutside = !drag.moved && !content?.contains(event.target as Node);
    drag = null;
    if (clickedOutside) close();
  }

  function close(): void {
    dialog?.close();
  }

  // A copy of the drawn diagram's SVG node (see zoom.ts), not markup parsed again.
  function diagram(node: HTMLElement, svg: SVGSVGElement): void {
    node.replaceChildren(svg);
  }

  onMount(() => {
    dialog?.showModal();
    fitScale = fit();
    scale = fitScale;
    stage?.focus({ preventScroll: true });
    const onResize = (): void => {
      const wasFit = scale === fitScale;
      fitScale = fit();
      if (wasFit) scale = fitScale;
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  });
</script>

<dialog class="zoom-view" bind:this={dialog} aria-label="Enlarged {name}" onclose={onClose}>
  <div class="zoom-bar">
    <span class="zoom-name">{name}</span>
    <button class="ibtn" aria-label="Zoom out" title="Zoom out (−)" onclick={() => zoomBy(0.8)}>−</button>
    <span class="zoom-level" aria-live="polite">{Math.round(scale * 100)}%</span>
    <button class="ibtn" aria-label="Zoom in" title="Zoom in (+)" onclick={() => zoomBy(1.25)}>+</button>
    <button class="ibtn" title="Fit to window (0)" onclick={() => zoomTo(fitScale)}>Fit</button>
    <button class="ibtn" title="Actual size (1)" onclick={() => zoomTo(1)}>100%</button>
    <button class="ibtn" aria-label="Close" title="Close (Esc)" onclick={close}>✕</button>
  </div>
  <!-- The stage scrolls; arrow keys pan it, +, − and 0 zoom (handled above), Esc closes the dialog. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="zoom-stage"
    class:dragging={drag !== null}
    bind:this={stage}
    tabindex="0"
    role="group"
    aria-label="{name}. Arrow keys move it, plus and minus zoom, Escape closes."
    onwheel={onWheel}
    onkeydown={onKeydown}
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={onPointerUp}
    onpointercancel={() => (drag = null)}
  >
    <div
      class="zoom-content"
      class:diagram={item.kind === 'diagram'}
      bind:this={content}
      style:width="{item.width * scale}px"
      style:height="{item.height * scale}px"
    >
      {#if item.kind === 'image'}
        <img src={item.src} alt={item.alt} draggable="false" />
      {:else}
        <div class="zoom-svg" role="img" aria-label={item.label} use:diagram={item.svg}></div>
      {/if}
    </div>
  </div>
</dialog>
