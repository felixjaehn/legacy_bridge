import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.vite/**',
      'coverage/**',
      '.bridge/**',
      'playwright-report/**',
      'test-results/**',
      // Playwright + axe specs: their dependencies are installed only when the user runs them (packages/web/README.md).
      'packages/web/e2e/**',
      'packages/web/playwright.config.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': 'off',
    },
  },
);
