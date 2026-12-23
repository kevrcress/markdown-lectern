<script lang="ts">
  import type { TocEntry } from '@lectern/renderer-core';
  import type { BookmarkHeading } from '../../shared/api';
  import { handleDocClick, whereTo, type Where } from '../links';
  import { wikis } from '../state/wikis.svelte';
  import { timeAgo } from '../time';
  import type { WikiView } from '../state/wikis.svelte';
  import WikiTree from './WikiTree.svelte';

  interface Props {
    outline: readonly TocEntry[];
    active: number;
    hasDocument: boolean;
    /** The active tab's wiki, or undefined in single-file mode. */
    wiki: WikiView | undefined;
    currentPath: string | null;
    platform: 'darwin' | 'win32' | 'linux';
    shortcut: (mac: string, other: string) => string;
    onGo: (index: number) => void;
    onJump: () => void;
    onOpenPage: (absPath: string, where: Where, anchor?: string | null) => void;
    /** A sidebar link to a local file that is not a page. */
    onAttachment: (target: string) => void;
    onToggleNode: (id: string) => void;
    pinned: boolean;
    onTogglePin: () => void;
    onLinkMap: () => void;
    onHealth: () => void;
    /** This wiki's bookmarked pages and sections, with the pages' current titles. */
    bookmarks: readonly { path: string; title: string; heading?: BookmarkHeading }[];
    /** Right-click on a page or folder in the tree or the bookmarks list. */
    onPathMenu: (absPath: string, kind: 'file' | 'folder', event: MouseEvent, heading?: BookmarkHeading) => void;
    /** Right-click on a heading of the page being read. */
    onHeadingMenu: (heading: TocEntry, event: MouseEvent) => void;
  }

  let {
    outline,
    active,
    hasDocument,
    wiki,
    currentPath,
    platform,
    shortcut,
    onGo,
    onJump,
    onOpenPage,
    onAttachment,
    onToggleNode,
    pinned,
    onTogglePin,
    onLinkMap,
    onHealth,
    bookmarks,
    onPathMenu,
    onHeadingMenu,
  }: Props = $props();

  let tree: HTMLElement | undefined = $state();
  /** "Recently changed" shows this many pages; the section can be folded away. */
  const RECENT_SHOWN = 5;
  let recentOpen = $state(true);
  let now = $state(Date.now());
  $effect(() => {
    const timer = window.setInterval(() => (now = Date.now()), 30_000);
    return () => window.clearInterval(timer);
  });
  const recent = $derived(wiki ? wiki.recent.slice(0, RECENT_SHOWN) : []);
  let menuButton: HTMLButtonElement | undefined = $state();

  const currentRel = $derived(wiki && currentPath ? wiki.index.rel(currentPath) : null);

  // Keep the active heading (and in a wiki, the current page) in view as the document scrolls.
  $effect(() => {
    const el =
      tree?.querySelector<HTMLElement>(`.outline [data-index="${active}"]`) ??
      tree?.querySelector<HTMLElement>('.row.cur');
    el?.scrollIntoView({ block: 'nearest' });
  });

  /** Links in a GitHub wiki's `_Sidebar` open pages like the tree does; anything else is handled as in a page. */
  function onSidebarClick(event: MouseEvent): void {
    handleDocClick(event, {
      openInternal: (target, _anchor, where) => onOpenPage(target, where),
      openAttachment: onAttachment,
      scrollToAnchor: () => {},
      broken: () => {},
    });
  }

  export function openMenu(): void {
    const r = menuButton?.getBoundingClientRect();
    if (r) window.lectern.win.popupMenu(r.left, r.bottom + 4);
  }
</script>

