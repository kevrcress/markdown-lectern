<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { Tab } from '../state/tabs.svelte';

  /** The current tab's page, or in split view its two pages with a divider to drag between them. */
  interface Props {
    tab: Tab;
    label: (tab: Tab) => string;
    /** One pane's content; `side` says which of the two it is. */
    page: Snippet<[tab: Tab, side: boolean]>;
    onFocusPane: (side: boolean) => void;
    onClosePane: (tab: Tab) => void;
    onShare: (share: number) => void;
  }

  let { tab, label, page, onFocusPane, onClosePane, onShare }: Props = $props();

  const MIN = 0.2;
  const MAX = 0.8;
  const STEP = 0.05;
  /** Narrower than this, two columns would be too thin to read, so the panes stack. */
  const STACK_BELOW = 680;

  let width = $state(0);
  let box: HTMLElement | undefined = $state();
  let dragging = $state(false);

  const panes = $derived(
    tab.side
      ? [
          { tab, side: false },
          { tab: tab.side, side: true },
        ]
      : [{ tab, side: false }],
  );
  const split = $derived(tab.side !== null);
  const stacked = $derived(split && width > 0 && width < STACK_BELOW);

  function resize(share: number): void {
    onShare(Math.min(MAX, Math.max(MIN, share)));
  }

  function onDragStart(event: PointerEvent & { currentTarget: HTMLElement }): void {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragging = true;
  }

  function onDrag(event: PointerEvent): void {
    if (!dragging || !box) return;
    const r = box.getBoundingClientRect();
    resize(stacked ? (event.clientY - r.top) / r.height : (event.clientX - r.left) / r.width);
  }

  function onDividerKey(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const [less, more] = stacked ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    if (event.key === less) resize(tab.share - STEP);
    else if (event.key === more) resize(tab.share + STEP);
    else if (event.key === 'Home') resize(MIN);
    else if (event.key === 'End') resize(MAX);
    else return;
    event.preventDefault();
  }
</script>

<div class="panes" class:split class:stacked class:dragging bind:this={box} bind:clientWidth={width}>
  {#each panes as p (p.side)}
    {#if p.side}
      <!-- A separator that can be moved is a control: it takes focus and arrow keys (ARIA window splitter). -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div
        class="divider"
        role="separator"
        tabindex="0"
        aria-label="Resize the two pages"
        aria-orientation={stacked ? 'horizontal' : 'vertical'}
        aria-valuenow={Math.round(tab.share * 100)}
        aria-valuemin={MIN * 100}
        aria-valuemax={MAX * 100}
        onpointerdown={onDragStart}
        onpointermove={onDrag}
        onpointerup={() => (dragging = false)}
        onpointercancel={() => (dragging = false)}
        ondblclick={() => resize(0.5)}
        onkeydown={onDividerKey}
      ></div>
    {/if}
    <!-- Clicking or tabbing into a pane makes it the one that menus and the sidebar act on. -->
    <div
      class="pane"
      class:reading={!split || tab.sideFocused === p.side}
      style:flex-grow={split ? (p.side ? 1 - tab.share : tab.share) : 1}
      onpointerdowncapture={() => onFocusPane(p.side)}
      onfocusin={() => onFocusPane(p.side)}
    >
      {#if split}
        <div class="pane-bar">
          <span class="pane-title" title={p.tab.path}>{label(p.tab)}</span>
          <button
            class="ibtn"
            aria-label="Close {label(p.tab)} pane"
            title="Close pane"
            onclick={() => onClosePane(p.tab)}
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
      {/if}
      {@render page(p.tab, p.side)}
    </div>
  {/each}
</div>
