<script lang="ts">
  import type { BookmarkItem, OpenTarget, PinnedItem, RecentItem, UpdateInfo } from '../../shared/api';
  import { displayFolder } from '../doc';
  import ReleaseNotes from './ReleaseNotes.svelte';

  interface Props {
    pinned: readonly PinnedItem[];
    bookmarks: readonly BookmarkItem[];
    recent: readonly RecentItem[];
    homeDir: string | undefined;
    /** The running app's version. */
    version: string | undefined;
    /** The newest release whose notes were dismissed. */
    releaseNotesSeen: string | null;
    /** The version the app was first run at, when known. */
    firstVersion: string | null;
    /** A newer version, from the new-version check. */
    update: UpdateInfo | null;
    shortcut: (mac: string, other: string) => string;
    onOpenFile: () => void;
    onOpenFolder: () => void;
    onOpen: (target: OpenTarget, headingId?: string) => void;
  }

  let {
    pinned,
    bookmarks,
    recent,
    homeDir,
    version,
    releaseNotesSeen,
    firstVersion,
    update,
    shortcut,
    onOpenFile,
    onOpenFolder,
    onOpen,
  }: Props = $props();

  interface BookmarkGroup {
    readonly key: string;
    readonly title: string;
    readonly where: string;
    readonly items: { mark: BookmarkItem; sub: string }[];
  }

  /** Bookmarks grouped under the wiki (or, for single files, the folder) they were saved in. */
  const bookmarkGroups = $derived.by(() => {
    const groups: Record<string, BookmarkGroup> = {};
    for (const mark of bookmarks) {
      const key = mark.wikiRoot ?? mark.path.slice(0, mark.path.lastIndexOf('/'));
      let group = groups[key];
      if (!group) {
        group = { key, title: mark.folderTitle || name(key), where: displayFolder(key, homeDir), items: [] };
        groups[key] = group;
      }
      // Inside a wiki, show which subfolder the page is in.
      const rel = mark.path.slice(key.length + 1);
      const sub = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')).replaceAll('/', ' › ') : '';
      group.items.push({ mark, sub });
    }
    return Object.values(groups);
  });

  const pinnedPaths = $derived(new Set(pinned.map((p) => p.path)));
  const recentShown = $derived(recent.filter((r) => !pinnedPaths.has(r.path)).slice(0, 12));
  const lastUsed = $derived(new Map(recent.map((r) => [r.path, r.at])));

  const DAY = 24 * 60 * 60 * 1000;

  /** "Today", "Yesterday", a weekday within the week, "Last week", then a short date. */
  function when(at: number | undefined): string {
    if (at === undefined) return '';
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (at >= startOfToday) return 'Today';
    if (at >= startOfToday - DAY) return 'Yesterday';
    if (at >= startOfToday - 6 * DAY) return new Date(at).toLocaleDateString(undefined, { weekday: 'long' });
    if (at >= startOfToday - 13 * DAY) return 'Last week';
    return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function name(path: string): string {
    return path.slice(path.lastIndexOf('/') + 1);
  }

  /** The folder a recent item lives in (for files) or the folder itself (for wikis), with ~ for home. */
  function where(item: { path: string; kind?: 'file' | 'folder' }): string {
    const dir = item.kind === 'file' ? item.path.slice(0, item.path.lastIndexOf('/')) : item.path;
    return displayFolder(dir, homeDir);
  }
</script>

{#snippet folderIcon()}
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    aria-hidden="true"
  >
    <path
      d="M2.5 5a1.5 1.5 0 0 1 1.5-1.5h3l1.5 2H14A1.5 1.5 0 0 1 15.5 7v6a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 13z"
    />
  </svg>
{/snippet}
{#snippet fileIcon()}
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    aria-hidden="true"
  >
    <path d="M4.5 2.5h6l3 3v10h-9zM10.5 2.5v3h3" />
  </svg>
{/snippet}
{#snippet bookmarkIcon()}
  <svg
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="currentColor"
    stroke="currentColor"
    stroke-width="1.4"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M4.5 2.5h7v11L8 11l-3.5 2.5z" />
  </svg>
{/snippet}
{#snippet pinIcon(filled: boolean)}
  <svg
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill={filled ? 'currentColor' : 'none'}
    stroke="currentColor"
    stroke-width="1.4"
    aria-hidden="true"
  >
    <path d="M6 2.5h4l-.5 4 2.5 2.5H4L6.5 6.5zM8 9v4.5" />
  </svg>
{/snippet}

<main class="scroll" aria-label="Start">
  <div class="start">
    {#if update}
      <p class="update-notice" role="status">
        Version {update.version} is available.
        <button class="link-btn" onclick={() => window.lectern.openUpdate()}>Download</button>
      </p>
    {/if}
    <ReleaseNotes seen={releaseNotesSeen} first={firstVersion} {version} />
    <h1>Open a file or folder</h1>
    <p class="sub">Drop a Markdown file or a docs folder anywhere in this window.</p>
    <div class="drop">
      <svg
        width="28"
        height="28"
        viewBox="0 0 28 28"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        aria-hidden="true"
      >
        <path d="M14 4v13M9 12l5 5 5-5M5 21v2h18v-2" />
      </svg>
      <span>Drop <code class="inline-mono">.md</code> files or a folder here</span>
      <div class="acts">
        <button class="btn primary" onclick={onOpenFile}>
          Open file…<span class="kbd">{shortcut('⌘O', 'Ctrl+O')}</span>
        </button>
        <button class="btn" onclick={onOpenFolder}>
          Open folder…<span class="kbd">{shortcut('⇧⌘O', 'Ctrl+Shift+O')}</span>
        </button>
      </div>
    </div>
    <div class="start-cols">
      <section aria-labelledby="pinned-h">
        <h2 id="pinned-h">Pinned wikis</h2>
        {#if pinned.length === 0}
          <p class="start-empty">Pin a wiki from the recent list or from its sidebar to keep it here.</p>
        {/if}
        {#each pinned as p (p.path)}
          <div class="item-row">
            <button class="item" onclick={() => onOpen({ path: p.path, kind: 'folder' })}>
              {@render folderIcon()}
              <span class="t"><b>{p.title || name(p.path)}</b><span>{where({ path: p.path })}</span></span>
              <span class="when">{when(lastUsed.get(p.path))}</span>
            </button>
            <button
              class="ibtn item-act"
              aria-label="Unpin {p.title || name(p.path)}"
              title="Unpin"
              onclick={() => window.lectern.unpin(p.path)}
            >
              {@render pinIcon(true)}
            </button>
          </div>
        {/each}
      </section>
      <section aria-labelledby="bookmarks-h">
        <h2 id="bookmarks-h">Bookmarks</h2>
        {#if bookmarks.length === 0}
          <p class="start-empty">
            Bookmark a page with the bookmark button or {shortcut('⌘D', 'Ctrl+D')} to keep it here, or right-click a heading
            to bookmark its section.
          </p>
        {/if}
        {#each bookmarkGroups as group (group.key)}
          <div class="bookmark-group" role="group" aria-label={group.title}>
            <div class="bookmark-group-h" title={group.where}>{@render folderIcon()}<span>{group.title}</span></div>
            {#each group.items as { mark, sub } (`${mark.path}#${mark.heading?.id ?? ''}`)}
              {@const label = (mark.title || name(mark.path)) + (mark.heading ? ` › ${mark.heading.text}` : '')}
              <div class="item-row">
                <button class="item" onclick={() => onOpen({ path: mark.path, kind: 'file' }, mark.heading?.id)}>
                  {@render fileIcon()}
                  <span class="t">
                    <b>{label}</b>{#if sub}<span>{sub}</span>{/if}
                  </span>
                </button>
                <button
                  class="ibtn item-act"
                  aria-label="Remove bookmark {label}"
                  title="Remove bookmark"
                  onclick={() => window.lectern.unbookmark(mark.path, mark.heading?.id)}
                >
                  {@render bookmarkIcon()}
                </button>
              </div>
            {/each}
          </div>
        {/each}
      </section>
      <section aria-labelledby="recent-h">
        <h2 id="recent-h">Recent</h2>
        {#if recentShown.length === 0}
          <p class="start-empty">Files and folders you open appear here.</p>
        {/if}
        {#each recentShown as r (r.path)}
          <div class="item-row">
            <button class="item" onclick={() => onOpen({ path: r.path, kind: r.kind })}>
              {#if r.kind === 'folder'}{@render folderIcon()}{:else}{@render fileIcon()}{/if}
              <span class="t">
                <b>{r.kind === 'folder' ? r.title || name(r.path) : name(r.path)}</b><span>{where(r)}</span>
              </span>
              <span class="when">{when(r.at)}</span>
            </button>
            {#if r.kind === 'folder'}
              <button
                class="ibtn item-act"
                aria-label="Pin {r.title || name(r.path)}"
                title="Pin"
                onclick={() => window.lectern.pin({ path: r.path, title: r.title })}
              >
                {@render pinIcon(false)}
              </button>
            {:else}
              <button
                class="ibtn item-act"
                aria-label="Remove {name(r.path)} from recent"
                title="Remove from recent"
                onclick={() => window.lectern.forgetRecent(r.path)}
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
            {/if}
          </div>
        {/each}
      </section>
    </div>
  </div>
</main>
