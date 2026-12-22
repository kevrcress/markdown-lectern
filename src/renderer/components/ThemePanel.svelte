<script lang="ts">
  import { COLOR_TOKENS, TOKEN_LABELS, type ReaderPrefs, type TokenName } from '@lectern/renderer-core/themes';
  import type { ThemeEntry } from '../../shared/api';

  interface Props {
    themes: readonly ThemeEntry[];
    current: ThemeEntry;
    reader: ReaderPrefs;
    /** The active tab's wiki, when there is one: enables the per-wiki override. */
    wikiTitle: string | null;
    wikiOverride: boolean;
    onPick: (id: string) => void;
    /** The theme follows the system's light or dark mode. */
    matchSystem: boolean;
    systemDark: boolean;
    lightId: string;
    darkId: string | null;
    onMatchSystem: (on: boolean) => void;
    onPickFor: (slot: 'light' | 'dark', id: string) => void;
    onReader: (patch: Partial<ReaderPrefs>) => void;
    onPreviewToken: (token: TokenName, value: string) => void;
    onEditToken: (token: TokenName, value: string) => void;
    onDuplicate: () => void;
    onToggleWikiOverride: (on: boolean) => void;
    onClose: () => void;
  }

  let {
    themes,
    current,
    reader,
    wikiTitle,
    wikiOverride,
    onPick,
    matchSystem,
    systemDark,
    lightId,
    darkId,
    onMatchSystem,
    onPickFor,
    onReader,
    onPreviewToken,
    onEditToken,
    onDuplicate,
    onToggleWikiOverride,
    onClose,
  }: Props = $props();

  const presets = $derived(themes.filter((t) => t.source === 'preset'));
  const custom = $derived(themes.filter((t) => t.source !== 'preset'));

  type Group = { key: keyof ReaderPrefs; label: string; options: readonly (readonly [string, string])[] };
  const GROUPS: readonly Group[] = [
    {
      key: 'width',
      label: 'Content width',
      options: [
        ['narrow', 'Narrow'],
        ['std', 'Comfortable'],
        ['wide', 'Wide'],
      ],
    },
    {
      key: 'size',
      label: 'Text size',
      options: [
        ['s', 'Small'],
        ['m', 'Medium'],
        ['l', 'Large'],
      ],
    },
    {
      key: 'font',
      label: 'Body font',
      options: [
        ['theme', 'Theme'],
        ['sans', 'Sans'],
        ['serif', 'Serif'],
      ],
    },
    {
      key: 'code',
      label: 'Code theme',
      options: [
        ['match', 'Match'],
        ['paper', 'Paper'],
        ['night', 'Night'],
        ['broadsheet', 'Sheet'],
      ],
    },
  ];

  /** `<input type="color">` only takes #rrggbb. Other colour syntaxes are shown but not editable here. */
  function asHex(value: string): string | null {
    const v = value.trim();
    if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
    const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
    return m ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toLowerCase() : null;
  }

  function pick(group: Group, value: string): void {
    onReader({ [group.key]: value } as Partial<ReaderPrefs>);
  }

  let panel: HTMLElement | undefined = $state();
  $effect(() => {
    panel?.querySelector<HTMLElement>('.preset.on, .custom.on, button')?.focus();
  });
</script>

<aside class="panel" aria-label="Theme" bind:this={panel}>
  <div class="panel-head">
    <span>Theme</span>
    <button class="ibtn" aria-label="Close theme panel" onclick={onClose}>
      <svg
        width="12"
        height="12"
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

  <section>
    <h3>Presets</h3>
    <div class="presets">
      {#each presets as t (t.id)}
        <button
          class="preset"
          class:on={t.id === current.id}
          aria-pressed={t.id === current.id}
          onclick={() => onPick(t.id)}
        >
          <span
            class="sw"
            style:background={t.tokens.bg}
            style:color={t.tokens.text}
            style:font-family={t.tokens['font-heading']}
          >
            Aa<i style:background={t.tokens.accent}></i>
          </span>
          <span>{t.name}</span>
        </button>
      {/each}
    </div>
    {#if custom.length > 0}
      <div class="customs">
        {#each custom as t (t.id)}
          <button
            class="custom"
            class:on={t.id === current.id}
            aria-pressed={t.id === current.id}
            onclick={() => onPick(t.id)}
          >
            <span class="sw-dot" style:background={t.tokens.bg} style:border-color={t.tokens.accent}></span>
            <span class="custom-name">{t.name}</span>
            <span class="custom-kind">{t.source}</span>
          </button>
        {/each}
      </div>
    {/if}
    {#if current.warnings.length > 0}
      <ul class="panel-warn">
        {#each current.warnings as w (w)}<li>{w}</li>{/each}
      </ul>
    {/if}
    <label class="panel-check">
      <input type="checkbox" checked={matchSystem} onchange={(e) => onMatchSystem(e.currentTarget.checked)} />
      <span>Match system light and dark mode</span>
    </label>
    {#if matchSystem}
      <div class="modes">
        {#each [['light', 'Light mode', lightId], ['dark', 'Dark mode', darkId ?? '']] as const as [slot, label, id] (slot)}
          <label class="mode">
            <span>{label}{(slot === 'dark') === systemDark ? ' (now)' : ''}</span>
            <select value={id} onchange={(e) => onPickFor(slot, e.currentTarget.value)}>
              {#each themes as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
            </select>
          </label>
        {/each}
      </div>
    {/if}
    {#if wikiTitle}
      <label class="panel-check">
        <input type="checkbox" checked={wikiOverride} onchange={(e) => onToggleWikiOverride(e.currentTarget.checked)} />
        <span>Use this theme only for “{wikiTitle}”</span>
      </label>
    {/if}
  </section>

  <section>
    <h3>Reading</h3>
    {#each GROUPS as g (g.key)}
      <div class="field" role="group" aria-label={g.label}>
        <span>{g.label}</span>
        <div class="seg">
          {#each g.options as [value, label] (value)}
            <button
              class:on={reader[g.key] === value}
              aria-pressed={reader[g.key] === value}
              onclick={() => pick(g, value)}
            >
              {label}
            </button>
          {/each}
        </div>
      </div>
    {/each}
  </section>

  <section>
    <h3>Colors</h3>
    {#if current.source === 'preset'}
      <p class="panel-note">Presets stay as they are: changing a colour makes an editable copy first.</p>
    {/if}
    <div class="toks">
      {#each COLOR_TOKENS as token (token)}
        {@const value = current.tokens[token]}
        {@const hex = asHex(value)}
        <label
          class="tok"
          class:readonly={hex === null}
          title={hex === null ? 'Edit this value in the theme file' : undefined}
        >
          <i style:background={value}></i>
          <span>{TOKEN_LABELS[token]}</span>
          <code>{value}</code>
          {#if hex !== null}
            <input
              class="tok-input"
              type="color"
              value={hex}
              aria-label="{TOKEN_LABELS[token]}: {value}"
              oninput={(e) => onPreviewToken(token, e.currentTarget.value)}
              onchange={(e) => onEditToken(token, e.currentTarget.value)}
            />
          {/if}
        </label>
      {/each}
    </div>
  </section>

  <div class="panel-foot">
    <button class="btn" onclick={onDuplicate}>Duplicate as custom theme</button>
    {#if current.source !== 'preset'}
      <button class="btn" onclick={() => void window.lectern.openThemeFile(current.id)}>Open theme file</button>
    {/if}
    <button class="btn" onclick={() => void window.lectern.openThemesFolder()}>Open themes folder</button>
  </div>
</aside>
