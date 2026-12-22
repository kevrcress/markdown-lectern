import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareVersions, newestNotesVersion, nextVersion, shipsInApp } from './version.mjs';

describe('shipsInApp', () => {
  it('counts app source, build resources and dependencies', () => {
    for (const f of [
      'src/renderer/App.svelte',
      'src/main/store.ts',
      'packages/renderer-core/src/render.ts',
      'build/icon.icns',
      'index.html',
      'forge.config.mts',
      'vite.renderer.config.mts',
      'package.json',
      'package-lock.json',
      'packages/renderer-core/package.json',
    ]) {
      expect(shipsInApp(f), f).toBe(true);
    }
  });

  it('leaves out tests, docs, fixtures, CI and scripts', () => {
    for (const f of [
      'src/main/store.test.ts',
      'packages/renderer-core/test/render.test.ts',
      'packages/renderer-core/test/__snapshots__/render.test.ts.snap',
      'README.md',
      'docs/images/tour/1-browse.png',
      'e2e/smoke.spec.ts',
      'fixtures/sample-wiki/Home.md',
      '.github/workflows/version.yml',
      'scripts/version.mjs',
      'CLAUDE.md',
    ]) {
      expect(shipsInApp(f), f).toBe(false);
    }
  });
});

describe('versions', () => {
  it('compares numerically, not as text', () => {
    expect(compareVersions('0.10.0', '0.9.0')).toBe(1);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('0.1.0', '0.1.1')).toBe(-1);
  });

  it('bumps patch, minor and major', () => {
    expect(nextVersion('0.1.0', 'patch')).toBe('0.1.1');
    expect(nextVersion('0.1.3', 'minor')).toBe('0.2.0');
    expect(nextVersion('0.9.3', 'major')).toBe('1.0.0');
    expect(() => nextVersion('0.1.0', 'huge')).toThrow();
  });

  it('reads the newest release-notes version, matching package.json', () => {
    const notes = readFileSync(new URL('../src/renderer/release-notes.ts', import.meta.url), 'utf8');
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(newestNotesVersion(notes)).toBe(pkg.version);
  });
});
