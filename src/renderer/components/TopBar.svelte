<script lang="ts">
  import type { Tab } from '../state/tabs.svelte';

  interface Props {
    tabs: readonly Tab[];
    activeId: number;
    label: (tab: Tab) => string;
    platform: 'darwin' | 'win32' | 'linux';
    themeName: string;
    maximized: boolean;
    canOpenInEditor: boolean;
    onActivate: (id: number) => void;
    onClose: (id: number) => void;
    onNewTab: () => void;
    onToggleRail: () => void;
    onToggleTheme: () => void;
    onSearch: () => void;
    /** A tab dropped outside the window opens in a new window there. */
    onDetach: (tab: Tab, screenX: number, screenY: number) => void;
    onOpenInEditor: () => void;
    /** The active page is bookmarked. */
    bookmarked: boolean;
    canBookmark: boolean;
    onToggleBookmark: () => void;
    /** The active tab has pages to go back or forward to. */
    canBack: boolean;
    canForward: boolean;
    onBack: () => void;
    onForward: () => void;
    /** Right-click (or the context-menu key) on a tab. */
    onTabMenu: (tab: Tab, event: MouseEvent) => void;
  }

  let {
    tabs,
    activeId,
    label,
    platform,
    themeName,
    maximized,
    canOpenInEditor,
    onActivate,
    onClose,
    onNewTab,
    onToggleRail,
    onToggleTheme,
    onSearch,
    onDetach,
    onOpenInEditor,
    bookmarked,
    canBookmark,
    onToggleBookmark,
    canBack,
    canForward,
    onBack,
    onForward,
    onTabMenu,
  }: Props = $props();

  const backLabel = $derived(platform === 'darwin' ? 'Back (⌘[)' : 'Back (Alt+Left)');
  const forwardLabel = $derived(platform === 'darwin' ? 'Forward (⌘])' : 'Forward (Alt+Right)');

  let tablist: HTMLElement | undefined = $state();

  function onTabKey(event: KeyboardEvent, id: number): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onActivate(id);
      return;
    }
    // Arrow keys move between tabs, as in any tab list.
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const i = tabs.findIndex((t) => t.id === id);
    const next = tabs[(i + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    if (!next) return;
    onActivate(next.id);
    queueMicrotask(() => tablist?.querySelector<HTMLElement>(`[data-tab="${next.id}"]`)?.focus());
  }

  function onDragStart(event: DragEvent, tab: Tab): void {
    if (!tab.path || !event.dataTransfer) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', tab.path);
  }

  function onDragEnd(event: DragEvent, tab: Tab): void {
    const outside =
      event.screenX < window.screenX ||
      event.screenX > window.screenX + window.outerWidth ||
      event.screenY < window.screenY ||
      event.screenY > window.screenY + window.outerHeight;
    if (outside && event.dataTransfer?.dropEffect === 'none') onDetach(tab, event.screenX, event.screenY);
  }

  function onTabMouse(event: MouseEvent, id: number): void {
    if (event.button === 1) {
      event.preventDefault();
      onClose(id);
    }
  }
</script>

<header class="bar">
  <div class="lights" aria-hidden="true"></div>
  <button class="ibtn" aria-label="Toggle sidebar" onclick={onToggleRail}>
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <rect x="2" y="3" width="12" height="10" rx="2" /><path d="M6 3v10" />
    </svg>
  </button>
  <button class="ibtn nav-btn" aria-label="Back" title={backLabel} disabled={!canBack} onclick={onBack}>
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M10 3.5 5.5 8l4.5 4.5" />
    </svg>
  </button>
  <button class="ibtn nav-btn" aria-label="Forward" title={forwardLabel} disabled={!canForward} onclick={onForward}>
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
  </button>
  <div class="tabs" role="tablist" aria-label="Open documents" bind:this={tablist}>
    {#each tabs as tab (tab.id)}
      <div
        class="tab"
        class:on={tab.id === activeId}
        class:gone={tab.gone}
        role="tab"
        tabindex={tab.id === activeId ? 0 : -1}
        aria-selected={tab.id === activeId}
        title={tab.path ?? 'New tab'}
        data-tab={tab.id}
        draggable={tab.path !== null}
        ondragstart={(e) => onDragStart(e, tab)}
        ondragend={(e) => onDragEnd(e, tab)}
        onclick={() => onActivate(tab.id)}
        onkeydown={(e) => onTabKey(e, tab.id)}
        onauxclick={(e) => onTabMouse(e, tab.id)}
        oncontextmenu={(e) => {
          e.preventDefault();
          onTabMenu(tab, e);
        }}
      >
        <span>{label(tab)}</span>
        <button
          class="tab-x"
          aria-label="Close {label(tab)}"
          tabindex="-1"
          onclick={(e) => {
            e.stopPropagation();
            onClose(tab.id);
          }}
        >
          <svg
            width="10"
            height="10"
            viewBox="0 0 10 10"
            fill="none"
            stroke="currentColor"
            stroke-width="1.4"
            aria-hidden="true"
          >
            <path d="m2 2 6 6M8 2 2 8" />
          </svg>
        </button>
      </div>
    {/each}
    <button class="ibtn newtab" aria-label="New tab" onclick={onNewTab}>
      <svg
        width="12"
        height="12"
        viewBox="0 0 12 12"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        aria-hidden="true"
      >
        <path d="M6 2v8M2 6h8" />
      </svg>
    </button>
  </div>
  <div class="grow drag"></div>
  <button class="ibtn" aria-label="Search" onclick={onSearch}>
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
  </button>
  <button class="ibtn" aria-label="Theme: {themeName}" onclick={onToggleTheme}>
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="5.5" /><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" />
    </svg>
    <span class="lbl">{themeName}</span>
  </button>
  <button
    class="ibtn bookmark-btn"
    class:on={bookmarked}
    aria-pressed={bookmarked}
    aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark this page'}
    title={bookmarked ? 'Remove bookmark' : 'Bookmark this page'}
    disabled={!canBookmark}
    onclick={onToggleBookmark}
  >
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill={bookmarked ? 'currentColor' : 'none'}
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M4.5 2.5h7v11L8 11l-3.5 2.5z" />
    </svg>
  </button>
  <button class="ibtn" aria-label="Open in editor" disabled={!canOpenInEditor} onclick={onOpenInEditor}>
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <path d="M9 3h4v4M13 3 7.5 8.5M11 9.5V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2.5" />
    </svg>
    <span class="lbl">Open in editor</span>
  </button>
  {#if platform !== 'darwin'}
    <div class="wincontrols">
      <button aria-label="Minimise" onclick={() => window.lectern.win.minimize()}>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true">
          <path d="M0 5h10" />
        </svg>
      </button>
      <button aria-label={maximized ? 'Restore' : 'Maximise'} onclick={() => window.lectern.win.toggleMaximize()}>
        {#if maximized}
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true">
            <rect x=".5" y="2.5" width="7" height="7" /><path d="M2.5 2.5v-2h7v7h-2" />
          </svg>
        {:else}
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true">
            <rect x=".5" y=".5" width="9" height="9" />
          </svg>
        {/if}
      </button>
      <button class="close" aria-label="Close window" onclick={() => window.lectern.win.close()}>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true">
          <path d="m0 0 10 10M10 0 0 10" />
        </svg>
      </button>
    </div>
  {/if}
</header>
