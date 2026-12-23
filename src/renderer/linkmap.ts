import type { SimulationNodeDatum } from 'd3-force';
import type { WikiGraph } from '../shared/api';

/** The link map's data and geometry. Drawing, input and the layout loop are in LinkMap.svelte. */

export interface MapNode extends SimulationNodeDatum {
  /** Absolute path of the page. */
  readonly path: string;
  readonly title: string;
  /** Links to and from other pages, which sets the dot's size. */
  readonly degree: number;
  x: number;
  y: number;
}

export interface MapEdge {
  readonly source: MapNode;
  readonly target: MapNode;
}

export interface MapGraph {
  readonly nodes: readonly MapNode[];
  readonly edges: readonly MapEdge[];
}

/** Where the map is on screen: a map point `p` is drawn at `p * k + (x, y)`. */
export interface MapView {
  readonly x: number;
  readonly y: number;
  readonly k: number;
}

export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 6;

/** Distance between neighbours in the starting spiral, the same spacing d3-force would pick. */
const SPIRAL = 10;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * The pages and links to draw. With `around`, only that page, the pages it links to or is linked from, and the
 * links among them. A link in both directions is drawn once. Pages in `placed` start where they were.
 */
export function buildMap(
  graph: WikiGraph,
  title: (path: string) => string,
  around: string | null = null,
  placed: ReadonlyMap<string, { readonly x: number; readonly y: number }> = new Map(),
): MapGraph {
  const seen = new Set<number>();
  const pairs: [number, number][] = [];
  const degree = new Map<number, number>();
  for (const [a, b] of graph.links) {
    const key = Math.min(a, b) * graph.pages.length + Math.max(a, b);
    if (a === b || seen.has(key)) continue;
    seen.add(key);
    pairs.push([a, b]);
    degree.set(a, (degree.get(a) ?? 0) + 1);
    degree.set(b, (degree.get(b) ?? 0) + 1);
  }
  const centre = around === null ? -1 : graph.pages.indexOf(around);
  let shown: Set<number> | null = null;
  if (centre !== -1) {
    shown = new Set([centre]);
    for (const [a, b] of pairs) {
      if (a === centre) shown.add(b);
      else if (b === centre) shown.add(a);
    }
  }
  const byIndex = new Map<number, MapNode>();
  graph.pages.forEach((path, i) => {
    if (shown && !shown.has(i)) return;
    const n = byIndex.size;
    const at = placed.get(path) ?? {
      x: SPIRAL * Math.sqrt(0.5 + n) * Math.cos(n * GOLDEN),
      y: SPIRAL * Math.sqrt(0.5 + n) * Math.sin(n * GOLDEN),
    };
    byIndex.set(i, { path, title: title(path), degree: degree.get(i) ?? 0, x: at.x, y: at.y });
  });
  const edges: MapEdge[] = [];
  for (const [a, b] of pairs) {
    const source = byIndex.get(a);
    const target = byIndex.get(b);
    if (source && target) edges.push({ source, target });
  }
  return { nodes: [...byIndex.values()], edges };
}

/** The pages each page is joined to, in either direction. */
export function neighboursOf(edges: readonly MapEdge[]): Map<MapNode, Set<MapNode>> {
  const near = new Map<MapNode, Set<MapNode>>();
  const join = (a: MapNode, b: MapNode): void => {
    const set = near.get(a);
    if (set) set.add(b);
    else near.set(a, new Set([b]));
  };
  for (const e of edges) {
    join(e.source, e.target);
    join(e.target, e.source);
  }
  return near;
}

/** A dot's radius on screen: well-linked pages are larger, and dots shrink less than the map when zoomed out. */
export function radius(node: MapNode, k: number): number {
  return Math.min(14, 3.5 + Math.sqrt(node.degree)) * Math.max(0.2, Math.min(1.6, Math.sqrt(k)));
}

/** The dot at a point on screen, or null. Small dots can be hit a few pixels away; the nearest wins. */
export function nodeAt(nodes: readonly MapNode[], view: MapView, x: number, y: number): MapNode | null {
  let best: MapNode | null = null;
  let bestGap = 5;
  for (const n of nodes) {
    const gap = Math.hypot(n.x * view.k + view.x - x, n.y * view.k + view.y - y) - radius(n, view.k);
    if (gap < bestGap) {
      best = n;
      bestGap = gap;
    }
  }
  return best;
}

/** The view that shows every page, with room around the edge for titles. Never zoomed in past 2.5. */
export function fitView(nodes: readonly MapNode[], width: number, height: number, pad = 60): MapView {
  if (nodes.length === 0) return { x: width / 2, y: height / 2, k: 1 };
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const n of nodes) {
    x0 = Math.min(x0, n.x);
    y0 = Math.min(y0, n.y);
    x1 = Math.max(x1, n.x);
    y1 = Math.max(y1, n.y);
  }
  const k = Math.max(
    MIN_ZOOM,
    Math.min(
      2.5,
      Math.max(1, width - pad * 2) / Math.max(1, x1 - x0),
      Math.max(1, height - pad * 2) / Math.max(1, y1 - y0),
    ),
  );
  return { x: width / 2 - ((x0 + x1) / 2) * k, y: height / 2 - ((y0 + y1) / 2) * k, k };
}

/** Zoom by `factor`, keeping the point at (x, y) on screen where it is. */
export function zoomAt(view: MapView, factor: number, x: number, y: number): MapView {
  const k = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.k * factor));
  const f = k / view.k;
  return { x: x - (x - view.x) * f, y: y - (y - view.y) * f, k };
}

/** Pages whose title contains `query`: those that start with it first, then the best linked. */
export function findPages(nodes: readonly MapNode[], query: string): MapNode[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [];
  const starts = (n: MapNode): number => (n.title.toLowerCase().startsWith(q) ? 0 : 1);
  return nodes
    .filter((n) => n.title.toLowerCase().includes(q))
    .sort((a, b) => starts(a) - starts(b) || b.degree - a.degree || a.title.localeCompare(b.title));
}
