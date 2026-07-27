import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.spec.ts'],
    testTimeout: 120_000,
    hookTimeout: 300_000,
    teardownTimeout: 30_000,
    // The SSR app is booted once per test file; run files sequentially so that
    // only one server/port is in play at a time.
    fileParallelism: false,
  },
});
