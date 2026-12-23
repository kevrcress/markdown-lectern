import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');

test('formulas are laid out in the text colour, and dollar amounts stay text', async () => {
  const work = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-math-'));
  const file = path.join(work, 'math.md');
  writeFileSync(
    file,
    [
      '# Math',
      'Euler wrote $e^{i\\pi}+1=0$, which costs $5 to $10 to print.',
      '$$\nx = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}\n$$',
      '$$\n\\begin{aligned} a &= b + c \\\\ &= \\begin{pmatrix}1 & 2 \\\\ 3 & 4\\end{pmatrix} \\end{aligned}\n$$',
      '```math\n\\sum_{n=1}^{\\infty} \\frac{1}{n^2} = \\frac{\\pi^2}{6}\n```',
      'Not valid: $\\frac{1$.',
    ].join('\n\n'),
  );
  const app = await electron.launch({
    args: ['.', file],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: path.join(work, 'profile'), LECTERN_NO_SAMPLE: '1' },
  });
  try {
    const page = await app.firstWindow();
    await expect(page.locator('.doc-body math')).toHaveCount(4);
    await expect(page.locator('.doc-body p').first()).toContainText('which costs $5 to $10 to print.');
    await expect(page.locator('.math-error')).toHaveText('$\\frac{1$');
    // A fraction drawn as math has its denominator below its numerator.
    const [top, bottom] = await page
      .locator('.math-block mfrac')
      .first()
      .evaluate((el) => [...el.children].map((c) => c.getBoundingClientRect().top));
    expect(bottom ?? 0).toBeGreaterThan((top ?? 0) + 5);
    // Brackets stretch to the height of the matrix they hold.
    const [bracket, matrix] = await page
      .locator('.math-block mo[stretchy="true"]')
      .first()
      .evaluate((el) => [el, el.nextElementSibling as Element].map((c) => c.getBoundingClientRect().height));
    expect(bracket ?? 0).toBeGreaterThan((matrix ?? 0) * 0.8);
    const colours = await page.evaluate(() =>
      ['.doc-body p', '.doc-body p math'].map((s) => getComputedStyle(document.querySelector(s) as Element).color),
    );
    expect(colours[1]).toBe(colours[0]);
    if (process.env['LECTERN_SHOT']) await page.screenshot({ path: process.env['LECTERN_SHOT'] });
  } finally {
    await app.close();
    rmSync(work, { recursive: true, force: true });
  }
});
