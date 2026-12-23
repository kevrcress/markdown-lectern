<script lang="ts">
  import type { TocEntry } from '@lectern/renderer-core';
  import type { WikiNode } from '@lectern/renderer-core/wiki';
  import { whereTo, type Where } from '../links';
  import type { WikiView } from '../state/wikis.svelte';

  interface Props {
    view: WikiView;
    /** Root-relative path of the page shown in the active tab. */
    currentRel: string | null;
    outline: readonly TocEntry[];
    activeHeading: number;
    onOpenPage: (absPath: string, where: Where) => void;
    onToggle: (id: string) => void;
    onGo: (index: number) => void;
    /** Right-click on a page (or a folder-only node) in the tree. */
    onPathMenu: (absPath: string, kind: 'file' | 'folder', event: MouseEvent) => void;
    /** Right-click on a heading of the page being read. */
    onHeadingMenu: (heading: TocEntry, event: MouseEvent) => void;
  }

  let { view, currentRel, outline, activeHeading, onOpenPage, onToggle, onGo, onPathMenu, onHeadingMenu }: Props =
    $props();

  interface Row {
    readonly node: WikiNode;
    readonly depth: number;
    readonly expanded: boolean;
    readonly current: boolean;
  }

  // Flatten the visible part of the tree: a folder's children show only when it is expanded.
  const rows = $derived.by(() => {
    const out: Row[] = [];
    const walk = (nodes: readonly WikiNode[], depth: number): void => {
      for (const node of nodes) {
        const expanded = view.expanded.includes(node.id);
        out.push({ node, depth, expanded, current: node.page !== undefined && node.page === currentRel });
        if (expanded && node.children.length > 0) walk(node.children, depth + 1);
      }
    };
    walk(view.tree, 0);
    return out;
  });

  let container: HTMLElement | undefined = $state();

  /**
   * Tree keyboard: ↑/↓ move between rows, → expands (or steps into the first child), ← collapses (or steps
   * to the parent), Home/End jump to the ends. Enter and Space activate the focused button as usual.
   */
  function onKeydown(event: KeyboardEvent): void {
    const labels = [...(container?.querySelectorAll<HTMLButtonElement>('.row-label') ?? [])];
    const i = labels.findIndex((b) => b === document.activeElement);
    if (i === -1) return;
    const row = rows[i];
    const focusAt = (n: number): void => labels[Math.max(0, Math.min(labels.length - 1, n))]?.focus();
    switch (event.key) {
      case 'ArrowDown':
        focusAt(i + 1);
        break;
      case 'ArrowUp':
        focusAt(i - 1);
        break;
      case 'Home':
        focusAt(0);
        break;
      case 'End':
        focusAt(labels.length - 1);
        break;
      case 'ArrowRight':
        if (row && row.node.children.length > 0) {
          if (!row.expanded) onToggle(row.node.id);
          else focusAt(i + 1);
        }
        break;
      case 'ArrowLeft':
        if (row?.expanded) onToggle(row.node.id);
        else if (row) {
          for (let j = i - 1; j >= 0; j--) {
            if ((rows[j]?.depth ?? 0) < row.depth) {
              focusAt(j);
              break;
            }
          }
        }
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  function onLabel(event: MouseEvent, row: Row): void {
    if (row.node.page !== undefined) onOpenPage(view.index.abs(row.node.page), whereTo(event));
    else onToggle(row.node.id);
  }

  function onRowMenu(event: MouseEvent, row: Row): void {
    const { page, dir } = row.node;
    if (page === undefined && dir === undefined) return;
    event.preventDefault();
    if (page !== undefined) onPathMenu(view.index.abs(page), 'file', event);
    else if (dir !== undefined) onPathMenu(view.index.abs(dir), 'folder', event);
  }
</script>

<!-- Focus lives on the row buttons; the tree itself is focusable only programmatically. -->
<div class="wiki-tree" role="tree" aria-label="Pages" tabindex="-1" bind:this={container} onkeydown={onKeydown}>
  {#each rows as row (row.node.id)}
    <div
      class="row"
      class:cur={row.current}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={row.current}
      aria-expanded={row.node.children.length > 0 ? row.expanded : undefined}
      style:--depth={row.depth}
    >
      {#if row.node.children.length > 0}
        <button
          class="chev"
          aria-label="{row.expanded ? 'Collapse' : 'Expand'} {row.node.title}"
          onclick={() => onToggle(row.node.id)}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            aria-hidden="true"
            style:transform="rotate({row.expanded ? 90 : 0}deg)"
          >
            <path d="M4.5 2.5 8 6l-3.5 3.5" />
          </svg>
        </button>
      {:else}
        <span class="chev" aria-hidden="true"></span>
      {/if}
      <button
        class="row-label"
        aria-current={row.current ? 'page' : undefined}
        onclick={(e) => onLabel(e, row)}
        oncontextmenu={(e) => onRowMenu(e, row)}
      >
        {row.node.title}
      </button>
    </div>
    {#if row.current && outline.length > 0}
      <div class="outline" style:margin-left="{32 + row.depth * 18}px">
        {#each outline as h, i (h.id + i)}
          <button
            class="l{h.level}"
            class:on={i === activeHeading}
            data-index={i}
            aria-current={i === activeHeading ? 'location' : undefined}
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
    {/if}
  {/each}
</div>
