import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RELEASE_NOTES, unseenReleases, type ReleaseNote } from './release-notes';

const note = (version: string): ReleaseNote => ({ version, date: '2026-01-01', changes: ['x'] });

describe('release notes', () => {
  it('has an entry for the version in package.json, newest first', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };
    expect(RELEASE_NOTES[0]?.version).toBe(pkg.version);
  });

  it('has one entry per version, each dated and with at least one change', () => {
    const versions = RELEASE_NOTES.map((n) => n.version);
    expect(new Set(versions).size).toBe(versions.length);
    for (const n of RELEASE_NOTES) {
      expect(n.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(n.changes.length).toBeGreaterThan(0);
    }
    const dates = RELEASE_NOTES.map((n) => n.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });
});

describe('unseenReleases', () => {
  const notes = [note('0.3.0'), note('0.2.0'), note('0.1.0')];

  it('shows nothing once the newest release is dismissed', () => {
    expect(unseenReleases(notes, '0.3.0')).toEqual([]);
  });

  it('shows every release newer than the one dismissed', () => {
    expect(unseenReleases(notes, '0.1.0').map((n) => n.version)).toEqual(['0.3.0', '0.2.0']);
    expect(unseenReleases(notes, '0.2.0').map((n) => n.version)).toEqual(['0.3.0']);
  });

  it('shows only the newest release on first run or for an unknown version', () => {
    expect(unseenReleases(notes, null).map((n) => n.version)).toEqual(['0.3.0']);
    expect(unseenReleases(notes, '0.0.9').map((n) => n.version)).toEqual(['0.3.0']);
  });

  it('shows nothing without notes', () => {
    expect(unseenReleases([], null)).toEqual([]);
  });
});
