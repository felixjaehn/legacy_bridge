import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/*/test/**/*.test.ts',
      'mocks/*/test/**/*.test.ts',
      'apps/*/test/**/*.test.ts',
      'scripts/test/**/*.test.ts',
      'generated/*/tests/**/*.test.ts',
    ],
    testTimeout: 30_000,
    pool: 'forks',
  },
});
