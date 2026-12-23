// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { copyDiagram, markZoomable, zoomTarget } from './zoom';

let body: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = `
    <div class="doc-body">
      <p><img id="plain" src="a.png" alt="A"></p>
      <p><a href="b.md"><img id="linked" src="b.png" alt="B"></a></p>
      <div class="mermaid" id="drawn"><svg id="lectern-mermaid-3" viewBox="0 0 200 100" style="max-width: 200px">
        <style>#lectern-mermaid-3 .node rect { fill: red; }</style>
        <marker id="lectern-mermaid-3_arrow"></marker>
        <path marker-end="url(#lectern-mermaid-3_arrow)"></path>
      </svg></div>
      <div class="mermaid" id="waiting"><pre class="mermaid-src">graph LR</pre></div>
      <div class="mermaid" id="failed"><p class="mermaid-error">x</p><pre class="mermaid-src">graph</pre></div>
    </div>
    <img id="outside" src="c.png">`;
  body = document.querySelector('.doc-body') as HTMLElement;
});

const $ = (id: string): Element => document.getElementById(id) as Element;

describe('what enlarges', () => {
  it('enlarges images and drawn diagrams on the page', () => {
    expect(zoomTarget($('plain'), body)).toBe($('plain'));
    expect(zoomTarget($('drawn').querySelector('path') as Element, body)).toBe($('drawn'));
  });

  it('leaves images in links, diagrams not drawn, and anything outside the page alone', () => {
    for (const id of ['linked', 'waiting', 'failed', 'outside']) expect(zoomTarget($(id), body)).toBeNull();
  });

  it('makes only enlargeable images and diagrams focusable', () => {
    markZoomable(body);
    expect($('plain').getAttribute('tabindex')).toBe('0');
    expect($('drawn').getAttribute('tabindex')).toBe('0');
    expect($('linked').hasAttribute('tabindex')).toBe(false);
    expect($('outside').hasAttribute('tabindex')).toBe(false);
  });
});

describe('a copy of a diagram', () => {
  it('gets its own id in its styles and arrowheads, and its size from the viewBox', () => {
    const original = $('drawn').querySelector('svg') as SVGSVGElement;
    const { svg, width, height } = copyDiagram(original);
    expect(svg.id).toBe('lectern-mermaid-3-zoom');
    expect(svg.querySelector('style')?.textContent).toContain('#lectern-mermaid-3-zoom .node');
    expect(svg.querySelector('marker')?.id).toBe('lectern-mermaid-3-zoom_arrow');
    expect(svg.querySelector('path')?.getAttribute('marker-end')).toBe('url(#lectern-mermaid-3-zoom_arrow)');
    expect(svg.hasAttribute('style')).toBe(false);
    expect(original.id).toBe('lectern-mermaid-3');
    expect([width, height]).toEqual([200, 100]);
  });
});
