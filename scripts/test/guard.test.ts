import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runGuard } from '../guard-lib.ts';

function scaffold(overrides: Record<string, string | null> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'guard-'));
  const files: Record<string, string | null> = {
    '.kiro/steering/product.md': '# product',
    '.gitignore': 'node_modules/\n',
    LICENSE: 'Apache License\nVersion 2.0, January 2004\n',
    'README.md': '# X\n\n## Testing instructions\n\nSee [docs](docs/a.md).\n',
    'docs/a.md': 'a',
    'apps/one/package.json': '{}',
    'apps/two/package.json': '{}',
    ...overrides,
  };
  for (const [rel, content] of Object.entries(files)) {
    if (content === null) continue;
    const full = join(dir, rel);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content);
  }
  return dir;
}

describe('submission guard', () => {
  it('passes on a compliant repository', () => {
    expect(runGuard(scaffold()).failures).toEqual([]);
  });

  it('fails when .kiro is ignored', () => {
    const r = runGuard(scaffold({ '.gitignore': 'node_modules/\n.kiro/\n' }));
    expect(r.failures.join()).toMatch(/\.kiro.*ignored/);
  });

  it('fails when .kiro is ignored via a nested pattern', () => {
    const r = runGuard(scaffold({ '.gitignore': '/.kiro/settings\n' }));
    expect(r.failures.join()).toMatch(/\.kiro.*ignored/);
  });

  it('fails when the .kiro directory is missing', () => {
    const r = runGuard(scaffold({ '.kiro/steering/product.md': null }));
    expect(r.failures.join()).toMatch(/\.kiro directory/);
  });

  it('fails without an Apache-2.0 LICENSE', () => {
    expect(runGuard(scaffold({ LICENSE: null })).failures.join()).toMatch(/LICENSE/);
    expect(runGuard(scaffold({ LICENSE: 'MIT License' })).failures.join()).toMatch(/Apache/);
  });

  it('requires two separate app folders', () => {
    const r = runGuard(scaffold({ 'apps/two/package.json': null }));
    expect(r.failures.join()).toMatch(/two app folders/);
  });

  it('requires testing instructions in the README', () => {
    const r = runGuard(scaffold({ 'README.md': '# X\n' }));
    expect(r.failures.join()).toMatch(/testing instructions/i);
  });

  it('detects broken relative README links', () => {
    const r = runGuard(scaffold({ 'docs/a.md': null }));
    expect(r.failures.join()).toMatch(/broken link.*docs\/a\.md/);
  });

  it('detects committed secrets', () => {
    const fakeKey = ['AKIA', 'ABCDEFGHIJKLMNOP'].join('');
    const r = runGuard(scaffold({ 'packages/x/config.ts': `const k = "${fakeKey}";` }));
    expect(r.failures.join()).toMatch(/secret/i);
  });

  it('detects private keys', () => {
    const pem = ['-----BEGIN', 'PRIVATE KEY-----'].join(' ');
    const r = runGuard(scaffold({ 'keys/k.pem': `${pem}\nabc\n` }));
    expect(r.failures.join()).toMatch(/secret/i);
  });

  it('rejects SAP logos and original SAP artefacts', () => {
    expect(runGuard(scaffold({ 'assets/sap-logo.png': 'x' })).failures.join()).toMatch(/logo/i);
    expect(runGuard(scaffold({ 'legacy/sap-original/API.edmx': 'x' })).failures.join()).toMatch(/SAP original/);
  });
});
