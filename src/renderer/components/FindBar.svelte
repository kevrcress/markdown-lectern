<script lang="ts">
  import { onMount } from 'svelte';
  import { DocFinder, type FindState } from '../find';

  interface Props {
    /** The document to search: the page being read. */
    root: HTMLElement | null;
    /** Changes whenever the document re-renders (live reload, navigation), so matches are found again. */
    docKey: string;
    onClose: () => void;
  }

  let { root, docKey, onClose }: Props = $props();

  // Find in page isn't in the design; this bar reuses the chrome's colours, borders and buttons.
  const finder = new DocFinder();
  let input: HTMLInputElement | undefined = $state();
  let text = $state('');
  let result = $state<FindState>({ matches: 0, active: 0 });

  // Search as you type, and again whenever the document changes underneath.
  $effect(() => {
    const q = text;
    const el = root;
    void docKey;
    const timer = window.setTimeout(() => {
      result = finder.search(el, q);
    }, 80);
    return () => window.clearTimeout(timer);
  });

  function close(): void {
    finder.clear();
    onClose();
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      result = finder.step(event.shiftKey ? -1 : 1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  }

  onMount(() => {
    input?.focus();
    input?.select();
    return () => finder.clear();
  });

  const status = $derived(
    text === '' ? '' : result.matches === 0 ? 'No matches' : `${result.active} of ${result.matches}`,
  );
</script>

<div class="findbar" role="search" aria-label="Find in page">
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
  <input
    bind:this={input}
    bind:value={text}
    onkeydown={onKeydown}
    aria-label="Find in page"
    placeholder="Find in page"
    spellcheck="false"
    autocomplete="off"
  />
  <span class="find-count" role="status" aria-live="polite">{status}</span>
  <button
    class="ibtn"
    aria-label="Previous match"
    disabled={result.matches === 0}
    onclick={() => {
      result = finder.step(-1);
    }}
  >
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <path d="M2.5 7.5 6 4l3.5 3.5" />
    </svg>
  </button>
  <button
    class="ibtn"
    aria-label="Next match"
    disabled={result.matches === 0}
    onclick={() => {
      result = finder.step(1);
    }}
  >
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <path d="M2.5 4.5 6 8l3.5-3.5" />
    </svg>
  </button>
  <button class="ibtn" aria-label="Close find" onclick={close}>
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
