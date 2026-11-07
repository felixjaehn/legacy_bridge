import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { main, type Io } from '../src/index.ts';
import { newApp } from '../src/new-app.ts';

function capture(): Io & { text: () => string } {
  const lines: string[] = [];
  return { out: (l) => lines.push(l), err: (l) => lines.push(l), text: () => lines.join('\n') };
}

const root = () => mkdtempSync(join(tmpdir(), 'bridge-new-app-'));

describe('bridge new app', () => {
  it('writes a minimal app that uses public package APIs only and starts with default deny', () => {
    const r = root();
    const written = newApp(r, 'ledger-app');
    const dir = join(r, 'apps', 'ledger-app');
    expect(written.sort()).toEqual(
      ['README.md', 'package.json', 'policies/ledger-app.cedar', 'src/index.ts', 'test/app.test.ts'].sort(),
    );
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Record<string, unknown>;
    expect(pkg.name).toBe('@legacy-bridge/ledger-app');
    expect(pkg.dependencies).toMatchObject({
      '@legacy-bridge/runtime': 'workspace:*',
      '@legacy-bridge/adapters': 'workspace:*',
    });

    const src = readFileSync(join(dir, 'src/index.ts'), 'utf8');
    const imports = [...src.matchAll(/from '([^']+)'/g), ...src.matchAll(/^import '([^']+)'/gm)].map((m) => m[1]!);
    for (const i of imports) expect(i, 'no deep imports into packages').toMatch(/^(node:|@legacy-bridge\/[a-z-]+$)/);

    const policy = readFileSync(join(dir, 'policies/ledger-app.cedar'), 'utf8');
    expect(policy.replace(/\/\/.*$/gm, '')).not.toMatch(/\bpermit\s*\(/);
    expect(readFileSync(join(dir, 'README.md'), 'utf8')).toContain('docs/skeleton.md');
  });

  it('refuses invalid names and existing folders with a plain-English next step', async () => {
    const r = root();
    expect(() => newApp(r, 'Bad Name')).toThrow(/lower-case letters, digits and dashes/);
    expect(() => newApp(r, '../escape')).toThrow(/lower-case letters, digits and dashes/);
    mkdirSync(join(r, 'apps', 'taken'), { recursive: true });
    expect(() => newApp(r, 'taken')).toThrow(/already exists.*pick another name/i);
    expect(existsSync(join(r, 'apps', 'taken', 'package.json'))).toBe(false);

    const io = capture();
    expect(await main(['new', 'app'], io)).toBe(2);
    expect(io.text()).toMatch(/Usage: bridge new app <name>/);
    const io2 = capture();
    expect(await main(['new', 'app', 'taken', '--root', r], io2)).toBe(1);
    expect(io2.text()).toMatch(/already exists/);
    const io3 = capture();
    expect(await main(['new', 'app', 'service-desk', '--root', r], io3)).toBe(0);
    expect(io3.text()).toMatch(/pnpm install/);
  });
});
