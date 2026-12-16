import { describe, expect, it } from 'vitest';
import { parseMenuItems } from './context-items';

describe('context menu items', () => {
  it('keeps well-formed items and defaults enabled to true', () => {
    expect(
      parseMenuItems([{ id: 'a', label: 'A' }, { separator: true }, { id: 'b', label: 'B', enabled: false }]),
    ).toEqual([{ id: 'a', label: 'A', enabled: true }, { separator: true }, { id: 'b', label: 'B', enabled: false }]);
  });

  it('drops malformed items and stray separators', () => {
    expect(
      parseMenuItems([
        { separator: true },
        { id: '', label: 'x' },
        { id: 'a', label: 'A' },
        { separator: true },
        { separator: true },
        { id: 7, label: 'bad' },
        null,
        'nope',
        { separator: true },
      ]),
    ).toEqual([{ id: 'a', label: 'A', enabled: true }]);
  });

  it('refuses anything that is not an array, and caps the length', () => {
    expect(parseMenuItems({ id: 'a', label: 'A' })).toEqual([]);
    expect(parseMenuItems(Array.from({ length: 100 }, (_, i) => ({ id: `i${i}`, label: 'x' })))).toHaveLength(32);
  });
});
