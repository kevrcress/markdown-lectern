import { _electron as electron, expect, test } from '@playwright/test';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');

test('a click or Enter enlarges an image or diagram, and Esc puts focus back', async () => {
  const work = mkdtempSync(path.join(tmpdir(), 'lectern-e2e-zoom-'));
  copyFileSync(
    path.join(ROOT, 'fixtures', 'sample-wiki', 'images', 'architecture-overview.png'),
    path.join(work, 'pic.png'),
  );
  writeFileSync(
    path.join(work, 'pic.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 400 200"><rect width="400" height="200" fill="#36c"/></svg>',
  );
  writeFileSync(path.join(work, 'other.md'), '# Other page\n');
  const file = path.join(work, 'zoom.md');
  writeFileSync(
    file,
    [
      '# Zoom',
      '![Overview](pic.png)',
      '![Wide picture](pic.svg)',
      '[![Linked picture](pic.png)](other.md)',
      '```mermaid\ngraph LR\n  A[Start] --> B[Finish]\n```',
    ].join('\n\n'),
  );
  const app = await electron.launch({
    args: ['.', file],
    cwd: ROOT,
    env: { ...process.env, LECTERN_USER_DATA: path.join(work, 'profile'), LECTERN_NO_SAMPLE: '1' },
  });
  try {
    const page = await app.firstWindow();
    const dialog = page.locator('dialog.zoom-view');
    const level = dialog.locator('.zoom-level');

    // An image opens at its own size when it fits; + and − zoom; Esc closes and focus goes back to it.
    const image = page.locator('.doc-body img[alt="Overview"]');
    await expect(image).toHaveAttribute('tabindex', '0');
    await image.click();
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAccessibleName('Enlarged Overview');
    expect(await dialog.evaluate((d) => d.matches(':modal'))).toBe(true);
    await expect(level).toHaveText('100%');
    await page.keyboard.press('+');
    await expect(level).toHaveText('125%');
    await expect(dialog.locator('.zoom-content')).toHaveCSS('width', '60px');
    await page.keyboard.press('-');
    await expect(level).toHaveText('100%');
    // Nothing in the document shows through the view: the middle of the window is the view's own stage.
    const onTop = await page.evaluate(() => {
      const el = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
      return el?.closest('dialog.zoom-view') !== null;
    });
    expect(onTop).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(await image.evaluate((el) => el === document.activeElement)).toBe(true);

    // Dragging pans a zoomed-in image; a click on the empty stage closes the view.
    const wide = page.locator('.doc-body img[alt="Wide picture"]');
    await wide.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('1');
    await expect(level).toHaveText('100%');
    for (let i = 0; i < 6; i++) await page.keyboard.press('+');
    const stage = dialog.locator('.zoom-stage');
    const box = await stage.boundingBox();
    if (!box) throw new Error('no stage');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 120, box.y + box.height / 2 - 60, { steps: 5 });
    await page.mouse.up();
    expect(await stage.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await page.keyboard.press('0');
    await page.mouse.click(box.x + 8, box.y + box.height - 8);
    await expect(dialog).toHaveCount(0);

    // A diagram opens larger and redrawn (not scaled up), in the theme's colours; the close button closes it.
    const diagram = page.locator('.doc-body .mermaid');
    await expect(diagram.locator('svg')).toBeVisible();
    const nodeFill = (el: Element): string => getComputedStyle(el.querySelector('.node rect') ?? el).fill;
    const pageFill = await diagram.evaluate(nodeFill);
    const pageWidth = (await diagram.locator('svg').boundingBox())?.width ?? 0;
    await diagram.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAccessibleName('Enlarged Flowchart');
    const zoomed = dialog.locator('.zoom-svg svg');
    expect((await zoomed.boundingBox())?.width ?? 0).toBeGreaterThan(pageWidth * 1.5);
    expect(await zoomed.evaluate((svg) => getComputedStyle(svg).transform)).toBe('none');
    expect(await dialog.locator('.zoom-svg').evaluate(nodeFill)).toBe(pageFill);
    const before = await level.textContent();
    await stage.hover();
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -200);
    await page.keyboard.up('Control');
    await expect(level).not.toHaveText(before ?? '');
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await diagram.evaluate((el) => el === document.activeElement)).toBe(true);

    // An image inside a link follows the link.
    await page.locator('.doc-body img[alt="Linked picture"]').click();
    await expect(page.locator('.doc-body h1')).toHaveText('Other page');
    await expect(dialog).toHaveCount(0);
  } finally {
    await app.close();
    rmSync(work, { recursive: true, force: true });
  }
});
