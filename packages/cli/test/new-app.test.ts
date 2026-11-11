import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import * as prettier from 'prettier';
import { AppSpecSchema, checkAppBoundary, loadAppSpec, referencedRules } from '@legacy-bridge/runtime';
import { describe, expect, it } from 'vitest';
import {
  APP_TEMPLATE_SPEC,
  TEMPLATE_FILES,
  TEMPLATE_HEADER,
  checkApp,
  formatJson,
  indexSha256,
  main,
  newApp,
  renderIndex,
  renderMain,
  renderStarterFiles,
  renderTemplateFiles,
  scaffoldApp,
  updateApp,
  type Io,
} from '../src/index.ts';

function capture(): Io & { text: () => string } {
  const lines: string[] = [];
  return { out: (l) => lines.push(l), err: (l) => lines.push(l), text: () => lines.join('\n') };
}

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const root = () => mkdtempSync(join(tmpdir(), 'bridge-new-app-'));
const read = (dir: string, rel: string) => readFileSync(join(dir, rel), 'utf8');
const ALL_FILES = [
  'README.md',
  'app.json',
  'package.json',
  'policies/parcel-desk.cedar',
  'src/index.ts',
  'src/main.ts',
  'src/rules.ts',
  'test/app.test.ts',
  'test/package.test.ts',
];
const PRETTIER = { singleQuote: true, printWidth: 120, trailingComma: 'all' } as const;

