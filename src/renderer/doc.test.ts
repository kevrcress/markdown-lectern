import { describe, expect, it } from 'vitest';
import { displayFolder, firstChangedLine } from './doc';

describe('document helpers', () => {
  it('finds the first changed block', () => {
    const a = [
      { line: 1, hash: 'a' },
      { line: 3, hash: 'b' },
    ];
    expect(firstChangedLine(a, a)).toBeNull();
    expect(
      firstChangedLine(a, [
        { line: 1, hash: 'a' },
        { line: 3, hash: 'x' },
      ]),
    ).toBe(3);
    expect(firstChangedLine(a, [...a, { line: 5, hash: 'c' }])).toBe(5);
  });

  it('points deletions at the nearest block that is left', () => {
    const three = [
      { line: 1, hash: 'a' },
      { line: 3, hash: 'b' },
      { line: 5, hash: 'c' },
    ];
    // The last block was deleted.
    expect(firstChangedLine(three, three.slice(0, 2))).toBe(3);
    // A middle block was deleted: the block that moved up is the first change.
    expect(
      firstChangedLine(three, [
        { line: 1, hash: 'a' },
        { line: 3, hash: 'c' },
      ]),
    ).toBe(3);
    // Everything was deleted: nothing to point at.
    expect(firstChangedLine(three, [])).toBeNull();
  });

  it('shows folders under home with ~', () => {
    expect(displayFolder('/Users/me/Documents/notes', '/Users/me')).toBe('~/Documents/notes');
    expect(displayFolder('/Users/mex/notes', '/Users/me')).toBe('/Users/mex/notes');
    expect(displayFolder('/tmp', undefined)).toBe('/tmp');
  });
});
