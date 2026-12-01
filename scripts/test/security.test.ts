import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatReport, runSecurityScan, scanLockfile, scanSource, type Advisory } from '../security-lib.ts';

// Fixture code is assembled from pieces so this file never contains the patterns it tests for.
const EVAL = 'ev' + 'al';
const SDK = '@modelcontextprotocol/' + 'sdk';
const TLS_OFF = 'rejectUnauthorized' + ': false';
const TLS_ENV = 'NODE_TLS_REJECT_' + 'UNAUTHORIZED';
const RANDOM = 'Math.' + 'random()';
const NEW_FUNCTION = 'new ' + 'Function';
const CP = 'child' + '_process';
const SHELL_ON = 'shell' + ': true';

const rules = (path: string, text: string) => scanSource(path, text).map((f) => f.rule);

describe('security scan – source rules', () => {
  it('passes clean code', () => {
    const code = [
      "import { execFileSync } from 'node:child_process';",
      "import { randomBytes } from 'node:crypto';",
      "const url = 'http://localhost:4710/sap';",
      "const ns = 'http://schemas.xmlsoap.org/soap/envelope/';",
      "const id = randomBytes(8).toString('hex');",
      "const m = /a/.exec('a');",
      "execFileSync('git', ['status']);",
    ].join('\n');
    expect(scanSource('packages/x/src/a.ts', code)).toEqual([]);
  });

  it('finds eval and new Function with the line number', () => {
    const f = scanSource(
      'packages/x/src/a.ts',
      `const a = 1;\nconst b = ${EVAL}('1+1');\nconst c = ${NEW_FUNCTION}('return 1');`,
    );
    expect(f.map((x) => [x.rule, x.line])).toEqual([
      ['dynamic-code', 2],
      ['dynamic-code', 3],
    ]);
  });

  it('finds shell exec from child_process but not execFile', () => {
    expect(rules('scripts/a.ts', `import { exec } from 'node:${CP}';`)).toEqual(['shell-exec']);
    expect(rules('scripts/a.ts', `import { execSync, spawn } from '${CP}';`)).toEqual(['shell-exec']);
    expect(rules('scripts/a.ts', `import cp from 'node:${CP}';\ncp.exec${'Sync'}('ls');`)).toEqual(['shell-exec']);
    expect(rules('scripts/a.ts', `import { spawn } from 'node:${CP}';\nspawn('ls', [], { ${SHELL_ON} });`)).toEqual([
      'shell-exec',
    ]);
    expect(rules('scripts/a.ts', `import { execFile } from 'node:${CP}';`)).toEqual([]);
  });

  it('finds MCP SDK v1 imports', () => {
    expect(rules('apps/a/src/x.ts', `import { McpServer } from '${SDK}/server/mcp.js';`)).toEqual(['mcp-sdk-v1']);
    expect(rules('apps/a/src/x.ts', `import '${SDK}';`)).toEqual(['mcp-sdk-v1']);
    expect(rules('apps/a/src/x.ts', `const m = await import('${SDK}/client');`)).toEqual(['mcp-sdk-v1']);
    expect(rules('apps/a/src/x.ts', `import { McpServer } from '@modelcontextprotocol/server';`)).toEqual([]);
  });

  it('finds plain-http targets outside localhost in non-test sources only', () => {
    expect(rules('packages/a/src/x.ts', "const u = 'http://sap.example.com:8000/x';")).toEqual([]);
    expect(rules('packages/a/src/x.ts', "const u = 'http://sap.corp.internal:8000/x';")).toEqual(['plain-http']);
    expect(rules('generated/a/bridge.config.json', '{"baseUrl": "http://10.0.0.5:50000"}')).toEqual(['plain-http']);
    expect(rules('packages/a/test/x.test.ts', "const u = 'http://sap.corp.internal/x';")).toEqual([]);
    expect(rules('packages/a/src/x.ts', "const u = 'http://127.0.0.1:1/x', v = 'http://[::1]:2/';")).toEqual([]);
    expect(rules('packages/a/src/x.ts', "const msg = 'must start with http:// or https://';")).toEqual([]);
  });

  it('finds disabled TLS verification everywhere', () => {
    expect(rules('packages/a/src/x.ts', `const agent = { ${TLS_OFF} };`)).toEqual(['tls-disabled']);
    expect(rules('scripts/x.ts', `process.env.${TLS_ENV} = '0';`)).toEqual(['tls-disabled']);
    expect(rules('.github/workflows/ci.yml', `env:\n  ${TLS_ENV}: 0`)).toEqual(['tls-disabled']);
  });

  it('finds Math.random in package sources but not in tests or apps', () => {
    expect(rules('packages/gatekeeper/src/x.ts', `const id = ${RANDOM};`)).toEqual(['weak-random']);
    expect(rules('packages/gatekeeper/test/x.test.ts', `const id = ${RANDOM};`)).toEqual([]);
  });

  it('ignores files that are not code or configuration', () => {
    expect(scanSource('docs/a.md', `${EVAL}('x') ${TLS_OFF}`)).toEqual([]);
  });
});

