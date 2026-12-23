<script lang="ts">
  import type { Backlinks } from '../../shared/api';
  import { whereTo, type Where } from '../links';
  import { wikis, type WikiView } from '../state/wikis.svelte';

  interface Props {
    wiki: WikiView;
    path: string;
    onOpen: (path: string, where: Where) => void;
  }

  const headingId = $props.id();
  let { wiki, path, onOpen }: Props = $props();

  /** Pages listed before "Show all", and links quoted per page. */
  const PAGES_SHOWN = 8;
  const LINKS_SHOWN = 3;

  let found = $state.raw<{ path: string; pages: Backlinks['pages'] } | null>(null);
  let all = $state(false);
  // Another page's list is never shown, not even while this page's is on its way.
  const pages = $derived(found?.path === path ? found.pages : []);
  const shown = $derived(all ? pages : pages.slice(0, PAGES_SHOWN));

  $effect(() => {
    void path;
    all = false;
  });

  const root = $derived(wiki.root);
  $effect(() => {
    void wikis.linksVersion;
    const asked = path;
    let stale = false;
    void window.lectern.backlinks(root, asked).then((b) => {
      if (!stale) found = { path: asked, pages: b.pages };
    });
    return () => (stale = true);
  });

  function where(from: string): string {
    const rel = wiki.index.rel(from);
    return rel === null ? '' : wiki.index.crumbs(rel).slice(0, -1).join(' / ');
  }
</script>

{#if pages.length > 0}
  <section class="backlinks" aria-labelledby={headingId}>
    <h2 id={headingId}>Linked from <span class="count">{pages.length}</span></h2>
    <ul>
      {#each shown as p (p.path)}
        <li>
          <button class="backlink" onclick={(e) => onOpen(p.path, whereTo(e))}>
            <span class="backlink-title">
              {wikis.pageTitle(wiki, p.path)}
              {#if where(p.path)}<span class="backlink-where">{where(p.path)}</span>{/if}
            </span>
            {#each p.links.slice(0, LINKS_SHOWN) as l, i (i)}
              <span class="backlink-text">{l.before}<mark>{l.text || 'image'}</mark>{l.after}</span>
            {/each}
            {#if p.links.length > LINKS_SHOWN}
              <span class="backlink-more">and {p.links.length - LINKS_SHOWN} more on this page</span>
            {/if}
          </button>
        </li>
      {/each}
    </ul>
    {#if shown.length < pages.length}
      <button class="btn" onclick={() => (all = true)}>Show all {pages.length}</button>
    {/if}
  </section>
{/if}
