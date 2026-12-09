import { defineConfig } from 'vitest/config';

// App-level unit tests (main-process helpers and pure renderer modules). renderer-core has its own config.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
