import { describe, expect, it } from 'vitest';
import { timeAgo } from './time';

describe('timeAgo', () => {
  const now = Date.UTC(2026, 11, 22, 12);
  it.each([
    [0, 'just now'],
    [59_000, 'just now'],
    [60_000, '1 min ago'],
    [59 * 60_000, '59 min ago'],
    [3 * 3600_000, '3 h ago'],
    [30 * 3600_000, 'yesterday'],
    [4 * 86400_000, '4 days ago'],
    [-5000, 'just now'],
  ])('%i ms ago reads "%s"', (ago, text) => {
    expect(timeAgo(now - ago, now)).toBe(text);
  });

  it('gives a date after a week', () => {
    expect(timeAgo(now - 30 * 86400_000, now)).toMatch(/2026/);
  });
});