describe('bridge new app', () => {
  it('writes a minimal app from the spec template that uses public package APIs only and starts with default deny', () => {
    const r = root();
    const written = newApp(r, 'ledger-app');
    const dir = join(r, 'apps', 'ledger-app');
    expect(written.sort()).toEqual(
      [
        'README.md',
        'app.json',
        'package.json',
        'policies/ledger-app.cedar',
        'src/index.ts',
        'src/main.ts',
        'src/rules.ts',
        'test/app.test.ts',
        'test/package.test.ts',
      ].sort(),
    );
    const pkg = JSON.parse(read(dir, 'package.json')) as Record<string, unknown>;
    expect(pkg.name).toBe('@legacy-bridge/ledger-app');
    // A fresh app starts over stdio without any code beyond app.json and src/rules.ts.
    expect(pkg.scripts).toEqual({ start: 'tsx src/main.ts' });
    expect(read(dir, 'src/main.ts')).toBe(renderMain());
    expect(renderMain()).toMatch(/serveStdio\(\(\) => factory\(\{ principal: \{ id: principal, groups \} \}\)\)/);
    expect(pkg.dependencies).toMatchObject({
      '@legacy-bridge/runtime': 'workspace:*',
      '@legacy-bridge/adapters': 'workspace:*',
    });

    const { spec } = loadAppSpec(join(dir, 'app.json'));
    expect(spec.app).toMatchObject({ id: 'ledger-app', title: 'Ledger app', version: '0.1.0' });
    expect(spec.policies).toEqual(['policies/ledger-app.cedar']);
    // The example's tool names move to the new app's prefix; relative paths mean the root's generated folder.
    expect(spec.tools.map((t) => t.name)).toContain('ledger_app_track_shipment');
    expect(spec.targets.parcels!.dir).toBe('../../generated/parcel-tracking');

    const src = read(dir, 'src/index.ts');
    const imports = [...src.matchAll(/from '([^']+)'/g), ...src.matchAll(/^import '([^']+)'/gm)].map((m) => m[1]!);
    for (const i of imports)
      expect(i, 'no deep imports into packages').toMatch(/^(node:|@legacy-bridge\/[a-z-]+$|\.\/)/);

    const policy = read(dir, 'policies/ledger-app.cedar');
    expect(policy.replace(/\/\/.*$/gm, '')).not.toMatch(/\bpermit\s*\(/);
    expect(read(dir, 'README.md')).toContain('docs/skeleton.md');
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
    expect(io.text()).toMatch(/Exit codes: 0 .* 1 .* 2 usage error/);
    const io2 = capture();
    expect(await main(['new', 'app', 'taken', '--root', r], io2)).toBe(1);
    expect(io2.text()).toMatch(/already exists/);
    const io3 = capture();
    expect(await main(['new', 'app', 'service-desk', '--root', r], io3)).toBe(0);
    expect(io3.text()).toMatch(/pnpm install/);
  });

  it('usage errors exit 2', async () => {
    for (const args of [
      ['service-desk', '--profile', 'admin'],
      ['service-desk', '--frobnicate'],
      ['service-desk', '--spec'],
      ['--check', 'service-desk', '--spec', APP_TEMPLATE_SPEC],
      ['--check', '--update', 'service-desk'],
      ['one-app', 'two-app'],
    ]) {
      const io = capture();
      expect(await main(['new', 'app', ...args], io), args.join(' ')).toBe(2);
      expect(io.text()).toMatch(/Usage:/);
    }
    const help = capture();
    expect(await main(['new', 'app', '--help'], help)).toBe(0);
    expect(help.text()).toMatch(/--check/);
  });

  it('--spec: refuses a spec whose app id differs from the name, succeeds when it matches', async () => {
    const r = root();
    const io = capture();
    expect(await main(['new', 'app', 'demo-x', '--spec', APP_TEMPLATE_SPEC, '--root', r], io)).toBe(1);
    expect(io.text()).toMatch(/describes the app "parcel-desk", but you asked for "demo-x"/);
    expect(existsSync(join(r, 'apps', 'demo-x'))).toBe(false);

    const ok = capture();
    expect(await main(['new', 'app', 'parcel-desk', '--spec', APP_TEMPLATE_SPEC, '--root', r], ok)).toBe(0);
    const dir = join(r, 'apps', 'parcel-desk');
    for (const f of ALL_FILES) expect(existsSync(join(dir, f)), f).toBe(true);
    // Relative paths of the copied spec still mean the same files.
    const { spec } = loadAppSpec(join(dir, 'app.json'));
    expect(existsSync(join(dir, spec.targets.parcels!.dir, 'ir.json'))).toBe(true);
    expect(existsSync(join(dir, (JSON.parse(read(dir, 'app.json')) as { $schema: string }).$schema))).toBe(true);
    // One throwing stub per rule the spec names.
    const rules = read(dir, 'src/rules.ts');
    for (const name of referencedRules(spec)) {
      expect(rules).toContain(`${name}: () => {`);
      expect(rules).toContain(`Rule ${name} is not implemented yet.`);
    }
    // The policy examples name the IR system of the target.
    expect(read(dir, 'policies/parcel-desk.cedar')).toContain('System::"parcel-tracking"');
  });

  it('refuses an invalid spec with the JSON path of the problem and writes nothing', () => {
    const r = root();
    const bad = join(r, 'bad.json');
    const raw = JSON.parse(readFileSync(APP_TEMPLATE_SPEC, 'utf8')) as { app: { id: string }; tools: unknown[] };
    raw.app.id = 'bad-app';
    raw.tools.push({ kind: 'query', name: 'X', title: 't', description: 'd', steps: [] });
    writeFileSync(bad, JSON.stringify(raw));
    expect(() => newApp(r, 'bad-app', { spec: bad })).toThrow(/not a valid app spec[\s\S]*tools\[4\]/);
    expect(existsSync(join(r, 'apps', 'bad-app'))).toBe(false);
  });

  it('--profile read-only writes that profile and leaves out propose and apply tools', async () => {
    const r = root();
    const io = capture();
    expect(
      await main(['new', 'app', 'parcel-desk', '--spec', APP_TEMPLATE_SPEC, '--profile', 'read-only', '--root', r], io),
    ).toBe(0);
    expect(io.text()).toMatch(/left out the write tools parcel_desk_propose_redelivery, parcel_desk_apply_redelivery/);
    const dir = join(r, 'apps', 'parcel-desk');
    const { spec } = loadAppSpec(join(dir, 'app.json'));
    expect(spec.app.profile).toBe('read-only');
    expect(spec.tools.map((t) => t.kind).sort()).toEqual(['operation', 'query']);
    expect(read(dir, 'src/rules.ts')).toContain('defineRules({})');
    expect(read(dir, 'policies/parcel-desk.cedar')).toContain('app-read-only-parcel-desk');
    expect(read(dir, 'policies/parcel-desk.cedar')).not.toContain('Action::"write"');
  });

  it('--check exits 0 for a fresh app and 1 naming an edited template-owned file; --update restores it', async () => {
    const r = root();
    newApp(r, 'parcel-desk', { spec: APP_TEMPLATE_SPEC });
    const dir = join(r, 'apps', 'parcel-desk');
    const io = capture();
    expect(await main(['new', 'app', '--check', 'parcel-desk', '--root', r], io)).toBe(0);
    expect(io.text()).toMatch(/template-owned files match/);

    // Starter files belong to the app: editing them is no difference.
    appendFileSync(join(dir, 'src/rules.ts'), '// my change\n');
    appendFileSync(join(dir, 'app.json'), '\n');
    expect(checkApp(r, 'parcel-desk').differing).toEqual([]);

    appendFileSync(join(dir, 'src/index.ts'), 'export const sneaky = 1;\n');
    const io2 = capture();
    expect(await main(['new', 'app', '--check', 'parcel-desk', '--root', r], io2)).toBe(1);
    expect(io2.text()).toMatch(/src\/index\.ts: move your change into app\.json or src\/rules\.ts/);
    expect(io2.text()).not.toMatch(/test\/package\.test\.ts/);

    const io3 = capture();
    expect(await main(['new', 'app', '--update', 'parcel-desk', '--root', r], io3)).toBe(0);
    expect(read(dir, 'src/rules.ts')).toContain('// my change');
    expect(checkApp(r, 'parcel-desk').differing).toEqual([]);

    const io4 = capture();
    expect(await main(['new', 'app', '--check', 'nothing-here', '--root', r], io4)).toBe(1);
    expect(io4.text()).toMatch(/apps\/nothing-here does not exist/);
  });

  it('--update re-renders the template-owned files and only adds missing starter files', () => {
    const r = root();
    newApp(r, 'parcel-desk', { spec: APP_TEMPLATE_SPEC });
    const dir = join(r, 'apps', 'parcel-desk');
    writeFileSync(join(dir, 'README.md'), '# mine\n');
    writeFileSync(join(dir, 'test/package.test.ts'), '// gone\n');
    const out = updateApp(r, 'parcel-desk');
    expect(out.written.sort()).toEqual([...TEMPLATE_FILES].sort());
    expect(out.added).toEqual([]);
    expect(read(dir, 'README.md')).toBe('# mine\n');
    expect(read(dir, 'test/package.test.ts')).toContain(TEMPLATE_HEADER);
  });
});

describe('the app template', () => {
  it('the spec template example and the starter validate with AppSpecSchema', () => {
    expect(existsSync(join(REPO, '.kiro/specs/app-template/requirements.md'))).toBe(true);
    const example = JSON.parse(readFileSync(APP_TEMPLATE_SPEC, 'utf8')) as unknown;
    const r = AppSpecSchema.safeParse(example);
    expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
    // Every kind of tool is shown, so the example teaches the whole spec.
    expect(new Set(r.data!.tools.map((t) => t.kind))).toEqual(new Set(['operation', 'query', 'propose', 'apply']));
  });

  it('renders deterministically: template-owned files depend on the app id only', () => {
    const { spec } = loadAppSpec(APP_TEMPLATE_SPEC);
    expect(renderTemplateFiles(spec)).toEqual(renderTemplateFiles(structuredClone(spec)));
    const other = { ...spec, app: { ...spec.app, title: 'Other', version: '9.9.9' }, tools: [] };
    expect(renderTemplateFiles(other)).toEqual(renderTemplateFiles(spec));
    expect(renderTemplateFiles(spec)['src/index.ts']).toBe(renderIndex());
    expect(renderIndex().split('\n')[1]).toBe(` * ${TEMPLATE_HEADER}`);
    for (const f of Object.values(renderTemplateFiles(spec))) expect(f.endsWith('\n')).toBe(true);
  });

  it('every rendered file is already in prettier format (pnpm format:check passes on a fresh app)', async () => {
    const raw = JSON.parse(readFileSync(APP_TEMPLATE_SPEC, 'utf8')) as unknown;
    const { spec } = loadAppSpec(APP_TEMPLATE_SPEC);
    const files = { ...renderStarterFiles(raw), ...renderTemplateFiles(spec) };
    for (const [rel, text] of Object.entries(files)) {
      if (rel.endsWith('.cedar')) continue;
      const formatted = await prettier.format(text, { ...PRETTIER, filepath: join(REPO, 'apps/parcel-desk', rel) });
      expect(text, rel).toBe(formatted);
    }
    expect(readFileSync(APP_TEMPLATE_SPEC, 'utf8')).toBe(formatJson(raw));
  });

  it('formatJson lays out any JSON value exactly like prettier', async () => {
    const key = fc.oneof(fc.constantFrom('id', 'name', 'params', 'x'), fc.string({ maxLength: 12 }));
    const leaf = fc.oneof(
      fc.string({ maxLength: 40 }),
      fc.integer({ min: -1_000_000, max: 1_000_000 }),
      fc.boolean(),
      fc.constant(null),
    );
    const json = fc.letrec((tie) => ({
      value: fc.oneof({ depthSize: 'small' }, leaf, tie('array'), tie('object')),
      array: fc.array(tie('value'), { maxLength: 30 }),
      object: fc.dictionary(key, tie('value'), { maxKeys: 6 }),
    })).value;
    await fc.assert(
      fc.asyncProperty(json, async (v) => {
        const text = formatJson(v);
        expect(text).toBe(await prettier.format(text, { ...PRETTIER, parser: 'json' }));
        expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(v)));
      }),
      { numRuns: 300 },
    );
  });

  it('the rendered architecture test runs checkAppBoundary with the hash of the rendered src/index.ts', () => {
    const { spec } = loadAppSpec(APP_TEMPLATE_SPEC);
    const test = renderTemplateFiles(spec)['test/package.test.ts'];
    expect(test).toContain(`const INDEX_SHA256 = '${indexSha256()}';`);
    expect(test).toContain('expect(checkAppBoundary(APP_DIR, { indexSha256: INDEX_SHA256 })).toEqual([]);');
  });

  it('the architecture check passes on a fresh app and fails on deep imports, hand-registered tools and edits', () => {
    const fresh = () => scaffoldApp(root(), 'parcel-desk', { spec: APP_TEMPLATE_SPEC }).dir;
    const opts = { indexSha256: indexSha256() };
    expect(checkAppBoundary(fresh(), opts)).toEqual([]);

    const cases: Array<[string, (dir: string) => void, RegExp]> = [
      [
        'deep path',
        (d) => appendFileSync(join(d, 'src/rules.ts'), "import { x } from '@legacy-bridge/runtime/src/app/spec.ts';\n"),
        /src\/rules\.ts imports the deep path @legacy-bridge\/runtime\/src\/app\/spec\.ts/,
      ],
      [
        'path outside the app',
        (d) => appendFileSync(join(d, 'test/app.test.ts'), "import '../../../packages/runtime/src/index.ts';\n"),
        /test\/app\.test\.ts imports \.\.\/\.\.\/\.\.\/packages.*outside the app folder/,
      ],
      [
        'registerTool',
        (d) => writeFileSync(join(d, 'src/extra.ts'), 'export const f = (server: any) => server.registerTool("x");\n'),
        /src\/extra\.ts registers an MCP tool by hand/,
      ],
      [
        'own MCP server',
        (d) => writeFileSync(join(d, 'src/extra.ts'), 'export const s = () => new McpServer({});\n'),
        /builds its own MCP server/,
      ],
      [
        'direct adapter call',
        (d) => writeFileSync(join(d, 'src/extra.ts'), 'export const f = (a: any) => a.invoke({}, {});\n'),
        /calls an adapter directly/,
      ],
      [
        'adapter construction',
        (d) => writeFileSync(join(d, 'src/extra.ts'), 'export const f = () => new SoapAdapter({});\n'),
        /constructs an adapter/,
      ],
      [
        'gatekeeper',
        (d) => writeFileSync(join(d, 'src/extra.ts'), 'export const f = (env: any) => env.gatekeeper.execute();\n'),
        /calls the Gatekeeper directly/,
      ],
      [
        'SDK v1',
        (d) => writeFileSync(join(d, 'src/extra.ts'), "import '@modelcontextprotocol/sdk/server/mcp.js';\n"),
        /MCP SDK v1/,
      ],
      ['edited entry point', (d) => appendFileSync(join(d, 'src/index.ts'), '// edit\n'), /src\/index\.ts differs/],
      [
        'pinned skeleton dependency',
        (d) => {
          const pkg = JSON.parse(read(d, 'package.json')) as { dependencies: Record<string, string> };
          pkg.dependencies['@legacy-bridge/runtime'] = '0.1.0';
          writeFileSync(join(d, 'package.json'), JSON.stringify(pkg));
        },
        /dependencies\.@legacy-bridge\/runtime must be "workspace:\*"/,
      ],
      [
        'not private',
        (d) => {
          const pkg = JSON.parse(read(d, 'package.json')) as Record<string, unknown>;
          writeFileSync(join(d, 'package.json'), JSON.stringify({ ...pkg, private: false }));
        },
        /private workspace package/,
      ],
    ];
    for (const [what, mutate, problem] of cases) {
      const dir = fresh();
      mutate(dir);
      const problems = checkAppBoundary(dir, opts);
      expect(problems.join('\n'), what).toMatch(problem);
    }
    // Test files may construct adapters and mocks; only src/ is the app.
    const dir = fresh();
    writeFileSync(join(dir, 'test/extra.test.ts'), 'export const f = (a: any) => a.invoke({}, {});\n');
    expect(checkAppBoundary(dir, opts)).toEqual([]);
  });
});
