/**
 * TEST-12 no bypass: outside the central execution gateway nothing calls an adapter's invoke()/dryRun() or builds a
 * target object (the `{ invoke, dryRun }` shape that Gatekeeper.execute runs). The gateway is makeTarget() in
 * packages/runtime/src/server.ts, whose targets only ever go to Gatekeeper.execute, and the Gatekeeper itself.
 * Covers every TypeScript file in packages/, apps/, mocks/, scripts/ and generated/. The check is textual (comments
 * count), so a new exception has to be added to ALLOWED with a reason.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const SCOPE = ['packages', 'apps', 'mocks', 'scripts', 'generated'];

/** A direct call of invoke/dryRun on any object (adapter, transport or target). */
const DIRECT_CALL = /\.(invoke|dryRun)\s*!?\s*\(|\[\s*['"](invoke|dryRun)['"]\s*\]\s*!?\s*\(/;
/** An object literal that defines invoke/dryRun as a property: a target for Gatekeeper.execute. */
const TARGET_LITERAL = /\b(invoke|dryRun)\s*:\s*(async\b|function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/;

/**
 * Where calling an adapter or building a target is the job, with the reason. `prefix` entries cover a folder,
 * `file` entries one file (and must still contain a hit, so stale entries are noticed).
 */
const ALLOWED: ReadonlyArray<{ prefix?: string; file?: string; why: string }> = [
  { prefix: 'packages/adapter-', why: 'an adapter package implements and unit-tests its own invoke()/dryRun()' },
  {
    file: 'packages/runtime/src/server.ts',
    why: 'makeTarget() is the gateway: its targets are handed to Gatekeeper.execute only (checked below)',
  },
  {
    file: 'packages/gatekeeper/src/gatekeeper.ts',
    why: 'the Gatekeeper runs the target after the Cedar decision, approval and the intent entry',
  },
  { prefix: 'packages/gatekeeper/test/', why: 'Gatekeeper tests hand it fake targets' },
  { prefix: 'packages/runtime/test/', why: 'runtime tests build fake adapters and targets (this file holds fixtures)' },
  {
    file: 'packages/generator/src/templates.ts',
    why: 'template of the generated contract tests, which run only against the mock named in contract.mock',
  },
  { prefix: 'generated/', why: 'generated contract tests (tests/contract.test.ts) call the adapter against a mock' },
  {
    file: 'packages/cli/test/generate-serve.e2e.test.ts',
    why: 'sanity read of the generated adapter against the in-process SAP mock',
  },
  {
    file: 'packages/cli/test/new-app.test.ts',
    why: 'fixture strings proving that the app boundary check rejects .invoke( in app code',
  },
  { file: 'mocks/payee-check/test/mock.test.ts', why: 'the SOAP adapter against its own mock' },
  {
    file: 'packages/runtime/src/app/engine.ts',
    why: 'app rule steps run as a read target on the app system, passed straight to Gatekeeper.execute (no adapter)',
  },
  {
    file: 'packages/cli/src/gate.ts',
    why: '`bridge gate` simulation: an in-memory demo target (no legacy system) run through Gatekeeper.execute',
  },
  { prefix: 'packages/web/test/', why: 'approval-screen tests hand the Gatekeeper recording fake targets' },
  { file: 'packages/web/e2e/serve.ts', why: 'Playwright fixture server with a fake target behind the Gatekeeper' },
];

interface Bypass {
  file: string;
  line: number;
  kind: 'direct call' | 'target object';
  text: string;
}

const allowed = (path: string) => ALLOWED.some((a) => (a.prefix ? path.startsWith(a.prefix) : a.file === path));

/** Every direct invoke/dryRun call or target literal in the given files that no ALLOWED entry covers. */
function findBypasses(files: ReadonlyArray<{ path: string; text: string }>, all = false): Bypass[] {
  const out: Bypass[] = [];
  for (const f of files) {
    if (!all && allowed(f.path)) continue;
    f.text.split(/\r?\n/).forEach((l, i) => {
      const kind = DIRECT_CALL.test(l) ? 'direct call' : TARGET_LITERAL.test(l) ? 'target object' : undefined;
      if (kind) out.push({ file: f.path, line: i + 1, kind, text: l.trim() });
    });
  }
  return out;
}

function sourceFiles(): Array<{ path: string; text: string }> {
  const out: Array<{ path: string; text: string }> = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir)) {
      if (e === 'node_modules' || e === 'dist' || e.startsWith('.')) continue;
      const full = join(dir, e);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx|mts|cts|js|mjs)$/.test(e))
        out.push({ path: relative(root, full).split('\\').join('/'), text: readFileSync(full, 'utf8') });
    }
  };
  for (const s of SCOPE) walk(join(root, s));
  return out;
}

