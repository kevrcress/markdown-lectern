import { describe, expect, it } from 'vitest';
import { extractOutline, render } from '../src/index';
import { dom } from './helpers';

const html = async (md: string): Promise<HTMLElement> => dom((await render(md)).html);

describe('math', () => {
  it.each(['Euler: $e^{i\\pi}+1=0$.', 'In brackets ($x$)', 'GitHub form $`a_b`$ here', '| a |\n|---|\n| $x^2$ |'])(
    'shows inline math: %s',
    async (md) => {
      const el = await html(md);
      expect(el.querySelectorAll('math')).toHaveLength(1);
      expect(el.querySelector('math')?.getAttribute('display')).not.toBe('block');
      expect(el.textContent).not.toContain('$');
    },
  );

  it.each([
    '$$x^2$$',
    '$$\nx^2\n+ 1\n$$',
    'Before\n$$\nx\n$$\nafter',
    '```math\nx^2\n```',
    '- item\n\n  $$\n  x\n  $$',
    'Mid $$x$$ line',
  ])('shows block math: %s', async (md) => {
    const el = await html(md);
    expect(el.querySelectorAll('.math-block > math[display="block"]')).toHaveLength(1);
    expect(el.textContent).not.toContain('$');
  });

  it.each([
    'It costs $5 to $10.',
    'From $5-$10, or $100M-$200M',
    'US$5 and US$10',
    'Set $HOME/$PATH first',
    'Escaped \\$x\\$ here',
    'A lone $ sign and $$ too',
    'Code `$x$` stays',
    'Mixed $A:`echo $B` end$',
    '```sh\necho $A $B$\n```',
    '$$\nnever closed\n\nnext paragraph',
  ])('leaves text alone: %s', async (md) => {
    const el = await html(md);
    expect(el.querySelector('math, .math-block, .math-error')).toBeNull();
    expect(el.textContent).toContain('$');
  });

  it('shows the source of a formula that is not valid', async () => {
    const el = await html('Bad $\\frac{1$ and good $y$');
    expect(el.querySelector('code.math-error')?.textContent).toBe('$\\frac{1$');
    expect(el.querySelectorAll('math')).toHaveLength(1);
  });

  it('keeps formulas from adding links, styles or anything active', async () => {
    const el = await html(
      '$\\href{javascript:alert(1)}{x}$ $\\color{red}y$\n\n<math><mtext><img src=x onerror=alert(1)><style>a</style></mtext><mi style="color:red" onclick="a()">z</mi></math>',
    );
    expect(el.querySelector('a, style, script, [style], [onclick], [onerror]')).toBeNull();
    expect(el.querySelector('[mathcolor="#ff0000"]')?.textContent).toBe('y');
  });

  it('does not carry a macro from one formula to the next', async () => {
    const el = await html('$\\gdef\\foo{x}\\foo$ then $\\foo$');
    expect(el.querySelectorAll('.math-error')).toHaveLength(1);
  });

  it('keeps formula text in search and heading names', () => {
    const o = extractOutline('# Mass $E=mc^2$\n\n$$\na+b\n$$\n');
    expect(o.title).toBe('Mass E=mc^2');
    expect(o.text).toContain('a+b');
  });
});
