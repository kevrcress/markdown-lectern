<script lang="ts">
  import { imagePlaceholder, type TocEntry } from '@lectern/renderer-core';
  import type { Theme } from '@lectern/renderer-core/themes';
  import type { ScrollAnchor, ThemeEntry } from '../../shared/api';
  import { displayFolder } from '../doc';
  import { handleCopyClick, handleDocClick, type Where } from '../links';
  import { drawAllDiagrams, drawDiagrams } from '../mermaid';
  import type { PageAnchor, Spot, Tab } from '../state/tabs.svelte';
  import type { WikiView } from '../state/wikis.svelte';
  import { showToast } from '../state/ui.svelte';
  import { markZoomable, zoomItem, zoomTarget, type ZoomItem } from '../zoom';
  import Backlinks from './Backlinks.svelte';
  import LinkPreview from './LinkPreview.svelte';
  import ZoomView from './ZoomView.svelte';

  interface Props {
    tab: Tab;
    /** What assistive tech calls this document. */
    name?: string;
    theme: ThemeEntry;
    homeDir: string | undefined;
    /** The tab's wiki, for the "Wiki / Folder / Page" breadcrumb. */
    wiki: WikiView | undefined;
    onInternal: (target: string, anchor: string | null, where: Where) => void;
    /** A link to a local file that is not a Markdown page. */
    onAttachment: (target: string) => void;
    /** Open a page from the "Linked from" list. */
    onOpenPage: (path: string, where: Where) => void;
    /** Right-click on a link to another page. */
    onLinkMenu: (target: string, anchor: string | null, event: MouseEvent) => void;
    /** Right-click on a heading. */
    onHeadingMenu: (heading: TocEntry, event: MouseEvent) => void;
    onLoadImages: () => void;
    /** "Search for …" on the broken-link popover. */
    onSearch: (query: string) => void;
    activeHeading?: number;
    progress?: number;
    long?: boolean;
    pastFirstScreen?: boolean;
  }

  let {
    tab,
    name = 'Document',
    theme,
    homeDir,
    wiki,
    onInternal,
    onAttachment,
    onOpenPage,
    onLinkMenu,
    onHeadingMenu,
    onLoadImages,
    onSearch,
    activeHeading = $bindable(0),
    progress = $bindable(0),
    long = $bindable(false),
    pastFirstScreen = $bindable(false),
  }: Props = $props();

  let scroller: HTMLElement | undefined = $state();
  let body: HTMLElement | undefined = $state();
  let popover = $state<{ top: number; left: number; target: string; text: string } | null>(null);
  /** The enlarged image or diagram, and the element it came from (focus returns there on close). */
  let zoom = $state<{ item: ZoomItem; opener: HTMLElement } | null>(null);

  // The rail lists h2 to h4; the h1 is the page title.
  const outline = $derived<TocEntry[]>(tab.doc ? tab.doc.result.toc.filter((h) => h.level >= 2 && h.level <= 4) : []);

  // Wiki: "Wiki name / Folder / Page". Single file: the folder path and the file name.
  const crumbs = $derived.by(() => {
    if (!tab.path) return { folder: '', file: '' };
    const rel = wiki ? wiki.index.rel(tab.path) : null;
    if (wiki && rel !== null) {
      const titles = wiki.index.crumbs(rel);
      return { folder: [wiki.title, ...titles.slice(0, -1)].join(' / '), file: titles.at(-1) ?? '' };
    }
    const i = tab.path.lastIndexOf('/');
    return { folder: displayFolder(tab.path.slice(0, i) || '/', homeDir), file: tab.path.slice(i + 1) };
  });

  /** Give the document keyboard focus (quick open returns focus here when it closes). */
  export function focus(): void {
    scroller?.focus({ preventScroll: true });
  }

  /** The rendered document, for find in page. */
  export function content(): HTMLElement | null {
    return body ?? null;
  }

  const reduceMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function byId(id: string): HTMLElement | null {
    return body?.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`) ?? null;
  }

  function headingEls(): HTMLElement[] {
    return outline.map((h) => byId(h.id)).filter((e): e is HTMLElement => e !== null);
  }

  /** Offset of `el` from the top of the scroll content. */
  function contentTop(el: Element): number {
    if (!scroller) return 0;
    return scroller.scrollTop + el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  }

  /** Scroll so `el` lands 24px below the top, smoothly unless reduced motion is on. */
  function scrollToEl(el: Element, smooth: boolean): void {
    scroller?.scrollTo({ top: contentTop(el) - 24, behavior: smooth && !reduceMotion() ? 'smooth' : 'auto' });
  }

  /** Scroll-spy, per the design: the active heading is the last whose top is above a line 120px down. */
  function spy(): void {
    if (!scroller) return;
    const top = scroller.getBoundingClientRect().top;
    const els = headingEls();
    let cur = 0;
    els.forEach((h, i) => {
      if (h.getBoundingClientRect().top - top < 120) cur = i;
    });
    const max = scroller.scrollHeight - scroller.clientHeight;
    if (els.length > 0 && max > 0 && scroller.scrollTop >= max - 2) cur = els.length - 1;
    activeHeading = cur;
    progress = max > 0 ? scroller.scrollTop / max : 0;
    long = scroller.scrollHeight > scroller.clientHeight * 2.5;
    pastFirstScreen = scroller.scrollTop > scroller.clientHeight;
  }

  let frame = 0;
  function onScroll(): void {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      spy();
    });
  }

  export function scrollTop(): number {
    return scroller?.scrollTop ?? 0;
  }

  export function goToHeading(index: number): void {
    const el = headingEls()[index];
    if (el) scrollToEl(el, true);
  }

  export function stepHeading(delta: 1 | -1): void {
    const els = headingEls();
    if (els.length === 0) return;
    goToHeading(Math.max(0, Math.min(els.length - 1, activeHeading + delta)));
  }

  export function toTop(): void {
    scroller?.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
  }

  /** The last heading at or above the top of the viewport, and how far below it we are. */
  export function captureAnchor(): ScrollAnchor {
    if (!scroller || !body) return { id: null, offset: 0 };
    const y = scroller.scrollTop;
    let best: HTMLElement | null = null;
    for (const h of body.querySelectorAll<HTMLElement>('h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]')) {
      if (contentTop(h) <= y + 1) best = h;
      else break;
    }
    return best ? { id: best.id, offset: y - contentTop(best) } : { id: null, offset: y };
  }

  /** Resolves when an image has loaded or failed, or after five seconds at most. */
  function imageSettled(img: HTMLImageElement): Promise<void> {
    if (img.complete) return Promise.resolve();
    return new Promise((resolve) => {
      const done = (): void => resolve();
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
      window.setTimeout(done, 5000);
    });
  }

  /**
   * Get the document ready to print: every diagram drawn (for the print theme, which differs from the
   * screen theme only for dark themes), every lazy image loaded and every collapsed section opened.
   * Returns a function that puts the screen back as it was.
   */
  export async function preparePrint(printing: Theme): Promise<() => Promise<void>> {
    const el = body;
    if (!el) return () => Promise.resolve();
    const closed = [...el.querySelectorAll<HTMLDetailsElement>('details:not([open])')];
    for (const d of closed) d.open = true;
    const images = [...el.querySelectorAll<HTMLImageElement>('img')].map((img) => {
      img.loading = 'eager';
      return imageSettled(img);
    });
    await Promise.all([drawAllDiagrams(el, printing), document.fonts.ready, ...images]);
    return async () => {
      for (const d of closed) d.open = false;
      await drawAllDiagrams(el, theme);
    };
  }

  let flashTimers: number[] = [];

  /**
   * Highlight the changed block, or the nearest block that starts before it: shown for a moment, then faded out.
   * With `inViewOnly`, nothing scrolls and a block that is not on screen is left alone.
   */
  function flash(line: number, inViewOnly = false): void {
    if (!body || !scroller) return;
    let target: HTMLElement | null = null;
    for (const el of body.querySelectorAll<HTMLElement>(':scope > [data-line]')) {
      if (Number(el.dataset['line']) <= line) target = el;
      else break;
    }
    if (!target) return;
    if (inViewOnly) {
      const r = target.getBoundingClientRect();
      const s = scroller.getBoundingClientRect();
      if (r.bottom <= s.top || r.top >= s.bottom) return;
    } else {
      scrollToEl(target, true);
    }
    highlight(target);
  }

  /** Mark an element for a moment, then fade the mark out. */
  function highlight(el: HTMLElement): void {
    for (const t of flashTimers) window.clearTimeout(t);
    for (const old of body?.querySelectorAll('.changed') ?? []) old.classList.remove('changed', 'fading');
    el.classList.add('changed');
    flashTimers = [
      window.setTimeout(() => el.classList.add('fading'), 2200),
      window.setTimeout(() => el.classList.remove('changed', 'fading'), 3200),
    ];
  }

  let placed = 0;
  /**
   * Put the reader at a place on the page. The app's fonts load when text first needs them, and wrap it
   * differently from the font shown until then, so a place found before they arrive is found again after,
   * unless the reader has scrolled in the meantime.
   */
  function place(put: () => void): void {
    put();
    if (!scroller || document.fonts.status !== 'loading') return;
    const mine = ++placed;
    const at = scroller.scrollTop;
    void document.fonts.ready.then(() => {
      if (mine !== placed || scroller?.scrollTop !== at) return;
      put();
      spy();
    });
  }

  /** Scroll to a broken link or missing image and mark it. It may be gone if the page was edited meanwhile. */
  function showSpot(spot: Spot): void {
    if (!body || !scroller) return;
    const el =
      spot.kind === 'link'
        ? [...body.querySelectorAll<HTMLElement>('a.broken')].find((a) => a.getAttribute('href') === spot.ref)
        : [...body.querySelectorAll<HTMLElement>('.missing')].find(
            (m) => m.querySelector('code')?.textContent === spot.ref,
          );
    if (!el) {
      scroller.scrollTop = 0;
      return;
    }
    for (let d = el.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
    place(() => {
      if (scroller) scroller.scrollTop = contentTop(el) - scroller.clientHeight / 3;
    });
    highlight(el);
  }

  export function afterRender(opts: {
    anchor?: PageAnchor | null;
    restore?: ScrollAnchor;
    scrollTop?: number;
    flashLine?: number | null;
    flashLineInView?: number | null;
  }): void {
    popover = null;
    placed++;
    if (!scroller) return;
    if (opts.anchor && typeof opts.anchor !== 'string') {
      showSpot(opts.anchor);
    } else if (opts.anchor) {
      const el = byId(opts.anchor);
      if (el) place(() => scrollToEl(el, false));
      else scroller.scrollTop = 0;
    } else if (opts.restore) {
      const { id, offset } = opts.restore;
      const el = id ? byId(id) : null;
      place(() => {
        if (scroller) scroller.scrollTop = (el ? contentTop(el) : 0) + offset;
      });
    } else if (opts.scrollTop !== undefined) {
      scroller.scrollTop = opts.scrollTop;
    }
    if (opts.flashLine != null) flash(opts.flashLine);
    else if (opts.flashLineInView != null) flash(opts.flashLineInView, true);
    spy();
  }

  /** Enlarge the image or diagram at `target`. Returns false when there is none. */
  function openZoom(target: Element): boolean {
    const el = body ? zoomTarget(target, body) : null;
    const item = el ? zoomItem(el) : null;
    if (!el || !item) return false;
    popover = null;
    zoom = { item, opener: el };
    return true;
  }

  function closeZoom(): void {
    const opener = zoom?.opener;
    zoom = null;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }

  function onClick(event: MouseEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (!target.closest('.linkpop')) popover = null;
    if (openZoom(target)) return;
    if (target.closest('button.copy')) {
      void handleCopyClick(event);
      return;
    }
    if (target.closest('button.load-images')) {
      onLoadImages();
      return;
    }
    handleDocClick(event, {
      openInternal: onInternal,
      openAttachment: onAttachment,
      scrollToAnchor: (id) => {
        const el = byId(id);
        if (el) scrollToEl(el, true);
        else showToast(`The heading “${id}” is not on this page.`);
      },
      broken: (link) => {
        if (!scroller) return;
        const r = link.getBoundingClientRect();
        const s = scroller.getBoundingClientRect();
        popover = {
          top: r.bottom - s.top + scroller.scrollTop + 6,
          left: Math.max(16, r.left - s.left),
          target: shortTarget(link.dataset['target'] ?? link.getAttribute('href') ?? ''),
          text: (link.textContent ?? '').trim(),
        };
      },
    });
  }

  function onContextMenu(event: MouseEvent): void {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLElement>('a[data-link="internal"]');
    const target = link?.dataset['target'];
    if (link && target) {
      event.preventDefault();
      onLinkMenu(target, link.dataset['anchor'] ?? null, event);
      return;
    }
    const id = event.target.closest('h1, h2, h3, h4, h5, h6')?.id;
    const heading = id ? tab.doc?.result.toc.find((h) => h.id === id) : undefined;
    if (!heading) return;
    event.preventDefault();
    onHeadingMenu(heading, event);
  }

  /** Show a link target relative to the wiki root or the document's folder when it is inside it. */
  function shortTarget(target: string): string {
    if (wiki && target.startsWith('/') && !target.startsWith(wiki.root + '/')) return target;
    const root = wiki?.root ?? tab.doc?.folder?.root;
    if (!root || !target.startsWith(root + '/')) return target;
    return (wiki ? '/' : '') + target.slice(root.length + 1);
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') popover = null;
  }

  /** Enter or Space on a focused image or diagram enlarges it. */
  function onDocKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target instanceof Element && openZoom(event.target)) event.preventDefault();
  }

  // After each render or theme change: draw diagrams, replace images that fail to load, update the spy.
  $effect(() => {
    const html = tab.doc?.result.html;
    const currentTheme = theme;
    if (!html || !body || !scroller) return;
    const stop = drawDiagrams(body, scroller, currentTheme);
    markZoomable(body);
    queueMicrotask(spy);
    return stop;
  });

  // A new render or theme redraws what the zoom view copied, so it closes.
  $effect(() => {
    void tab.doc?.result.html;
    void theme;
    zoom = null;
  });

  $effect(() => {
    const el = body;
    if (!el) return;
    const onError = (event: Event): void => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement)) return;
      const path = img.dataset['path'] ?? img.getAttribute('src') ?? '';
      img.replaceWith(imagePlaceholder(document, 'Image not found', path, img.getAttribute('alt') ?? ''));
    };
    el.addEventListener('error', onError, true);
    return () => el.removeEventListener('error', onError, true);
  });
</script>

<svelte:window onkeydown={onKeydown} />

<!-- Delegated clicks for links and buttons inside the document; those are natively focusable. Enter on a
     focused image or diagram enlarges it (onDocKeydown). -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<main
  class="scroll"
  bind:this={scroller}
  onscroll={onScroll}
  onclick={onClick}
  oncontextmenu={onContextMenu}
  onkeydown={onDocKeydown}
  aria-label={name}
  tabindex="-1"
>
  {#if tab.error}
    <div class="doc">
      <div class="missing"><span><strong>Could not open this file</strong><br />{tab.error}</span></div>
    </div>
  {:else if tab.doc}
    <article class="doc">
      <nav class="crumbs" aria-label="Location"><span>{crumbs.folder} /</span><strong>{crumbs.file}</strong></nav>
      <div class="doc-body" bind:this={body}>
        <!-- renderer-core output is sanitized with DOMPurify before it gets here. -->
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html tab.doc.result.html}
      </div>
      {#if wiki && tab.path}
        <Backlinks {wiki} path={tab.path} onOpen={onOpenPage} />
      {/if}
    </article>
    {#if scroller && body}
      <LinkPreview
        {scroller}
        {body}
        docKey={tab.doc.result.html}
        inWiki={wiki !== undefined}
        off={popover !== null || zoom !== null}
        {shortTarget}
      />
    {/if}
    {#if popover}
      <div
        class="linkpop"
        role="dialog"
        aria-label="Broken link"
        style:top="{popover.top}px"
        style:left="{popover.left}px"
      >
        <strong>Page not found</strong>
        <span>
          This link points to <code>{popover.target}</code>, which is not in this {wiki ? 'wiki' : 'folder'}. It may
          have been renamed or moved.
        </span>
        {#if popover.text}
          <button class="btn" onclick={() => popover && onSearch(popover.text)}>Search for “{popover.text}”</button>
        {/if}
      </div>
    {/if}
  {/if}
</main>

{#if zoom}
  <ZoomView item={zoom.item} onClose={closeZoom} />
{/if}