describe('TEST-12 no bypass of the Gatekeeper', () => {
  const files = sourceFiles();

  it('scans the whole repository', () => {
    const dirs = new Set(files.map((f) => f.path.split('/')[0]));
    expect([...dirs].sort()).toEqual([...SCOPE].sort());
    expect(files.some((f) => f.path.startsWith('apps/procurement/src/'))).toBe(true);
    expect(files.some((f) => f.path.startsWith('apps/payroll/src/'))).toBe(true);
  });

  it('no file outside the allow-list calls invoke()/dryRun() or builds a target', () => {
    expect(findBypasses(files).map((b) => `${b.file}:${b.line} ${b.kind}: ${b.text}`)).toEqual([]);
  });

  it('every single-file allow-list entry still has a hit (no stale exceptions)', () => {
    const hits = new Set(findBypasses(files, true).map((b) => b.file));
    for (const a of ALLOWED.filter((x) => x.file)) expect(hits.has(a.file!), a.file).toBe(true);
  });

  it('in the runtime, every hit sits inside makeTarget()', () => {
    const code = readFileSync(join(root, 'packages/runtime/src/server.ts'), 'utf8');
    const start = code.indexOf('function makeTarget');
    const end = code.indexOf('// end makeTarget');
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const before = code.slice(0, start).split('\n').length;
    const after = code.slice(0, end).split('\n').length;
    const hits = findBypasses([{ path: 'x', text: code }]);
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(h.line > before && h.line < after, `server.ts:${h.line} ${h.text}`).toBe(true);
    // makeTarget's only caller passes its result straight to the Gatekeeper as the second argument of execute().
    const calls = [...code.matchAll(/makeTarget\(/g)].length - 1;
    expect(calls).toBe(1);
    expect(code).toMatch(/gatekeeper\.execute\(\s*\{[^]*?\n {6}\},\s*makeTarget\(/);
  });

  it('every other allowed target object in source code is handed to Gatekeeper.execute', () => {
    for (const a of ALLOWED.filter(
      (x) => x.file && !x.file.includes('/test/') && x.file !== 'packages/runtime/src/server.ts',
    )) {
      const text = readFileSync(join(root, a.file!), 'utf8');
      const targets = findBypasses([{ path: a.file!, text }], true).filter((b) => b.kind === 'target object');
      if (targets.length) expect(text, a.file).toMatch(/\b(gatekeeper|gate)\.execute\(/);
    }
  });

  it('fails on a fixture that calls an adapter or builds a target outside the gateway', () => {
    const fixture = [
      { path: 'apps/demo/src/rules.ts', text: 'export const f = async (adapter, op) => adapter.invoke(op, {}, ctx);' },
      { path: 'scripts/sneaky.ts', text: "const r = await adapter['dryRun'](op, params);" },
      { path: 'packages/web/src/x.ts', text: 'run({ invoke: async (p) => send(p) });' },
      { path: 'mocks/m/src/y.ts', text: 'const t = { dryRun: (p) => ok(p) };' },
      { path: 'packages/adapter-odata/src/z.ts', text: 'await this.dryRun(op, p);' },
    ];
    expect(findBypasses(fixture).map((b) => `${b.file} ${b.kind}`)).toEqual([
      'apps/demo/src/rules.ts direct call',
      'scripts/sneaky.ts direct call',
      'packages/web/src/x.ts target object',
      'mocks/m/src/y.ts target object',
    ]);
  });
});