const LOCK_OK = `lockfileVersion: '9.0'

importers:

  .:
    devDependencies:
      '@legacy-bridge/runtime':
        specifier: workspace:*
        version: link:packages/runtime
      tsx:
        specifier: ^4.23.15
        version: 4.23.15

  apps/one:
    dependencies:
      '@legacy-bridge/runtime':
        specifier: workspace:*
        version: link:../../packages/runtime

packages:

  '@scope/a@1.0.0':
    resolution: {integrity: sha512-AAAA}

  tsx@4.23.15:
    resolution: {integrity: sha512-BBBB}
    engines: {node: '>=18'}

snapshots:

  tsx@4.23.15:
    dependencies:
      '@scope/a': 1.0.0
`;

describe('security scan – lockfile rules', () => {
  it('passes a lockfile with integrity hashes and workspace links', () => {
    expect(scanLockfile(LOCK_OK, [])).toEqual([]);
  });

  it('finds a package without an integrity hash', () => {
    const lock = LOCK_OK.replace('{integrity: sha512-AAAA}', '{tarball: https://example.com/a.tgz}');
    const f = scanLockfile(lock, []);
    expect(f.map((x) => x.rule)).toEqual(['lock-integrity', 'lock-source']);
    expect(f[0]).toMatchObject({ file: 'pnpm-lock.yaml', line: 23 });
  });

  it('finds git, tarball and file: dependencies', () => {
    const git = LOCK_OK.replace('version: 4.23.15\n', 'version: git+https://github.com/x/y.git\n');
    expect(scanLockfile(git, []).map((x) => x.rule)).toContain('lock-source');
    const file = LOCK_OK.replace('specifier: ^4.23.15', 'specifier: file:../tsx');
    expect(scanLockfile(file, []).map((x) => x.rule)).toEqual(['lock-source']);
    const repo = LOCK_OK.replace('{integrity: sha512-BBBB}', '{commit: abc, repo: https://github.com/x/y, type: git}');
    expect(scanLockfile(repo, []).map((x) => x.rule)).toEqual(['lock-integrity', 'lock-source']);
  });

  it('finds workspace links that leave the repository', () => {
    const lock = LOCK_OK.replace('link:../../packages/runtime', 'link:../../../elsewhere');
    expect(scanLockfile(lock, []).map((x) => x.rule)).toEqual(['lock-link']);
  });

  it('matches the advisory deny-list against installed versions', () => {
    const advisories: Advisory[] = [
      { id: 'LB-TEST-1', package: '@scope/a', versions: ['1.0.0'], summary: 'invented advisory for the test' },
      { id: 'LB-TEST-2', package: 'tsx', versions: ['1.0.0'], summary: 'other version, no hit' },
    ];
    const f = scanLockfile(LOCK_OK, advisories);
    expect(f).toEqual([expect.objectContaining({ rule: 'advisory', line: 22 })]);
    expect(f[0]!.message).toContain('LB-TEST-1');
  });
});

describe('security scan – repository run and report', () => {
  function scratch(files: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), 'security-'));
    for (const [rel, content] of Object.entries(files)) {
      mkdirSync(join(dir, rel, '..'), { recursive: true });
      writeFileSync(join(dir, rel), content);
    }
    return dir;
  }

  it('passes a clean scratch repository', () => {
    const dir = scratch({ 'packages/a/src/x.ts': 'export const a = 1;\n', 'pnpm-lock.yaml': LOCK_OK });
    expect(runSecurityScan(dir).findings).toEqual([]);
  });

  it('reports findings as file:line with a hint, and an unreadable advisory list', () => {
    const dir = scratch({
      'packages/a/src/x.ts': `export const a = 1;\nexport const b = ${EVAL}('2');\n`,
      'pnpm-lock.yaml': LOCK_OK,
      'scripts/security-advisories.json': '{ not json',
    });
    const r = runSecurityScan(dir);
    expect(r.findings.map((f) => `${f.file}:${f.line} ${f.rule}`)).toEqual([
      'packages/a/src/x.ts:2 dynamic-code',
      'scripts/security-advisories.json:1 advisory',
    ]);
    expect(formatReport(r)).toMatch(/packages\/a\/src\/x\.ts:2 .*dynamic-code/);
  });

  it('scans only files tracked by git when the folder is a repository', () => {
    const dir = scratch({
      'packages/a/src/x.ts': 'export const a = 1;\n',
      'packages/a/src/untracked.ts': `${EVAL}('1');\n`,
    });
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['add', 'packages/a/src/x.ts'], { cwd: dir });
    expect(runSecurityScan(dir).findings).toEqual([]);
  });

  it('does not throw when the scan tree contains a dangling symlink', () => {
    const dir = scratch({ 'packages/a/src/x.ts': 'export const a = 1;\n', 'pnpm-lock.yaml': LOCK_OK });
    // Create a symlink pointing to a path that does not exist – simulates stale temp entries.
    symlinkSync(join(dir, 'nonexistent-target'), join(dir, 'packages', 'a', 'src', 'dangling.ts'));
    let result: ReturnType<typeof runSecurityScan> | undefined;
    expect(() => {
      result = runSecurityScan(dir);
    }).not.toThrow();
    // The clean source file is still scanned; the dangling symlink is silently skipped.
    expect(result?.findings).toEqual([]);
    expect(result?.scannedFiles).toBeGreaterThan(0);
  });

  it('is clean on this repository', () => {
    const r = runSecurityScan(join(import.meta.dirname, '../..'));
    expect(r.findings.map((f) => `${f.file}:${f.line} ${f.rule}: ${f.message}`)).toEqual([]);
    expect(r.scannedFiles).toBeGreaterThan(100);
  });
});
