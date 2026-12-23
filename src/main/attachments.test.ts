import { describe, expect, it } from 'vitest';
import { isOpenable } from './attachments';

describe('linked files that may be opened', () => {
  it.each(['/docs/Plan.pdf', 'C:\\docs\\Budget.XLSX', '/docs/photo.jpeg', '/docs/a.b/notes.txt'])('opens %s', (p) => {
    expect(isOpenable(p)).toBe(true);
  });

  it.each([
    ...['/docs/setup.exe', '/docs/run.sh', '/docs/run.command', '/docs/Tool.app', '/docs/a.lnk', '/docs/a.webloc'],
    ...['/docs/a.html', '/docs/a.svg', '/docs/a.zip', '/docs/macro.docm', '/docs/old.doc'],
    ...['/docs/invoice.pdf.exe', '/docs/a.pdf ', '/docs/pdf', '/docs/.pdf', 'C:\\docs\\a.exe:x.pdf'],
  ])('does not open %s', (p) => {
    expect(isOpenable(p)).toBe(false);
  });
});
