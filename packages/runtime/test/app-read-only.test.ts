/**
 * Read-only profile (acceptance 3): a read-only app cannot write, not even with a write permit and an approval by a
 * different person. The template adds the Cedar forbid app-read-only-<app id>; the adapter's invoke is never reached
 * and every attempt leaves an intent and an outcome entry.
 */
import { join } from 'node:path';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createAppFromSpec,
  createAppServerFactory,
  createOperationRunner,
  loadTarget,
  parseAppSpec,
  readOnlyPolicy,
  readOnlyPolicyId,
  type App,
} from '../src/index.ts';
import { PolicyEngine } from '@legacy-bridge/gatekeeper';
import { FIXTURES, StockAdapter, alice, connect, text, tmpHome } from './app-fixture.ts';

const SPEC = join(FIXTURES, 'stock-viewer', 'app.json');
const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

async function setup(): Promise<{ app: App; stock: StockAdapter }> {
  const stock = new StockAdapter(loadTarget(join(FIXTURES, 'generated', 'stock')).ir);
  const app = await createAppFromSpec({ specFile: SPEC, home: tmpHome(), adapters: { stock } });
  return { app, stock };
}

const writeOp = (app: App) => app.targets.stock!.ir.operations.find((o) => o.toolName === 'stock_set_price')!;

describe('read-only profile', () => {
  it('the template policy type-checks against the Cedar schema and is loaded', async () => {
    const { app } = await setup();
    expect(readOnlyPolicyId(app.spec)).toBe('app-read-only-stock-viewer');
    expect(() => PolicyEngine.load({ appPolicies: [readOnlyPolicy(app.spec)] })).not.toThrow();
    expect(app.env.engine.policyIds()).toContain('app-read-only-stock-viewer');
  });

  it('registers no write tool: only reads and the declared read tool', async () => {
    const { app } = await setup();
    const client = await connect(app.factory, closers);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'bridge_approval_status',
      'bridge_whoami',
      'stock_get_item',
      'stock_list_items',
      'stock_viewer_read_item',
    ]);
    const r = await client.callTool({ name: 'stock_viewer_read_item', arguments: { sku: 'AB-100' } });
    expect(r.isError, text(r)).toBeFalsy();
  });

  it('a write with a permit and an approval by a different person is blocked and audited', async () => {
    const { app, stock } = await setup();
    const run = createOperationRunner({ ir: app.targets.stock!.ir, adapter: stock, env: app.env });
    const approval = app.env.approvals.create({
      correlationId: 'manual-1',
      system: 'stock',
      tool: 'stock_set_price',
      principal: 'alice',
      params: { sku: 'AB-100', price: 1 },
      sensitivity: {},
      requiresSecondApproval: false,
    });
    app.env.approvals.decide(approval.id, { approver: 'bob', verdict: 'approve' });
    const before = app.env.book.entries().length;

    const r = await run({
      op: writeOp(app),
      principal: alice.principal,
      client: 'test',
      params: { sku: 'AB-100', price: 1 },
      approvalId: approval.id,
    });
    expect(r.status).toBe('blocked');
    if (r.status === 'blocked') expect(r.policies).toContain('app-read-only-stock-viewer');
    expect(stock.invoked).toHaveLength(0);
    const entries = app.env.book.entries().slice(before);
    expect(entries.map((e) => e.kind)).toEqual(['intent', 'outcome']);
    expect(entries[0]!.correlationId).toBe(entries[1]!.correlationId);
    expect(entries[1]!.result).toMatchObject({ status: 'blocked' });

    // Without an approval neither an approval request nor an auto approval happens.
    const plain = await run({
      op: writeOp(app),
      principal: alice.principal,
      client: 'test',
      params: { sku: 'AB-100', price: 1 },
    });
    expect(plain.status).toBe('blocked');
    expect(app.env.approvals.list((a) => a.id !== approval.id)).toHaveLength(0);
    expect(stock.invoked).toHaveLength(0);
  });

  it('no generated write input or principal ever reaches the adapter', async () => {
    const { app, stock } = await setup();
    const run = createOperationRunner({ ir: app.targets.stock!.ir, adapter: stock, env: app.env });
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          sku: fc.string({ maxLength: 6 }),
          price: fc.double({ noNaN: true }),
          note: fc.option(fc.string({ maxLength: 10 }), { nil: undefined }),
        }),
        fc.constantFrom('alice', 'carol', 'dave'),
        fc.subarray(['clerks', 'admins', 'stock-viewer']),
        fc.boolean(),
        async (params, id, groups, approved) => {
          let approvalId: string | undefined;
          // A non-finite number (Infinity) cannot be recorded in the audit log (canonical JSON), so no approval can
          // be opened for it: the store refuses before it saves anything (fail-closed). Found by this property
          // (seed -2030002091, counterexample price Infinity with an approval); the run below must still refuse.
          const recordable = Object.values(params).every((v) => typeof v !== 'number' || Number.isFinite(v));
          if (approved && !recordable) {
            const before = app.env.approvals.list().length;
            expect(() =>
              app.env.approvals.create({
                correlationId: `pbt-${Math.random()}`,
                system: 'stock',
                tool: 'stock_set_price',
                principal: id,
                params,
                sensitivity: {},
                requiresSecondApproval: false,
              }),
            ).toThrow(/finite/);
            expect(app.env.approvals.list()).toHaveLength(before);
          } else if (approved) {
            const a = app.env.approvals.create({
              correlationId: `pbt-${Math.random()}`,
              system: 'stock',
              tool: 'stock_set_price',
              principal: id,
              params,
              sensitivity: {},
              requiresSecondApproval: false,
            });
            app.env.approvals.decide(a.id, { approver: 'bob', verdict: 'approve' });
            approvalId = a.id;
          }
          const r = await run({
            op: writeOp(app),
            principal: { id, groups },
            client: 'pbt',
            params: Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined)),
            ...(approvalId ? { approvalId } : {}),
          });
          expect(r.status).not.toBe('ok');
          expect(stock.invoked).toHaveLength(0);
        },
      ),
      { numRuns: 40 },
    );
  });

  it('serving a write is refused for a read-only app, also without createAppFromSpec', async () => {
    const { app, stock } = await setup();
    const spec = parseAppSpec({
      specVersion: 1,
      app: { id: 'stock-viewer', version: '1.0.0', title: 'T', description: 'D', profile: 'read-only' },
      targets: { stock: { dir: 'x', expose: ['stock_set_price'] } },
      tools: [
        {
          kind: 'operation',
          name: 'viewer_set',
          title: 'S',
          description: 'S',
          target: 'stock',
          operation: 'stock_set_price',
        },
      ],
    });
    expect(() =>
      createAppServerFactory({ spec, targets: { stock: { ir: app.targets.stock!.ir, adapter: stock } }, env: app.env }),
    ).toThrow(/exposes the write "stock_set_price"[\s\S]*serves the write "stock_set_price"/);
  });

  it('an environment without the read-only policy is refused', async () => {
    const { app: rw } = await (async () => {
      const stock = new StockAdapter(loadTarget(join(FIXTURES, 'generated', 'stock')).ir);
      return {
        app: await createAppFromSpec({
          specFile: join(FIXTURES, 'stock-desk', 'app.json'),
          home: tmpHome(),
          adapters: { stock },
          rules: (await import('./fixtures/stock-desk/rules.ts')).default,
        }),
      };
    })();
    const { app } = await setup();
    expect(() => createAppServerFactory({ spec: app.spec, targets: app.targets, env: rw.env })).toThrow(
      /lacks the policy app-read-only-stock-viewer/,
    );
  });
});
