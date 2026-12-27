import { defineConfig } from '@playwright/test';

// On your own computer the windows open in the background, so a run does not take the keyboard from you. CI runs
// them in front, as people use the app. Every spec passes this environment on to the app.
if (!process.env['CI']) process.env['LECTERN_BACKGROUND'] ??= '1';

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
