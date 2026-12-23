<script lang="ts">
  import type { TocEntry } from '@lectern/renderer-core';
  import { onMount } from 'svelte';
  import type { RecentItem, SearchResult } from '../../shared/api';
  import { whereTo, type Where } from '../links';
  import type { LinkMatch } from '../section-link';
  import type { RecentPage } from '../state/tabs.svelte';

  interface Props {
    /** The active tab's wiki root, or null in single-file mode. */
    wikiRoot: string | null;
    wikiTitle: string | null;
    /** The active document's headings (single-file mode searches these). */
    headings: readonly TocEntry[];
    currentPath: string | null;
    recentPages: readonly RecentPage[];
    recentFiles: readonly RecentItem[];
    initialQuery: string;
    /** Look up a query that is a link to a page; null when it is not one. */
    matchLink: (query: string) => LinkMatch | null;
    shortcut: (mac: string, other: string) => string;
    onOpen: (result: SearchResult, where: Where) => void;
    onClose: () => void;
  }

  let {
    wikiRoot,
    wikiTitle,
    headings,
    currentPath,
    recentPages,
    recentFiles,
    initialQuery,
    matchLink,
    shortcut,
    onOpen,
    onClose,
  }: Props = $props();

  let input: HTMLInputElement | undefined = $state();
  let list: HTMLElement | undefined = $state();
  let query = $state('');
  let results = $state<SearchResult[]>([]);
  let selected = $state(0);
  /** Shown under the results when wiki search does not yet, or cannot, cover every page. */
  let coverage = $state<string | null>(null);
  /** The query is a link to a page that is not here. */
  let deadLink = $state(false);
  let requestId = 0;

  const KIND_LABEL: Readonly<Record<SearchResult['kind'], string>> = { page: 'Page', heading: 'Heading', text: 'Text' };

  function parentOf(path: string): string {
    const i = path.lastIndexOf('/');
    return i > 0 ? path.slice(0, i) : path;
  }

  function fileName(path: string): string {
    return path.slice(path.lastIndexOf('/') + 1);
  }

  /** Case-insensitive substring match with the hit position, for local (single-file) results. */
  function match(text: string, q: string): [number, number] | undefined {
    const at = text.toLowerCase().indexOf(q.toLowerCase());
    return at === -1 ? undefined : [at, q.length];
  }

  function emptyState(): SearchResult[] {
    if (wikiRoot) {
      return recentPages
        .filter((p) => p.wikiRoot === wikiRoot && p.path !== currentPath)
        .map((p) => ({ kind: 'page', path: p.path, title: p.title, text: p.title, where: wikiTitle ?? '' }));
    }
    return recentFiles
      .filter((r) => r.kind === 'file' && r.path !== currentPath)
      .slice(0, 12)
      .map((r) => ({ kind: 'page', path: r.path, title: r.title, text: fileName(r.path), where: parentOf(r.path) }));
  }

  /** Single-file mode: the open file's headings, then recent files. */
  function localSearch(q: string): SearchResult[] {
    const out: SearchResult[] = [];
    const page = currentPath ? fileName(currentPath) : '';
    for (const h of headings) {
      const hit = match(h.text, q);
      if (hit && currentPath)
        out.push({ kind: 'heading', path: currentPath, title: page, text: h.text, anchor: h.id, where: page, hit });
    }
    for (const r of recentFiles) {
      if (r.kind !== 'file' || r.path === currentPath) continue;
      const name = fileName(r.path);
      const hit = match(name, q);
      if (hit) out.push({ kind: 'page', path: r.path, title: r.title, text: name, where: parentOf(r.path), hit });
    }
    return out;
  }

  async function run(q: string): Promise<void> {
    const id = ++requestId;
    const trimmed = q.trim();
    let next: SearchResult[];
    let note: string | null = null;
    const link = matchLink(trimmed);
    if (trimmed === '') next = emptyState();
    else if (link?.only) next = [];
    else if (wikiRoot) {
      const response = await window.lectern.search(wikiRoot, trimmed);
      next = [...response.results];
      if (response.indexing) note = 'Still indexing this wiki; some pages may be missing.';
      else if (response.incomplete) note = 'This wiki is very large; search covers only part of it.';
    } else next = localSearch(trimmed);
    if (id !== requestId) return; // A newer query finished first.
    coverage = note;
    deadLink = link !== null && link.result === null;
    results = link?.result ? [link.result, ...next] : next;
    selected = 0;
  }

  // Search whenever the query changes, however it changed (typing, paste, assistive tech), debounced.
  $effect(() => {
    const q = query;
    const timer = window.setTimeout(() => void run(q), 60);
    return () => window.clearTimeout(timer);
  });

  function open(index: number, where: Where): void {
    const r = results[index];
    if (r) onOpen(r, where);
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      selected = Math.min(selected + 1, results.length - 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      selected = Math.max(selected - 1, 0);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      open(selected, whereTo(event));
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  }

  $effect(() => {
    list?.querySelector<HTMLElement>(`[data-index="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
  });

  onMount(() => {
    query = initialQuery;
    input?.focus();
    input?.select();
  });

  function parts(r: SearchResult): { pre: string; hit: string; post: string } {
    if (!r.hit) return { pre: r.text, hit: '', post: '' };
    const [at, len] = r.hit;
    return { pre: r.text.slice(0, at), hit: r.text.slice(at, at + len), post: r.text.slice(at + len) };
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
  class="scrim"
  onclick={(e) => {
    if (e.target === e.currentTarget) onClose();
  }}
>
  <div class="palette" role="dialog" aria-modal="true" aria-label="Quick open">
    <div class="qrow">
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        aria-hidden="true"
      >
        <circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" />
      </svg>
      <input
        bind:this={input}
        bind:value={query}
        onkeydown={onKeydown}
        aria-label={wikiRoot ? 'Search pages, headings and text' : 'Search headings and recent files'}
        aria-controls="quick-open-results"
        aria-activedescendant={results.length > 0 ? `qo-${selected}` : undefined}
        placeholder={wikiRoot ? 'Search pages, headings and text' : 'Search headings and recent files'}
        spellcheck="false"
        autocomplete="off"
      />
      <button class="ibtn" aria-label="Close search" onclick={onClose}><span class="kbd">Esc</span></button>
    </div>
    <div class="results" id="quick-open-results" role="listbox" bind:this={list}>
      {#each results as r, i (r.kind + r.path + (r.anchor ?? '') + r.text + i)}
        {@const p = parts(r)}
        <button
          id="qo-{i}"
          class="res"
          class:on={i === selected}
          role="option"
          aria-selected={i === selected}
          data-index={i}
          tabindex="-1"
          onmousemove={() => {
            selected = i;
          }}
          onclick={(e) => open(i, whereTo(e))}
        >
          <span class="rk">{KIND_LABEL[r.kind]}</span>
          <span class="rt">{p.pre}<mark>{p.hit}</mark>{p.post}</span>
          <span class="rw">{r.where}</span>
        </button>
      {/each}
      {#if results.length === 0}
        <div class="empty">
          {#if query.trim() === ''}
            No recent pages yet.
          {:else if deadLink && wikiRoot}
            That link leads to a page that is not in this folder.
          {:else if deadLink}
            That link leads to another file. Open the folder it is in, then paste the link again.
          {:else if wikiRoot && coverage}
            No pages, headings or text match.
          {:else if wikiRoot}
            No pages, headings or text match. Search covers every Markdown file in this folder.
          {:else}
            No headings or recent files match. Open a folder to search every page in it.
          {/if}
        </div>
      {/if}
      {#if coverage && query.trim() !== ''}
        <div class="empty" role="status">{coverage}</div>
      {/if}
    </div>
    <div class="pfoot">
      <span>↑ ↓ to move</span><span>Enter to open</span><span>
        {shortcut('⌘ Enter', 'Ctrl+Enter')} to open in a new tab
      </span><span>Esc to close</span>
    </div>
  </div>
</div>
