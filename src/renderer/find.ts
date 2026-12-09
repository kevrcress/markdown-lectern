/**
 * Find in page, limited to the rendered document. Matches are painted with the CSS Custom Highlight API
 * (`::highlight(find-match)` / `::highlight(find-current)`), so the DOM is never modified and the find
 * field itself is never matched (Chromium's findInPage searches input fields too).
 */

const MATCH = 'find-match';
const CURRENT = 'find-current';
const MAX_MATCHES = 5000;

export interface FindState {
  readonly matches: number;
  /** 1-based index of the current match, 0 when there are none. */
  readonly active: number;
}

function supported(): boolean {
  return typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';
}

export class DocFinder {
  private ranges: Range[] = [];
  private index = -1;

  /** Find every case-insensitive occurrence of `query` in `root`'s text and select the first one. */
  search(root: HTMLElement | null, query: string): FindState {
    this.ranges = [];
    this.index = -1;
    const q = query.toLowerCase();
    if (root && q !== '') {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node && this.ranges.length < MAX_MATCHES; node = walker.nextNode()) {
        const text = (node.textContent ?? '').toLowerCase();
        for (let at = text.indexOf(q); at !== -1; at = text.indexOf(q, at + q.length)) {
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + q.length);
          this.ranges.push(range);
        }
      }
    }
    if (this.ranges.length > 0) this.index = 0;
    this.paint();
    return this.state();
  }

  /** Move to the next (1) or previous (-1) match, wrapping around. */
  step(delta: 1 | -1): FindState {
    if (this.ranges.length === 0) return this.state();
    this.index = (this.index + delta + this.ranges.length) % this.ranges.length;
    this.paint();
    return this.state();
  }

  clear(): void {
    this.ranges = [];
    this.index = -1;
    if (supported()) {
      CSS.highlights.delete(MATCH);
      CSS.highlights.delete(CURRENT);
    }
  }

  private state(): FindState {
    return { matches: this.ranges.length, active: this.index + 1 };
  }

  private paint(): void {
    if (!supported()) return;
    CSS.highlights.set(MATCH, new Highlight(...this.ranges));
    const current = this.ranges[this.index];
    if (current) {
      CSS.highlights.set(CURRENT, new Highlight(current));
      const el = current.startContainer.parentElement;
      el?.scrollIntoView({ block: 'center', behavior: 'auto' });
    } else {
      CSS.highlights.delete(CURRENT);
    }
  }
}
