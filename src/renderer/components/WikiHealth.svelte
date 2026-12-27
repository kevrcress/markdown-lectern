<script module lang="ts">
  type Section = 'links' | 'images' | 'orphans' | 'changed';
  /** Kept while the app runs: working through a list means opening a page and coming back. */
  let last: Section = 'links';
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import type { PageProblem, WikiHealth } from '../../shared/api';
  import { healthPages, sortPages, type HealthPage, type SortKey } from '../health';
  import { whereTo, type Where } from '../links';
  import type { PageAnchor } from '../state/tabs.svelte';
  import { ui } from '../state/ui.svelte';
  import { wikis, type WikiView } from '../state/wikis.svelte';
  import { timeAgo } from '../time';

  /** What needs fixing in a wiki: broken links, missing images, orphan pages, and when each page last changed. */
  interface Props {
    wiki: WikiView;
    onOpen: (path: string, where: Where, anchor?: PageAnchor | null) => void;
    onClose: () => void;
  }

  let { wiki, onOpen, onClose }: Props = $props();

  /** While files keep changing, the report is fetched again at most this often. */
  const REFRESH_MS = 1000;
  /** Pages listed at first, and added by each "Show more". */
  const STEP = 200;

  let dialog: HTMLDialogElement | undefined = $state();
  let health = $state.raw<WikiHealth | null>(null);
  let fetchedAt = $state(0);
  let section = $state<Section>(last);
  let sort = $state<{ key: SortKey; reverse: boolean }>({ key: 'changed', reverse: false });
  let limit = $state(STEP);

  const months = $derived(ui.settings.staleAfterMonths);
  const pages = $derived(health ? healthPages(health, wiki, wikis.firstPage(wiki), months, fetchedAt) : []);
  const byTitle = $derived(sortPages(pages, 'title', false));
  const listed = $derived<Record<Section, readonly HealthPage[]>>({
    links: byTitle.filter((p) => p.links.length > 0),
    images: byTitle.filter((p) => p.images.length > 0),
    orphans: byTitle.filter((p) => p.orphan),
    changed: sortPages(pages, sort.key, sort.reverse),
  });
  const total = (list: readonly HealthPage[], of: 'links' | 'images'): number =>
    list.reduce((n, p) => n + p[of].length, 0);
  const stale = $derived(pages.filter((p) => p.stale).length);
  const sections = $derived<readonly { id: Section; label: string; count: number }[]>([
    { id: 'links', label: 'Broken links', count: total(listed.links, 'links') },
    { id: 'images', label: 'Missing images', count: total(listed.images, 'images') },
    { id: 'orphans', label: 'Orphan pages', count: listed.orphans.length },
    { id: 'changed', label: 'Last updated', count: pages.length },
  ]);
  const shown = $derived(listed[section].slice(0, limit));

  const span = $derived(months === 1 ? 'month' : `${months} months`);
  const about = $derived(
    {
      links: listed.links.length > 0 ? 'Links to a page or file that does not exist.' : 'No broken links.',
      images: listed.images.length > 0 ? 'Images whose file does not exist.' : 'No missing images.',
      orphans:
        listed.orphans.length > 0
          ? 'Pages that no other page links to and no .order file or wiki sidebar lists.'
          : 'No orphan pages: every page is linked or listed somewhere.',
      changed:
        months === 0
          ? 'When each file last changed.'
          : `When each file last changed. ${stale === 1 ? '1 page has' : `${stale} pages have`} not changed in the last ${span}.`,
    }[section],
  );
  const caveat = $derived.by(() => {
    if (!health) return '';
    if (health.indexing) return 'Still reading pages, so this list may grow or shrink.';
    if (section === 'changed') return '';
    if (health.unchecked) return 'This wiki has too many files to list, so some broken links and images are not shown.';
    if (health.incomplete)
      return section === 'orphans'
        ? 'This wiki is too big to read every page, so some of these may be linked after all.'
        : 'This wiki is too big to read every page, so some may be missing here.';
    return '';
  });

  function select(id: Section): void {
    section = id;
    last = id;
    limit = STEP;
  }

  let closed = false;
  /**
   * Close, and say so at once. The dialog's own close event waits for the next frame, and a menu command that
   * came first would find this view still open and close it instead of opening it again.
   */
  function close(): void {
    if (closed) return;
    closed = true;
    dialog?.close();
    onClose();
  }

  function open(event: MouseEvent, path: string, problem?: PageProblem): void {
    const where = whereTo(event);
    onOpen(path, where, problem ? { kind: problem.kind, ref: problem.ref } : null);
    // A background tab leaves the report up, to open more.
    if (where !== 'tab') close();
  }

  function sortBy(key: SortKey): void {
    sort = { key, reverse: sort.key === key && !sort.reverse };
  }
  const direction = (key: SortKey): 'ascending' | 'descending' | 'none' =>
    sort.key !== key ? 'none' : sort.reverse ? 'descending' : 'ascending';
  const arrow = (key: SortKey): string => (sort.key !== key ? '' : sort.reverse ? ' ↓' : ' ↑');

  // Fetch the report, and again as pages change.
  let asked = 0;
  $effect(() => {
    void wikis.linksVersion;
    void wiki.recent;
    const root = wiki.root;
    let old = false;
    const timer = window.setTimeout(
      () => {
        asked = Date.now();
        void window.lectern.wikiHealth(root).then((h) => {
          if (old) return;
          fetchedAt = Date.now();
          health = h;
        });
      },
      Math.max(0, asked + REFRESH_MS - Date.now()),
    );
    return () => {
      old = true;
      window.clearTimeout(timer);
    };
  });

  onMount(() => dialog?.showModal());