<aside class="rail" aria-label="Sidebar">
  <div class="rail-top drag">
    <div class="lights" aria-hidden="true"></div>
    {#if platform !== 'darwin'}
      <button class="ibtn winmenu no-drag" aria-label="Application menu" bind:this={menuButton} onclick={openMenu}>
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          aria-hidden="true"
        >
          <path d="M3 4.5h10M3 8h10M3 11.5h10" />
        </svg>
      </button>
    {/if}
  </div>
  <button class="jump" onclick={onJump}>
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" />
    </svg>
    <span>{wiki ? 'Jump to page or heading' : 'Jump to heading or file'}</span>
    <span class="kbd">{shortcut('⌘K', 'Ctrl+K')}</span>
  </button>
  {#if wiki}
    <div class="rail-label rail-label-row">
      <span class="rail-title">{wiki.title}</span>
      <button class="ibtn rail-pin" aria-label="Link map" title="Link map" onclick={onLinkMap}>
        <svg
          width="13"
          height="13"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.4"
          aria-hidden="true"
        >
          <path d="M5.4 5.2l4.4-1M5 6.6l2.4 4.2M11.2 5.4l-2 5.2" />
          <circle cx="3.8" cy="5.4" r="1.7" /><circle cx="11.6" cy="3.8" r="1.7" /><circle cx="8.4" cy="12.2" r="1.7" />
        </svg>
      </button>
      <button class="ibtn rail-pin" aria-label="Wiki health" title="Wiki health" onclick={onHealth}>
        <svg
          width="13"
          height="13"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M1.5 8.5h3l2-5 3 9 2-4h3" />
        </svg>
      </button>
      <button
        class="ibtn rail-pin"
        class:on={pinned}
        aria-pressed={pinned}
        aria-label={pinned ? `Unpin ${wiki.title}` : `Pin ${wiki.title} to the start screen`}
        title={pinned ? 'Unpin' : 'Pin to start screen'}
        onclick={onTogglePin}
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill={pinned ? 'currentColor' : 'none'}
          stroke="currentColor"
          stroke-width="1.4"
          aria-hidden="true"
        >
          <path d="M6 2.5h4l-.5 4 2.5 2.5H4L6.5 6.5zM8 9v4.5" />
        </svg>
      </button>
    </div>
  {:else if hasDocument}
    <div class="rail-label">On this page</div>
  {/if}
  {#if wiki?.chrome.sidebar}
    <!-- A GitHub wiki's own sidebar (`_Sidebar.md`), rendered and sanitized like a page. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <nav class="wiki-sidebar" aria-label="Wiki sidebar" onclick={onSidebarClick}>
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      {@html wiki.chrome.sidebar}
    </nav>
  {/if}
  {#if wiki && bookmarks.length > 0}
    <nav class="rail-bookmarks" aria-labelledby="rail-bookmarks-h">
      <div class="rail-label" id="rail-bookmarks-h">Bookmarked</div>
      {#each bookmarks as b (`${b.path}#${b.heading?.id ?? ''}`)}
        {@const current = b.path === currentPath && !b.heading}
        <div
          class="row"
          class:cur={current}
          role="none"
          oncontextmenu={(e) => {
            e.preventDefault();
            onPathMenu(b.path, 'file', e, b.heading);
          }}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 16 16"
            fill="currentColor"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M4.5 2.5h7v11L8 11l-3.5 2.5z" />
          </svg>
          <button
            class="row-label"
            aria-current={current ? 'page' : undefined}
            title={b.heading ? `${b.title} › ${b.heading.text}` : undefined}
            onclick={(e) => onOpenPage(b.path, whereTo(e), b.heading?.id ?? null)}
          >
            {b.heading ? `${b.title} › ${b.heading.text}` : b.title}
          </button>
        </div>
      {/each}
    </nav>
  {/if}
  {#if wiki && recent.length > 0}
    <nav class="rail-bookmarks rail-recent" aria-label="Recently changed">
      <button class="rail-label rail-fold" aria-expanded={recentOpen} onclick={() => (recentOpen = !recentOpen)}>
        <svg width="8" height="8" viewBox="0 0 8 8" fill="currentColor" aria-hidden="true">
          <path d={recentOpen ? 'M0 2h8L4 7z' : 'M2 0v8l5-4z'} />
        </svg>
        Recently changed
      </button>
      {#if recentOpen}
        {#each recent as r (r.path)}
          {@const rel = wiki.index.rel(r.path) ?? r.path}
          <div
            class="row"
            class:cur={r.path === currentPath}
            role="none"
            oncontextmenu={(e) => {
              e.preventDefault();
              onPathMenu(r.path, 'file', e);
            }}
          >
            <button
              class="row-label"
              title={wiki.index.crumbs(rel).join(' / ')}
              aria-current={r.path === currentPath ? 'page' : undefined}
              onclick={(e) => onOpenPage(r.path, whereTo(e))}
            >
              {wikis.pageTitle(wiki, r.path)}
            </button>
            <span class="row-when">{timeAgo(r.mtimeMs, now)}</span>
          </div>
        {/each}
      {/if}
    </nav>
  {/if}
  {#if wiki && (bookmarks.length > 0 || recent.length > 0 || wiki.chrome.sidebar)}
    <div class="rail-label">Pages</div>
  {/if}
  <nav class="tree" aria-label={wiki ? 'Pages and headings' : 'Headings'} bind:this={tree}>
    {#if wiki}
      <WikiTree
        view={wiki}
        {currentRel}
        {outline}
        activeHeading={active}
        {onOpenPage}
        onToggle={onToggleNode}
        {onGo}
        {onPathMenu}
        {onHeadingMenu}
      />
    {:else if outline.length > 0}
      <div class="outline solo">
        {#each outline as h, i (h.id + i)}
          <button
            class="l{h.level}"
            class:on={i === active}
            data-index={i}
            aria-current={i === active ? 'location' : undefined}
            title={h.text}
            onclick={() => onGo(i)}
            oncontextmenu={(e) => {
              e.preventDefault();
              onHeadingMenu(h, e);
            }}
          >
            <span class="clamp">{h.text}</span>
          </button>
        {/each}
      </div>
    {:else if hasDocument}
      <p class="rail-empty">No headings in this document.</p>
    {/if}
  </nav>
  <div class="rail-foot">
    {#if wiki}
      <span class="dot" aria-hidden="true"></span><span>Watching folder for changes</span>
    {:else if hasDocument}
      <span class="dot" aria-hidden="true"></span><span>Watching file for changes</span>
    {:else}
      <span>No file open</span>
    {/if}
  </div>
</aside>
