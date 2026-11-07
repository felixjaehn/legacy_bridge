/**
 * Guards the app rules: a separate package, public skeleton APIs only (no deep imports), invented test data only.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(here, '../package.json'), 'utf8')) as {
  name: string;
  private: boolean;
  type: string;
  exports: Record<string, string>;
  dependencies?: Record<string, string>;
};

const sources = (dir: string) =>
  readdirSync(join(here, dir))
    .filter((f) => f.endsWith('.ts'))
    .map((f) => ({ file: `${dir}/${f}`, text: readFileSync(join(here, dir, f), 'utf8') }));

describe('Payroll app package', () => {
  it('is a private ESM workspace package of its own', () => {
    expect(pkg.name).toBe('@legacy-bridge/payroll');
    expect(pkg.private).toBe(true);
    expect(pkg.type).toBe('module');
    expect(pkg.exports['.']).toBe('./src/index.ts');
  });

  it('depends on skeleton packages only through workspace versions (public exports)', () => {
    for (const [name, version] of Object.entries(pkg.dependencies ?? {}))
      if (name.startsWith('@legacy-bridge/')) expect(version, name).toBe('workspace:*');
  });

  it('imports only @legacy-bridge/<package> indexes, never deep paths or other packages by file', () => {
    for (const { file, text } of [...sources('../src'), ...sources('.')]) {
      for (const m of text.matchAll(/from '([^']+)'/g)) {
        const spec = m[1]!;
        expect(spec, `${file} imports ${spec}`).not.toMatch(/^@legacy-bridge\/[^/]+\/.+/);
        expect(spec, `${file} imports ${spec}`).not.toMatch(/\.\.\/\.\.\//);
      }
    }
  });

  it('documents what it is built on', () => {
    const readme = readFileSync(join(here, '../README.md'), 'utf8');
    expect(readme).toMatch(/Payroll app/);
    expect(readme).toMatch(/pseudonymisation, not anonymisation/i);
  });
});
