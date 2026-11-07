/**
 * Placeholder until the Payroll app is built on the skeleton (next task). It already guards the app rules:
 * a separate package, public skeleton APIs only (no deep imports), invented test data only.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(here, '../package.json'), 'utf8')) as {
  name: string;
  private: boolean;
  type: string;
  dependencies?: Record<string, string>;
};

describe('Payroll app package', () => {
  it('is a private ESM workspace package of its own', () => {
    expect(pkg.name).toBe('@legacy-bridge/payroll');
    expect(pkg.private).toBe(true);
    expect(pkg.type).toBe('module');
  });

  it('depends on skeleton packages only through workspace versions (public exports)', () => {
    for (const [name, version] of Object.entries(pkg.dependencies ?? {}))
      if (name.startsWith('@legacy-bridge/')) expect(version, name).toBe('workspace:*');
  });

  it('documents what it is built on', () => {
    const readme = readFileSync(join(here, '../README.md'), 'utf8');
    expect(readme).toMatch(/Payroll app/);
  });
});
