import { defineConfig } from 'vitest/config';

// App-level unit tests (main-process helpers, pure renderer modules and build scripts). renderer-core has its own config.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
  },
});
