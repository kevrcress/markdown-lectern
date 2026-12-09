import { defineConfig } from '@playwright/test';

/**
 * End-to-end smoke test against the built app (`.vite/` output from `electron-forge package`), launched
 * with the project's Electron binary. `npm run test:e2e` builds first.
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results',
});
