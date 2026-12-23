import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '../src/index';

afterEach(() => vi.restoreAllMocks());

describe('highlighting', () => {
  it('shows code plain when there is no time to highlight it', async () => {
    const code = 'const a = foo(1, "x"); '.repeat(50).trim();
    const page = `# Page\n\n\`\`\`ts\n${code}\n\`\`\`\n\nAfter.\n`;
    const text = (html: string): string => new DOMParser().parseFromString(html, 'text/html').body.textContent;
    const before = (await render(page)).html;

    // Every look at the clock is a tenth of a second later, so a line runs out of time partway, as on a busy computer.
    let now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 100));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { html } = await render(page);
    expect(warn).toHaveBeenCalled();
    expect(text(html)).toBe(text(before));
    expect(html).toContain('After.');
  });
});
