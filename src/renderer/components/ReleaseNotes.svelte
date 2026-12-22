<script lang="ts">
  import { RELEASE_NOTES, unseenReleases } from '../release-notes';

  interface Props {
    /** The newest release whose notes were dismissed (persisted state). */
    seen: string | null;
    /** The running app's version, for the "What's new" link. */
    version: string | undefined;
  }

  let { seen, version }: Props = $props();

  /** Opened again from the "What's new" link: shows every release, until closed. */
  let reopened = $state(false);

  const unseen = $derived(unseenReleases(RELEASE_NOTES, seen));
  const shown = $derived(reopened ? RELEASE_NOTES : unseen);

  function close(): void {
    reopened = false;
    const latest = RELEASE_NOTES[0];
    if (latest && unseen.length > 0) window.lectern.dismissReleaseNotes(latest.version);
  }

  function formatDate(iso: string): string {
    const [y, m, d] = iso.split('-').map(Number);
    if (!y || !m || !d) return iso;
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }
</script>

{#if shown.length > 0}
  <section class="release-notes" aria-labelledby="release-notes-h">
    <div class="release-notes-head">
      <h2 id="release-notes-h">What's new</h2>
      <button class="ibtn release-notes-close" aria-label="Dismiss release notes" title="Dismiss" onclick={close}>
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
    {#each shown as note (note.version)}
      <div class="release">
        <h3>Version {note.version} <span>{formatDate(note.date)}</span></h3>
        <ul>
          {#each note.changes as change, i (i)}
            <li>{change}</li>
          {/each}
        </ul>
      </div>
    {/each}
  </section>
{:else if RELEASE_NOTES.length > 0}
  <p class="release-notes-reopen">
    <button class="link-btn" onclick={() => (reopened = true)}>What's new{version ? ` in ${version}` : ''}</button>
  </p>
{/if}
