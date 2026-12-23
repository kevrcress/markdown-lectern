import { describe, expect, it } from 'vitest';
import type { WikiGraph } from '../shared/api';
import { buildMap, findPages, fitView, neighboursOf, nodeAt, zoomAt } from './linkmap';

const graph: WikiGraph = {
  pages: ['/w/Home.md', '/w/A.md', '/w/B.md', '/w/C.md', '/w/Alone.md'],
  links: [
    [0, 1],
    [1, 0],
    [1, 2],
    [2, 3],
  ],
  indexing: false,
  incomplete: false,
};
const title = (p: string): string => p.slice(3, -3);

describe('link map', () => {
  it('draws every page, and a link in both directions once', () => {
    const { nodes, edges } = buildMap(graph, title);
    expect(nodes.map((n) => [n.title, n.degree])).toEqual([
      ['Home', 1],
      ['A', 2],
      ['B', 2],
      ['C', 1],
      ['Alone', 0],
    ]);
    expect(edges.map((e) => `${e.source.title}-${e.target.title}`)).toEqual(['Home-A', 'A-B', 'B-C']);
    expect([...(neighboursOf(edges).get(edges[1]!.source) ?? [])].map((n) => n.title)).toEqual(['Home', 'B']);
  });

  it('draws one page and its neighbours, or the whole wiki when that page is not in it', () => {
    const near = buildMap(graph, title, '/w/A.md');
    expect(near.nodes.map((n) => n.title)).toEqual(['Home', 'A', 'B']);
    expect(near.edges).toHaveLength(2);
    expect(buildMap(graph, title, '/elsewhere.md').nodes).toHaveLength(5);
  });

  it('starts pages where they were, and new ones apart from each other', () => {
    const { nodes } = buildMap(graph, title, null, new Map([['/w/B.md', { x: 7, y: 9 }]]));
    expect(nodes[2]).toMatchObject({ x: 7, y: 9 });
    expect(new Set(nodes.map((n) => `${n.x},${n.y}`)).size).toBe(5);
  });

  it('fits, zooms around a point and finds the page there', () => {
    const { nodes } = buildMap(graph, title);
    nodes.forEach((n, i) => Object.assign(n, { x: i * 100, y: i * 50 }));
    const view = fitView(nodes, 800, 600);
    for (const n of nodes) {
      expect(n.x * view.k + view.x).toBeGreaterThanOrEqual(59);
      expect(n.x * view.k + view.x).toBeLessThanOrEqual(741);
      expect(nodeAt(nodes, view, n.x * view.k + view.x, n.y * view.k + view.y)).toBe(n);
    }
    expect(nodeAt(nodes, view, 1, 599)).toBeNull();
    const zoomed = zoomAt(view, 2, 400, 300);
    expect(zoomed.k).toBeCloseTo(view.k * 2);
    expect((400 - zoomed.x) / zoomed.k).toBeCloseTo((400 - view.x) / view.k);
    expect(zoomAt(view, 1e9, 0, 0).k).toBe(6);
    expect(fitView([], 800, 600)).toEqual({ x: 400, y: 300, k: 1 });
  });

  it('finds pages by title: names that start with the words first, then the best linked', () => {
    const { nodes } = buildMap(
      { ...graph, pages: ['/w/My home.md', '/w/The home page.md', '/w/Home.md', '/w/C.md', '/w/D.md'] },
      title,
    );
    expect(findPages(nodes, ' HOME ').map((n) => n.title)).toEqual(['Home', 'The home page', 'My home']);
    expect(findPages(nodes, ' ')).toEqual([]);
  });
});