</script>

{#snippet pageName(p: HealthPage)}
  <button class="health-title" onclick={(e) => open(e, p.path)}>{p.title}</button>{#if p.where}<span
      class="health-where"
    >
      {p.where}
    </span>{/if}
{/snippet}

<dialog class="zoom-view health" bind:this={dialog} aria-label="Health of {wiki.title}" onclose={close}>
  <div class="zoom-bar">
    <button class="ibtn zoom-back" title="Back to the page (Esc)" onclick={close}>
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M13 8H3m4.5-4.5L3 8l4.5 4.5" />
      </svg>
      Back to page
    </button>
    <span class="zoom-name">Wiki Health: {wiki.title}</span>
    <div class="map-scope" role="group" aria-label="What to show">
      {#each sections as s (s.id)}
        <button class="ibtn" aria-pressed={section === s.id} onclick={() => select(s.id)}>
          {s.label}{#if health}<span class="count">{s.count}</span>{/if}
        </button>
      {/each}
    </div>
  </div>
  <div class="health-body">
    {#if health}
      <p class="health-note" role="status">{about} {caveat}</p>
      {#if section === 'changed'}
        <table>
          <thead>
            <tr>
              <th aria-sort={direction('title')}>
                <button onclick={() => sortBy('title')}>Page<span aria-hidden="true">{arrow('title')}</span></button>
              </th>
              <th aria-sort={direction('changed')}>
                <button onclick={() => sortBy('changed')}>
                  Last changed<span aria-hidden="true">{arrow('changed')}</span>
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {#each shown as p (p.path)}
              <tr>
                <td>{@render pageName(p)}</td>
                <td>
                  {#if p.mtimeMs !== null}
                    <time datetime={new Date(p.mtimeMs).toISOString()} title={new Date(p.mtimeMs).toLocaleString()}>
                      {timeAgo(p.mtimeMs, fetchedAt)}
                    </time>
                    {#if p.stale}<span class="health-old">old</span>{/if}
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      {:else if section === 'orphans'}
        <ul>
          {#each shown as p (p.path)}<li>{@render pageName(p)}</li>{/each}
        </ul>
      {:else}
        {#each shown as p (p.path)}
          <section class="health-page">
            <h3>{@render pageName(p)}</h3>
            <ul>
              {#each p[section] as problem, i (i)}
                <li>
                  <button class="health-item" onclick={(e) => open(e, p.path, problem)}>
                    {#if problem.kind === 'link'}{problem.before}<mark>
                        {problem.text || 'an image'}
                      </mark>{problem.after}{/if}
                    <code>{problem.target}</code>
                  </button>
                </li>
              {/each}
            </ul>
          </section>
        {/each}
      {/if}
      {#if listed[section].length > limit}
        <p><button class="btn" onclick={() => (limit += STEP)}>Show more ({listed[section].length - limit})</button></p>
      {/if}
    {/if}
  </div>
</dialog>
