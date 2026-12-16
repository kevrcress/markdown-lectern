import { describe, expect, it } from 'vitest';
import { pageSizeFor, pdfFileName } from './pdf';

describe('PDF file name', () => {
  it.each([
    ['Getting Started', 'Getting Started.pdf'],
    ['a/b\\c: d?', 'a b c d.pdf'],
    ['  ..hidden  ', 'hidden.pdf'],
    ['', 'Document.pdf'],
    [42, 'Document.pdf'],
  ])('%s', (input, expected) => {
    expect(pdfFileName(input)).toBe(expected);
  });

  it('keeps long titles to a sensible length', () => {
    expect(pdfFileName('x'.repeat(500)).length).toBeLessThanOrEqual(124);
  });
});

describe('PDF paper size', () => {
  it('uses Letter in North America and A4 elsewhere', () => {
    expect(pageSizeFor('US')).toBe('Letter');
    expect(pageSizeFor('ca')).toBe('Letter');
    expect(pageSizeFor('GB')).toBe('A4');
    expect(pageSizeFor('')).toBe('A4');
  });
});
