/**
 * The app spec: validation with plain-English errors that name the file and the JSON path, loading relative to the
 * spec file, and the committed JSON Schema (packages/runtime/app.schema.json). Regenerate it with
 * `UPDATE_SCHEMA=1 pnpm vitest run packages/runtime/test/app-spec.test.ts`, then run `pnpm format`.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AppSpecSchema, appSpecJsonSchema, loadAppSpec, parseAppSpec } from '../src/index.ts';
import { FIXTURES } from './app-fixture.ts';

const SCHEMA_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'app.schema.json');

const minimal = (over: Record<string, unknown> = {}) => ({
  specVersion: 1,
  app: { id: 'orders', version: '1.0.0', title: 'Orders', description: 'Test.' },
  targets: { erp: { dir: '../generated/erp' } },
  ...over,
});

describe('app spec', () => {
  it('fills defaults: read-write profile, expose none, empty lists', () => {
    const spec = parseAppSpec(minimal());
    expect(spec.app.profile).toBe('read-write');
    expect(spec.targets.erp).toMatchObject({ expose: 'none', adapter: {} });
    expect(spec).toMatchObject({ policies: [], settings: {}, knownValues: [], tools: [] });
  });

  it('errors name the file and the JSON path of every problem', () => {
    expect(() =>
      parseAppSpec(
        minimal({
          app: { id: 'Orders!', version: 'one', title: 'O', description: 'D' },
          tools: [{ kind: 'query', name: 'x', title: 'X', description: 'X', steps: [] }],
        }),
        'apps/orders/app.json',
      ),
    ).toThrow(
      /apps\/orders\/app\.json is not a valid app spec\. Fix these entries and try again:\n {2}- app\.id: must be lower case[\s\S]*app\.version: must be a version such as 1\.0\.0[\s\S]*tools\[0\]\.name: must be a snake_case tool name/,
    );
  });

  it('checks references between tools, targets and settings', () => {
    const tools = [
      {
        kind: 'propose',
        name: 'orders_propose',
        title: 'P',
        description: 'P',
        input: [{ name: 'n', type: 'array', max: '$settings.missing' }],
        steps: [{ read: { target: 'nope', operation: 'x', as: 'y' } }],
        action: { target: 'erp', operation: 'w', params: {}, next: 'orders_missing_apply', kind: 'k' },
      },
      {
        kind: 'apply',
        name: 'orders_apply',
        title: 'A',
        description: 'A',
        target: 'erp',
        operation: 'w',
        accepts: ['other'],
      },
      { kind: 'apply', name: 'orders_apply', title: 'A', description: 'A', target: 'erp', operation: 'w' },
    ];
    let message = '';
    try {
      parseAppSpec(minimal({ tools, knownValues: ['ghost'] }));
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('knownValues[0]: names the unknown target "ghost"');
    expect(message).toContain('tools[0].input[0].items: an array field needs an item type');
    expect(message).toContain('tools[0].input[0].max: references the unknown setting $settings.missing');
    expect(message).toContain('tools[0].steps[0].read.target: names the unknown target "nope"');
    expect(message).toContain('tools[0].action.next: names "orders_missing_apply", which is not an apply tool');
    expect(message).toContain('tools[1].accepts[0]: accepts the evidence kind "other", which no propose tool');
    expect(message).toContain('tools[2].name: the tool name "orders_apply" is used twice');
  });

  it('an apply tool needs "accepts" when more than one tool can open an approval for its operation', () => {
    const propose = (name: string, kind?: string) => ({
      kind: 'propose',
      name,
      title: 'P',
      description: 'P',
      action: { target: 'erp', operation: 'erp_write', params: {}, ...(kind ? { kind } : {}) },
    });
    const apply = (accepts?: string[]) => ({
      kind: 'apply',
      name: 'orders_apply',
      title: 'A',
      description: 'A',
      target: 'erp',
      operation: 'erp_write',
      ...(accepts ? { accepts } : {}),
    });
    // One way to open an approval: accepts may be left out.
    expect(() => parseAppSpec(minimal({ tools: [propose('orders_propose_a'), apply()] }))).not.toThrow();
    // Two proposal tools, or a proposal tool next to the raw exposed write: accepts is required.
    expect(() =>
      parseAppSpec(minimal({ tools: [propose('orders_propose_a', 'a'), propose('orders_propose_b', 'b'), apply()] })),
    ).toThrow(
      /tools\[2\]\.accepts: orders_propose_a, orders_propose_b can all open an approval for erp_write; set "accepts"/,
    );
    expect(() =>
      parseAppSpec(
        minimal({
          targets: { erp: { dir: '../generated/erp', expose: ['erp_write'] } },
          tools: [propose('orders_propose_a', 'a'), apply()],
        }),
      ),
    ).toThrow(/orders_propose_a, erp_write can all open an approval for erp_write/);
    expect(() =>
      parseAppSpec(
        minimal({ tools: [propose('orders_propose_a', 'a'), propose('orders_propose_b', 'b'), apply(['a'])] }),
      ),
    ).not.toThrow();
  });

  it('app.approvalUrl must be a URL', () => {
    expect(
      parseAppSpec(minimal({ app: { ...minimal().app, approvalUrl: 'http://localhost:4748' } })).app.approvalUrl,
    ).toBe('http://localhost:4748');
    expect(() => parseAppSpec(minimal({ app: { ...minimal().app, approvalUrl: 'not a url' } }))).toThrow(
      /app\.approvalUrl/,
    );
  });

  it('a read-only spec refuses propose and apply tools', () => {
    expect(() =>
      parseAppSpec(
        minimal({
          app: { id: 'orders', version: '1.0.0', title: 'O', description: 'D', profile: 'read-only' },
          tools: [{ kind: 'apply', name: 'orders_apply', title: 'A', description: 'A', target: 'erp', operation: 'w' }],
        }),
      ),
    ).toThrow(/tools\[0\]\.kind: a read-only app cannot have apply tools; remove "orders_apply"/);
  });

  it('loadAppSpec resolves the file and refuses missing files and bad JSON with a hint', () => {
    const loaded = loadAppSpec(join(FIXTURES, 'stock-desk', 'app.json'));
    expect(loaded.dir).toBe(join(FIXTURES, 'stock-desk'));
    expect(loaded.spec.tools).toHaveLength(4);
    const dir = mkdtempSync(join(tmpdir(), 'app-spec-'));
    expect(() => loadAppSpec(join(dir, 'app.json'))).toThrow(/No app spec at .*bridge new app/);
    writeFileSync(join(dir, 'app.json'), '{ nope');
    expect(() => loadAppSpec(join(dir, 'app.json'))).toThrow(/is not valid JSON .*Fix the syntax/);
  });

  it('packages/runtime/app.schema.json is the JSON Schema of AppSpecSchema', () => {
    const current = appSpecJsonSchema();
    if (process.env.UPDATE_SCHEMA === '1') writeFileSync(SCHEMA_FILE, `${JSON.stringify(current, null, 2)}\n`);
    const committed = JSON.parse(readFileSync(SCHEMA_FILE, 'utf8')) as unknown;
    expect(committed, 'app.schema.json is out of date: run UPDATE_SCHEMA=1 on this test, then pnpm format').toEqual(
      current,
    );
  });

  it('the fixture specs validate', () => {
    for (const f of ['stock-desk', 'stock-viewer'])
      expect(AppSpecSchema.safeParse(JSON.parse(readFileSync(join(FIXTURES, f, 'app.json'), 'utf8'))).success).toBe(
        true,
      );
  });
});
