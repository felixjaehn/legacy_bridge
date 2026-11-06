/**
 * Playwright + axe end-to-end specs for the approval screen and the auditor view.
 * Not part of `pnpm check` (the dependencies are not installed offline). Run them with:
 *   pnpm add -D @playwright/test @axe-core/playwright && pnpm exec playwright install chromium
 *   pnpm exec playwright test -c packages/web
 */
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 4799);

export default defineConfig({
  testDir: './e2e',
  testMatch: '*.spec.ts',
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node --import tsx e2e/serve.ts',
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    env: { E2E_PORT: String(PORT) },
  },
});
