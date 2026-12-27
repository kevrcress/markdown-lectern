<script lang="ts">
  import type { Theme } from '@lectern/renderer-core/themes';
  import { forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation } from 'd3-force';
  import { onMount, untrack } from 'svelte';
  import type { WikiGraph } from '../../shared/api';
  import { healthPages, markOf, type HealthMark } from '../health';
  import {
    buildMap,
    findPages,
    fitView,
    neighboursOf,
    nodeAt,
    radius,
    zoomAt,
    type MapEdge,
    type MapGraph,
    type MapNode,
    type MapView,
  } from '../linkmap';
  import { whereTo, type Where } from '../links';
  import { ui } from '../state/ui.svelte';
  import { wikis, type WikiView } from '../state/wikis.svelte';

  interface Props {
    wiki: WikiView;
    currentPath: string | null;
    theme: Theme;
    onOpen: (path: string, where: Where) => void;
    onClose: () => void;
  }

  let { wiki, currentPath, theme, onOpen, onClose }: Props = $props();

  /*
   * Pages are dots and links are lines, drawn on a canvas so a wiki of thousands of pages stays smooth. The
   * layout runs a few milliseconds per frame, so the window never freezes; the map can be used while it settles.
   * A canvas says nothing to a screen reader or the keyboard, so "Find a page" lists pages as buttons.
   */

  /** Theme colours that read on the page's background in every theme. */
  const MARK_COLOUR = { broken: 'warn-text', orphan: 'syn-keyword', stale: 'syn-flag' } as const;
  /** Time per frame given to the layout. */
  const LAYOUT_MS = 10;
  const RESULTS = 8;
  /** While links keep changing, the map is fetched again at most this often. */
  const REFRESH_MS = 1000;

  let dialog: HTMLDialogElement | undefined = $state();
  let stage: HTMLDivElement | undefined = $state();
  let canvas: HTMLCanvasElement | undefined = $state();
  let graph = $state.raw<WikiGraph | null>(null);
  let scope = $state<'wiki' | 'page'>('wiki');
  let query = $state('');
  /** "Show health": what is wrong with each page, by path. Null while it is off. */
  let marks = $state.raw<ReadonlyMap<string, HealthMark> | null>(null);
  let showHealth = $state(false);
  let hover = $state.raw<{ node: MapNode; x: number; y: number } | null>(null);
  let dragging = $state(false);
  let map = $state.raw<MapGraph>({ nodes: [], edges: [] });

  // Drawing state changes every frame, so it is kept out of Svelte's reactivity.
  let view: MapView = { x: 0, y: 0, k: 1 };
  /** Follow the layout until the reader moves the map. */
  let following = true;
  let simulation: Simulation<MapNode, undefined> | null = null;
  let neighbours = neighboursOf([]);
  let frame = 0;

  const results = $derived(findPages(map.nodes, query));
  const matched = $derived(new Set(results));
  const inWiki = $derived(currentPath !== null && (graph?.pages.includes(currentPath) ?? false));

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function layOut(): void {
    if (!graph) return;
    const placed = new Map(map.nodes.map((n) => [n.path, { x: n.x, y: n.y }]));
    const next = buildMap(
      graph,
      (p) => wikis.pageTitle(wiki, p),
      scope === 'page' && inWiki ? currentPath : null,
      placed,
    );
    const known = next.nodes.filter((n) => placed.has(n.path)).length;
    neighbours = neighboursOf(next.edges);
    map = next;
    hover = null;
    simulation = forceSimulation<MapNode>([...next.nodes])
      .force(
        'link',
        forceLink<MapNode, { source: MapNode; target: MapNode }>(next.edges.map((e) => ({ ...e }))).distance(50),
      )
      .force('charge', forceManyBody<MapNode>().strength(-120).distanceMax(500))
      // A gentle pull to the middle keeps pages that nothing links to on the map.
      .force('x', forceX<MapNode>(0).strength(0.06))
      .force('y', forceY<MapNode>(0).strength(0.06))
      .stop();
    // Mostly the same pages as before: settle from where they are instead of starting over.
    if (known > next.nodes.length / 2) simulation.alpha(0.3);
    if (canvas) canvas.dataset['settled'] = 'false';
    redraw();
  }

  const MARKS: readonly { readonly mark: HealthMark; readonly label: string }[] = [
    { mark: 'broken', label: 'Broken links or images' },
    { mark: 'orphan', label: 'Orphan pages' },
    { mark: 'stale', label: 'Not changed lately' },
  ];
  const marked = $derived(
    MARKS.map((m) => ({ ...m, count: map.nodes.filter((n) => marks?.get(n.path) === m.mark).length })),
  );

  /** A page's dot. With health on, each problem has a shape of its own as well as a colour. */
  function shape(ctx: CanvasRenderingContext2D, mark: HealthMark | null, x: number, y: number, r: number): void {
    ctx.beginPath();
    if (mark === 'broken') ctx.rect(x - r, y - r, r * 2, r * 2);
    else if (mark === 'stale') {
      ctx.moveTo(x, y - r * 1.2);
      ctx.lineTo(x + r * 1.15, y + r * 0.8);
      ctx.lineTo(x - r * 1.15, y + r * 0.8);
      ctx.closePath();
    } else ctx.arc(x, y, r, 0, Math.PI * 2);
  }

  function redraw(): void {
    if (!frame) frame = requestAnimationFrame(tick);
  }

  function tick(): void {
    frame = 0;
    const sim = simulation;
    const settling = sim !== null && sim.alpha() > sim.alphaMin();
    if (settling) {
      const end = performance.now() + LAYOUT_MS;
      do sim.tick();
      while (sim.alpha() > sim.alphaMin() && performance.now() < end);
    }
    const settled = !sim || sim.alpha() <= sim.alphaMin();
    if (following && stage) view = fitView(map.nodes, stage.clientWidth, stage.clientHeight);
    // With reduced motion the layout is not animated: it shows once it has settled.
    if (settled || !reduceMotion) draw();
    if (!settled) redraw();
    // For the tests: the pages are here and have stopped moving.
    if (canvas) canvas.dataset['settled'] = String(graph !== null && settled);
  }

  function draw(): void {
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !stage) return;
    const [w, h] = [stage.clientWidth, stage.clientHeight];
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const t = theme.tokens;
    const { x, y, k } = view;
    const px = (n: MapNode): number => n.x * k + x;
    const py = (n: MapNode): number => n.y * k + y;
    const visible = (n: MapNode): boolean => px(n) > -20 && px(n) < w + 20 && py(n) > -20 && py(n) < h + 20;
    const searching = query.trim() !== '';
    const focus = hover?.node ?? null;
    const near = focus ? neighbours.get(focus) : undefined;
    const current = map.nodes.find((n) => n.path === currentPath) ?? null;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const lines = (edges: readonly MapEdge[], colour: string, alpha: number, width: number): void => {
      ctx.beginPath();
      for (const e of edges) {
        ctx.moveTo(px(e.source), py(e.source));
        ctx.lineTo(px(e.target), py(e.target));
      }
      ctx.strokeStyle = colour;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width;
      ctx.stroke();
    };
    // Thousands of lines on top of each other are drawn fainter, so the dots still show.
    const density = Math.max(0.12, Math.min(1, 40 / Math.sqrt(map.edges.length + 1)));
    lines(map.edges, t['border-strong'], (focus || searching ? 0.35 : 0.8) * density, 1);
    const lit = focus ?? current;
    if (lit)
      lines(
        map.edges.filter((e) => e.source === lit || e.target === lit),
        t.accent,
        0.8,
        1.5,
      );

    const dim = (n: MapNode): boolean => (searching ? !matched.has(n) : focus !== null && n !== focus && !near?.has(n));
    for (const n of map.nodes) {
      if (!visible(n)) continue;
      ctx.globalAlpha = dim(n) ? 0.25 : 1;
      const mark = marks?.get(n.path) ?? null;
      const picked = n === current || (searching && matched.has(n)) || n === focus;
      if (marks) {
        // At least big enough to tell the shapes apart.
        const r = Math.max(mark ? 4 : 0, radius(n, k));
        shape(ctx, mark, px(n), py(n), r);
        ctx.fillStyle = mark ? t[MARK_COLOUR[mark]] : t.muted;
        if (!mark) ctx.globalAlpha *= 0.5;
        if (mark === 'orphan') {
          ctx.fillStyle = t.bg;
          ctx.strokeStyle = t[MARK_COLOUR.orphan];
          ctx.lineWidth = 2.5;
          ctx.fill();
          ctx.stroke();
        } else ctx.fill();
        ctx.globalAlpha = dim(n) ? 0.25 : 1;
      } else {
        shape(ctx, null, px(n), py(n), radius(n, k));
        ctx.fillStyle = picked ? t.accent : t.muted;
        ctx.fill();
      }
      if (n === current) {
        ctx.beginPath();
        ctx.arc(px(n), py(n), radius(n, k) + 3.5, 0, Math.PI * 2);
        ctx.strokeStyle = t.accent;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    // Titles: the current page, what the pointer or a search picks out, then the best-linked pages that fit.
    const rank = (n: MapNode): number =>
      n === focus ? 4 : n === current ? 3 : searching && matched.has(n) ? 2 : near?.has(n) ? 1 : 0;
    const wanted = map.nodes
      .filter((n) => visible(n) && (!dim(n) || n === current) && (rank(n) > 0 || k * Math.sqrt(n.degree + 1) > 0.9))
      .sort((a, b) => rank(b) - rank(a) || b.degree - a.degree)
      .slice(0, 400);
    ctx.font = `12px ${getComputedStyle(canvas).fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = 1;
    const taken: { l: number; r: number; y: number }[] = [];
    for (const n of wanted) {
      const label = n.title.length > 36 ? `${n.title.slice(0, 35)}…` : n.title;
      const half = ctx.measureText(label).width / 2 + 4;
      const [cx, top] = [px(n), py(n) + radius(n, k) + 5];
      if (rank(n) < 3 && taken.some((b) => cx - half < b.r && cx + half > b.l && Math.abs(b.y - top) < 15)) continue;
      taken.push({ l: cx - half, r: cx + half, y: top });
      ctx.strokeStyle = t.bg;
      ctx.lineWidth = 3;
      ctx.strokeText(label, cx, top);
      ctx.fillStyle = rank(n) > 0 ? t.heading : t.text;
      ctx.fillText(label, cx, top);
    }
  }

  function move(next: MapView): void {
    following = false;
    view = next;
    hover = null;
    redraw();
  }

  function zoomBy(factor: number, x?: number, y?: number): void {
    if (stage) move(zoomAt(view, factor, x ?? stage.clientWidth / 2, y ?? stage.clientHeight / 2));
  }

  function fit(): void {
    following = true;
    redraw();
  }

  /** Bring a page to the middle. */
  function centre(node: MapNode): void {
    if (!stage) return;
    const k = Math.max(view.k, 0.8);
    move({ x: stage.clientWidth / 2 - node.x * k, y: stage.clientHeight / 2 - node.y * k, k });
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

  function open(path: string, where: Where): void {
    onOpen(path, where);
    // A background tab leaves the map up, to open more.
    if (where !== 'tab') close();
  }

  function at(event: MouseEvent): { x: number; y: number } {
    const r = stage?.getBoundingClientRect();
    return { x: event.clientX - (r?.left ?? 0), y: event.clientY - (r?.top ?? 0) };
  }

  let drag: { id: number; x: number; y: number; moved: boolean } | null = null;
  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || !stage) return;
    drag = { id: event.pointerId, ...at(event), moved: false };
    stage.setPointerCapture(event.pointerId);
  }
  function onPointerMove(event: PointerEvent): void {
    const p = at(event);
    if (drag && drag.id === event.pointerId) {
      const [dx, dy] = [p.x - drag.x, p.y - drag.y];
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      dragging = true;
      drag = { ...drag, x: p.x, y: p.y, moved: true };
      move({ ...view, x: view.x + dx, y: view.y + dy });
      return;
    }
    const node = nodeAt(map.nodes, view, p.x, p.y);
    if (node === (hover?.node ?? null)) return;
    hover = node ? { node, ...p } : null;
    redraw();
  }
  function onPointerUp(event: PointerEvent): void {
    if (!drag || drag.id !== event.pointerId) return;
    const clicked = !drag.moved;
    drag = null;
    dragging = false;
    if (!clicked) return;
    const p = at(event);
    const node = nodeAt(map.nodes, view, p.x, p.y);
    if (node) open(node.path, whereTo(event));
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    const p = at(event);
    // A trackpad pinch arrives with ctrlKey; plain scrolling pans, as in the image view.
    if (event.ctrlKey || event.metaKey) zoomBy(Math.exp(-event.deltaY * 0.01), p.x, p.y);
    else move({ ...view, x: view.x - event.deltaX, y: view.y - event.deltaY });
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const pan = (dx: number, dy: number): void => move({ ...view, x: view.x + dx, y: view.y + dy });
    const actions: Record<string, () => void> = {
      '+': () => zoomBy(1.25),
      '=': () => zoomBy(1.25),
      '-': () => zoomBy(0.8),
      _: () => zoomBy(0.8),
      '0': fit,
      ArrowLeft: () => pan(60, 0),
      ArrowRight: () => pan(-60, 0),
      ArrowUp: () => pan(0, 60),
      ArrowDown: () => pan(0, -60),
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  }

  function onFindKeydown(event: KeyboardEvent): void {
    const first = results[0];
    if (event.key !== 'Enter' || event.isComposing || !first) return;
    event.preventDefault();
    open(first.path, whereTo(event));
  }

  // Fetch the map, and again as links change.
  let fetchedAt = 0;
  $effect(() => {
    void wikis.linksVersion;
    const root = wiki.root;
    const wait = Math.max(0, fetchedAt + REFRESH_MS - Date.now());
    let stale = false;
    const timer = window.setTimeout(() => {
      fetchedAt = Date.now();
      void window.lectern.wikiGraph(root).then((g) => {
        if (!stale) graph = g;
      });
    }, wait);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  });

  $effect(() => {
    void graph;
    void scope;
    void currentPath;
    untrack(layOut);
  });

  let healthAt = 0;
  $effect(() => {
    if (!showHealth) {
      marks = null;
      return;
    }
    void wikis.linksVersion;
    const view = wiki;
    void view.recent;
    const months = ui.settings.staleAfterMonths;
    let old = false;
    const timer = window.setTimeout(
      () => {
        healthAt = Date.now();
        void window.lectern.wikiHealth(view.root).then((h) => {
          if (old) return;
          const found = healthPages(h, view, wikis.firstPage(view), months, Date.now());
          marks = new Map(
            found.flatMap((p) => {
              const mark = markOf(p);
              return mark ? [[p.path, mark] as const] : [];
            }),
          );
        });
      },
      Math.max(0, healthAt + REFRESH_MS - Date.now()),
    );
    return () => {
      old = true;
      window.clearTimeout(timer);
    };
  });

  $effect(() => {
    void theme;
    void marks;
    void query;
    redraw();
  });

  onMount(() => {
    dialog?.showModal();
    stage?.focus({ preventScroll: true });
    // Not passive, so scrolling pans the map and a pinch never zooms the window.
    const el = stage;
    el?.addEventListener('wheel', onWheel, { passive: false });
    const resized = new ResizeObserver(redraw);
    if (el) resized.observe(el);
    return () => {
      el?.removeEventListener('wheel', onWheel);
      resized.disconnect();
      cancelAnimationFrame(frame);
    };
  });

  const note = $derived(
    graph?.indexing ? ' · still reading pages' : graph?.incomplete ? ' · this wiki is too big to show every link' : '',
  );
  const summary = $derived(
    `${map.nodes.length} ${map.nodes.length === 1 ? 'page' : 'pages'}, ${map.edges.length} ${map.edges.length === 1 ? 'link' : 'links'}`,
  );
</script>

<dialog class="zoom-view link-map" bind:this={dialog} aria-label="Link map of {wiki.title}" onclose={close}>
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
    <span class="zoom-name">{wiki.title}</span>
    <span class="map-summary" role="status">{graph ? summary + note : ''}</span>
    <div class="map-scope" role="group" aria-label="Pages shown">
      <button class="ibtn" aria-pressed={scope === 'wiki'} onclick={() => ((scope = 'wiki'), fit())}>Whole wiki</button>
      <button class="ibtn" aria-pressed={scope === 'page'} disabled={!inWiki} onclick={() => ((scope = 'page'), fit())}>
        Around this page
      </button>
    </div>
    <div class="map-scope">
      <button class="ibtn" aria-pressed={showHealth} onclick={() => (showHealth = !showHealth)}>Show health</button>
    </div>
    <button class="ibtn" aria-label="Zoom out" title="Zoom out (−)" onclick={() => zoomBy(0.8)}>−</button>
    <button class="ibtn" aria-label="Zoom in" title="Zoom in (+)" onclick={() => zoomBy(1.25)}>+</button>
    <button class="ibtn" title="Fit to window (0)" onclick={fit}>Fit</button>
  </div>
  <div class="map-body">
    <!-- Arrow keys pan, +, − and 0 zoom (handled above); pages are reached with the keyboard through the search. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class="map-stage"
      class:dragging
      class:over={hover !== null}
      bind:this={stage}
      tabindex="0"
      role="group"
      aria-label="Link map: {summary}. Arrow keys move it, plus and minus zoom, Escape closes. Use Find a page to open one."
      onkeydown={onKeydown}
      onpointerdown={onPointerDown}
      onpointermove={onPointerMove}
      onpointerup={onPointerUp}
      onpointercancel={() => ((drag = null), (dragging = false))}
      onpointerleave={() => {
        if (hover) redraw();
        hover = null;
      }}
    >
      <canvas bind:this={canvas} aria-hidden="true"></canvas>
      {#if graph && !graph.indexing && map.nodes.length === 0}
        <p class="map-empty">There are no pages in this folder yet.</p>
      {/if}
    </div>
    {#if marks}
      <ul class="map-legend" aria-label="Health">
        {#each marked as m (m.mark)}
          <li>
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              {#if m.mark === 'broken'}<rect x="1.5" y="1.5" width="9" height="9" fill="var(--warn-text)" />
              {:else if m.mark === 'orphan'}
                <circle cx="6" cy="6" r="4" fill="none" stroke="var(--syn-keyword)" stroke-width="2.5" />
              {:else}<path d="M6 1l5 9.5H1z" fill="var(--syn-flag)" />{/if}
            </svg>
            {m.label} <span class="count">{m.count}</span>
          </li>
        {/each}
      </ul>
    {/if}
    <div class="map-find">
      <input
        type="search"
        placeholder="Find a page"
        aria-label="Find a page"
        spellcheck="false"
        bind:value={query}
        onkeydown={onFindKeydown}
      />
      {#if query.trim() !== ''}
        <ul>
          {#each results.slice(0, RESULTS) as n (n.path)}
            <li>
              <button
                onfocus={() => centre(n)}
                onpointerenter={() => centre(n)}
                onclick={(e) => open(n.path, whereTo(e))}
              >
                {n.title}
              </button>
            </li>
          {:else}
            <li class="map-none">No page has that in its title.</li>
          {/each}
        </ul>
        {#if results.length > RESULTS}<p class="map-none">and {results.length - RESULTS} more</p>{/if}
      {/if}
    </div>
  </div>
</dialog>
