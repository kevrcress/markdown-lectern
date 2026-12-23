<script lang="ts">
  import { previewHtml } from '@lectern/renderer-core';
  import { tick, untrack } from 'svelte';
  import { MARKDOWN_FILE } from '../../shared/api';
  import { previewPage } from '../doc';
  import { wikis } from '../state/wikis.svelte';

  /**
   * A card over the link under the pointer, or with keyboard focus: the start of the page or section it leads
   * to, a footnote's text, a website's address, or that the page does not exist. Websites are never contacted.
   */
  interface Props {
    scroller: HTMLElement;
    /** The rendered document, whose links get cards. */
    body: HTMLElement;
    /** Changes whenever the document re-renders, which takes the card's link away. */
    docKey: string;
    inWiki: boolean;
    /** Something else is up (the broken-link popover, an enlarged image). */
    off: boolean;
    shortTarget: (target: string) => string;
  }

  let { scroller, body, docKey, inWiki, off, shortTarget }: Props = $props();

  const SHOW_AFTER = 400;
  /** Time to move the pointer from the link onto the card. */
  const HIDE_AFTER = 200;
  const GAP = 6;

  interface Content {
    readonly title?: string;
    /** The page a heading is on, above the title. */
    readonly page?: string;
    readonly html?: string;
    readonly note?: string;
  }

  const id = $props.id();
  /** Compared by value: a live refresh that renders the same HTML keeps the links, and the card. */
  const rendered = $derived(docKey);
  let card = $state.raw<(Content & { readonly link: HTMLAnchorElement }) | null>(null);
  /** Reached with the keyboard: announced to screen readers when it appears. */
  let announced = $state(false);
  let place = $state<{ top: number; left: number } | null>(null);
  let long = $state(false);
  let el: HTMLElement | undefined = $state();

  let over: HTMLAnchorElement | null = null;
  let timer = 0;
  let asked = 0;

  async function describe(link: HTMLAnchorElement): Promise<Content | null> {
    const target = link.dataset['target'] ?? '';
    switch (link.dataset['link']) {
      case 'external':
        return { note: link.getAttribute('href') ?? '' };
      case 'broken':
        return {
          title: 'Page not found',
          note: `This link points to ${shortTarget(target)}, which is not in this ${inWiki ? 'wiki' : 'folder'}.`,
        };
      case 'anchor': {
        if (!link.closest('.footnote-ref')) return null;
        const note = body.querySelector(`.footnotes [id="${CSS.escape(decodeURIComponent(link.hash.slice(1)))}"]`);
        const html = note ? previewHtml(note.innerHTML) : '';
        return html ? { html } : null;
      }
      case 'internal': {
        if (!MARKDOWN_FILE.test(target)) return null;
        const anchor = link.dataset['anchor'] ?? null;
        const view = wikis.containing(target);
        const p = await previewPage(target, anchor, view);
        const name = view ? wikis.pageTitle(view, target) : null;
        if (!p.ok) return { title: name ?? shortTarget(target), note: p.error };
        const page = name ?? p.title ?? shortTarget(target);
        const empty = p.html ? {} : { note: p.heading ? 'This section has no text.' : 'This page has no text.' };
        if (p.heading !== null) return { page, title: p.heading, html: p.html, ...empty };
        return { title: page, html: p.html, ...empty };
      }
      default:
        return null;
    }
  }

  async function show(link: HTMLAnchorElement, x: number | null): Promise<void> {
    const mine = ++asked;
    const content = await describe(link);
    if (mine !== asked || !content || off || !link.isConnected) return;
    announced = x === null;
    place = null;
    card = { ...content, link };
    link.setAttribute('aria-describedby', id);
    await tick();
    if (mine !== asked || !el) return;
    // A link that wraps has a box per line: use the one under the pointer.
    const boxes = [...link.getClientRects()];
    const r = boxes.find((b) => x !== null && b.left <= x && x <= b.right) ?? boxes[0] ?? link.getBoundingClientRect();
    const s = scroller.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = el;
    const under = r.bottom - s.top + GAP;
    const above = r.top - s.top - GAP - h;
    place = {
      top: scroller.scrollTop + (under + h > scroller.clientHeight && above >= 0 ? above : under),
      left: Math.max(16, Math.min(r.left - s.left, scroller.clientWidth - w - 16)),
    };
    long = el.scrollHeight > el.clientHeight;
  }

  function hide(): void {
    window.clearTimeout(timer);
    asked++;
    over = null;
    card?.link.removeAttribute('aria-describedby');
    card = null;
  }

  function later(what: () => void, ms: number): void {
    window.clearTimeout(timer);
    timer = window.setTimeout(what, ms);
  }

  const linkAt = (event: Event): HTMLAnchorElement | null =>
    event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[data-link]') : null;

  $effect(() => {
    const root = body;
    const box = scroller;
    const onOver = (event: PointerEvent): void => {
      // Not on touch, and not while selecting text.
      if (event.pointerType === 'touch' || event.buttons !== 0) return;
      const link = linkAt(event);
      if (!link) return;
      if (link === over) {
        // Back on the link before the card went away.
        if (card) window.clearTimeout(timer);
        return;
      }
      hide();
      over = link;
      later(() => void show(link, event.clientX), SHOW_AFTER);
    };
    const onOut = (event: PointerEvent): void => {
      const to = event.relatedTarget;
      if (!over || (to instanceof Node && (over.contains(to) || el?.contains(to)))) return;
      if (card) later(hide, HIDE_AFTER);
      else hide();
    };
    const onFocus = (event: FocusEvent): void => {
      const link = linkAt(event);
      if (!link?.matches(':focus-visible')) return;
      hide();
      later(() => void show(link, null), SHOW_AFTER);
    };
    // Tabbing to a link off screen scrolls to it first, which must not call its card off.
    const onScroll = (): void => {
      if (card) hide();
    };
    root.addEventListener('pointerover', onOver);
    root.addEventListener('pointerout', onOut);
    root.addEventListener('focusin', onFocus);
    root.addEventListener('focusout', hide);
    box.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      hide();
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('pointerout', onOut);
      root.removeEventListener('focusin', onFocus);
      root.removeEventListener('focusout', hide);
      box.removeEventListener('scroll', onScroll);
    };
  });

  $effect(() => {
    void rendered;
    void off;
    // Untracked: hiding reads the card, and showing one must not run this again.
    untrack(hide);
  });
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape') hide();
  }}
  onpointerdown={(e) => {
    if (!(e.target instanceof Node && el?.contains(e.target))) hide();
  }}
  onblur={hide}
/>

<div aria-live={announced ? 'polite' : 'off'}>
  {#if card}
    <div
      {id}
      class="linkcard"
      class:long
      class:bare={!card.title}
      role="tooltip"
      bind:this={el}
      style:visibility={place ? 'visible' : 'hidden'}
      style:top="{place?.top ?? 0}px"
      style:left="{place?.left ?? 0}px"
      onpointerenter={() => window.clearTimeout(timer)}
      onpointerleave={() => later(hide, HIDE_AFTER)}
    >
      {#if card.page}<span class="linkcard-page">{card.page}</span>{/if}
      {#if card.title}<strong class="linkcard-title">{card.title}</strong>{/if}
      {#if card.note}<span class="linkcard-note">{card.note}</span>{/if}
      {#if card.html}
        <!-- Rendered by renderer-core: sanitized with DOMPurify, then stripped of links, images and ids. -->
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        <div class="linkcard-body">{@html card.html}</div>
      {/if}
    </div>
  {/if}
</div>
