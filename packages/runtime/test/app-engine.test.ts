/**
 * The workflow engine end to end over MCP with a fixture spec (test/fixtures/stock-desk/app.json): query with
 * placeholders, propose -> approval by another person -> apply, auto approval under a Cedar permit, apply refusing
 * an approval of another kind, rule rejections in plain English, and the local Gatekeeper step on the app system.
 */
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppFromSpec, createAppServerFactory, defineRules, parseAppSpec, unusedRules } from '../src/index.ts';
import rules from './fixtures/stock-desk/rules.ts';
import { FIXTURES, StockAdapter, TODAY, alice, connect, structured, text, tmpHome } from './app-fixture.ts';
import { loadTarget } from '../src/index.ts';

const SPEC = join(FIXTURES, 'stock-desk', 'app.json');
const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

async function setup() {
  const stock = new StockAdapter(loadTarget(join(FIXTURES, 'generated', 'stock')).ir);
  const app = await createAppFromSpec({
    specFile: SPEC,
    rules,
    home: tmpHome(),
    approvalBaseUrl: 'http://localhost:4747',
    today: () => TODAY,
    adapters: { stock },
  });
  return { app, stock };
}

interface Pending {
  status: string;
  approvalId: string;
  approvalUrl: string;
  requiresSecondApproval?: boolean;
  dryRun?: string;
  checks: Array<{ id: string; status: string }>;
  sku?: string;
}

describe('app kit engine – tools from the spec', () => {
  it('serves the exposed reads and the declared tools, never the raw write', async () => {
    const { app } = await setup();
    const client = await connect(app.factory, closers);
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      'bridge_approval_status',
      'bridge_whoami',
      'stock_desk_apply_price',
      'stock_desk_find_item',
      'stock_desk_propose_price',
      'stock_desk_read_item',
      'stock_get_item',
      'stock_list_items',
    ]);
    const find = tools.find((t) => t.name === 'stock_desk_find_item')!;
    expect(find.description).toContain('at most 5');
    expect(find.description).toContain('placeholders');
    expect(find.annotations).toMatchObject({ readOnlyHint: true });
    expect(Object.keys((find.inputSchema as { properties: object }).properties)).toEqual(['query', 'bridge_intent']);
    expect(tools.find((t) => t.name === 'stock_desk_apply_price')!.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
    });
  });

  it('a query runs as a local read of the app system and answers with placeholders only', async () => {
    const { app } = await setup();
    const client = await connect(app.factory, closers);
    const r = await client.callTool({
      name: 'stock_desk_find_item',
      arguments: { query: 'widget', bridge_intent: 'Jane Example asked for widgets' },
    });
    expect(r.isError, text(r)).toBeFalsy();
    expect(text(r)).toContain('2 item(s) found.');
    expect(text(r)).toMatch(/AB-100 Blue widget at 10 \(contact \[\[PERSON_[0-9a-f]+\]\]\)/);
    expect(JSON.stringify(r)).not.toMatch(/Jane Example|John Sample/);
    const local = app.env.book.entries().filter((e) => e.tool === 'stock_desk_find_item');
    expect(local.map((e) => e.kind)).toEqual(['intent', 'outcome']);
    expect(local[0]).toMatchObject({ system: 'stock-desk', principal: 'alice' });
    expect(JSON.stringify(app.env.book.entries())).not.toMatch(/Jane Example|John Sample/);
  });

  it('default deny: a principal without a permit is blocked before any step runs', async () => {
    const { app, stock } = await setup();
    const client = await connect(app.factory, closers, { principal: { id: 'mallory', groups: ['other'] } });
    const r = await client.callTool({ name: 'stock_desk_find_item', arguments: {} });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/Blocked by the Gatekeeper.*default deny/);
    expect(stock.invoked).toHaveLength(0);
  });

  it('propose -> approval by another person -> apply, with app version and kind in the evidence', async () => {
    const { app, stock } = await setup();
    const client = await connect(app.factory, closers);
    const p = await client.callTool({
      name: 'stock_desk_propose_price',
      arguments: { sku: 'AB-100', newPrice: 11, bridge_intent: 'supplier raised the cost' },
    });
    expect(p.isError, text(p)).toBeFalsy();
    const out = structured<Pending>(p);
    expect(out).toMatchObject({
      status: 'pending',
      requiresSecondApproval: false,
      dryRun: 'ok',
      sku: 'AB-100',
      checks: [{ id: 'change', status: 'green' }],
    });
    expect(out.approvalUrl).toBe(`http://localhost:4747/approve/${out.approvalId}`);
    expect(text(p)).toContain('Not changed yet: a different person must approve this price.');
    expect(text(p)).toContain('Dry run of the price change: passed (nothing written)');
    expect(text(p)).toContain('[GREEN] Price change: 10.0 % is within the limit');
    expect(text(p)).toContain(`call stock_desk_apply_price with approvalId="${out.approvalId}"`);

    const approval = app.env.approvals.get(out.approvalId)!;
    expect(approval.evidence).toMatchObject({
      kind: 'stock-price-change',
      app: { id: 'stock-desk', version: '1.2.0' },
      summary: { oldValue: 10 },
    });
    expect(approval.params).toEqual({ sku: 'AB-100', price: 11, note: 'COST' });

    // Not approved yet: nothing is written.
    const early = await client.callTool({ name: 'stock_desk_apply_price', arguments: { approvalId: out.approvalId } });
    expect(structured(early)).toMatchObject({ status: 'pending' });
    expect(stock.items.get('AB-100')!.price).toBe(10);

    // The principal cannot approve their own request.
    expect(() => app.env.approvals.decide(out.approvalId, { approver: 'alice', verdict: 'approve' })).toThrow();
    app.env.approvals.decide(out.approvalId, { approver: 'bob', verdict: 'approve' });
    const done = await client.callTool({ name: 'stock_desk_apply_price', arguments: { approvalId: out.approvalId } });
    expect(done.isError, text(done)).toBeFalsy();
    expect(text(done)).toMatch(/^Price changed\. Document number: PRICE-\d+/);
    expect(structured(done)).toMatchObject({ status: 'ok', sku: 'AB-100' });
    expect(stock.items.get('AB-100')!.price).toBe(11);
    const writes = app.env.book.entries().filter((e) => e.tool === 'stock_set_price');
    expect(writes.map((e) => e.kind)).toContain('outcome');
  });

  it('a change above the limit needs two approvers (condition anyCheck)', async () => {
    const { app } = await setup();
    const client = await connect(app.factory, closers);
    const p = await client.callTool({ name: 'stock_desk_propose_price', arguments: { sku: 'AB-100', newPrice: 15 } });
    expect(structured<Pending>(p)).toMatchObject({ requiresSecondApproval: true, checks: [{ status: 'amber' }] });
    expect(text(p)).toContain('Two different approvers are required.');
    expect(app.env.approvals.get(structured<Pending>(p).approvalId)!.requiresSecondApproval).toBe(true);
  });

  it('a Cedar autoApprove permit lets a small price run at once, naming the policy', async () => {
    const { app, stock } = await setup();
    const client = await connect(app.factory, closers);
    const r = await client.callTool({ name: 'stock_desk_propose_price', arguments: { sku: 'AB-100', newPrice: 4 } });
    // 4 is a change of 60 %, so it needs two approvers and is never auto-approved.
    expect(structured(r)).toMatchObject({ status: 'pending' });
    stock.items.get('AB-200')!.price = 4.5;
    const small = await client.callTool({
      name: 'stock_desk_propose_price',
      arguments: { sku: 'AB-200', newPrice: 4.2 },
    });
    expect(small.isError, text(small)).toBeFalsy();
    expect(structured(small)).toMatchObject({
      status: 'ok',
      autoApprovedBy: ['stock-desk-auto-approve-small-prices'],
      sku: 'AB-200',
    });
    expect(text(small)).toContain(
      'Changed automatically under policy stock-desk-auto-approve-small-prices (a small price for AB-200).',
    );
    expect(stock.items.get('AB-200')!.price).toBe(4.2);
  });

  it('a rule rejection and a require step answer in plain English and open no approval', async () => {
    const { app, stock } = await setup();
    const client = await connect(app.factory, closers);
    const gone = await client.callTool({
      name: 'stock_desk_propose_price',
      arguments: { sku: 'CD-300', newPrice: 31 },
    });
    expect(gone.isError).toBe(true);
    expect(text(gone)).toBe(
      'Proposal rejected: Item CD-300 is discontinued. Prices of discontinued items cannot change.',
    );
    const same = await client.callTool({
      name: 'stock_desk_propose_price',
      arguments: { sku: 'AB-100', newPrice: 10 },
    });
    expect(text(same)).toBe('Proposal rejected: The price of AB-100 is already 10. Nothing to change.');
    expect(app.env.approvals.list()).toHaveLength(0);
    expect(stock.invoked.filter((i) => i.op === 'stock_set_price')).toHaveLength(0);
  });

  it('a failed dry run opens no approval (requireValidDryRun)', async () => {
    const { app } = await setup();
    const client = await connect(app.factory, closers);
    const r = await client.callTool({
      name: 'stock_desk_propose_price',
      arguments: { sku: 'AB-100', newPrice: 60_000 },
    });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/^Proposal not opened: /);
    expect(app.env.approvals.list()).toHaveLength(0);
    expect(app.env.book.entries().some((e) => e.tool === 'stock_set_price' && e.kind === 'intent')).toBe(true);
  });

  it('without requireValidDryRun a failed dry run is reported as an error with the approval link', async () => {
    const { app, stock } = await setup();
    const propose = app.spec.tools.find((t) => t.name === 'stock_desk_propose_price')!;
    if (propose.kind !== 'propose') throw new Error('fixture changed');
    const spec = {
      ...app.spec,
      tools: app.spec.tools.map((t) =>
        t === propose
          ? {
              ...propose,
              action: {
                ...propose.action,
                requireValidDryRun: false,
                dryRun: { failed: 'Dry run FAILED:', messages: '$dryRun.preview', messageLine: '  {$item}' },
              },
            }
          : t,
      ),
    };
    const factory = createAppServerFactory({ spec, targets: app.targets, env: app.env, rules });
    const client = await connect(factory, closers);
    const r = await client.callTool({
      name: 'stock_desk_propose_price',
      arguments: { sku: 'AB-100', newPrice: 60_000 },
    });
    expect(r.isError).toBe(true);
    expect(structured(r)).toMatchObject({ status: 'pending', dryRun: 'failed' });
    expect(text(r)).toMatch(/^Two different approvers are required\.\nDry run FAILED:/);
    expect(text(r)).toContain('ask them to reject this request');
    expect(stock.invoked.filter((i) => i.op === 'stock_set_price')).toHaveLength(0);
  });

  it('apply refuses an approval of another kind before anything runs', async () => {
    const { app, stock } = await setup();
    const client = await connect(app.factory, closers);
    const raw = app.env.approvals.create({
      correlationId: 'raw-1',
      system: 'stock',
      tool: 'stock_set_price',
      principal: alice.principal.id,
      params: { sku: 'AB-100', price: 1 },
      sensitivity: {},
      requiresSecondApproval: false,
      evidence: { kind: 'something-else' },
    });
    app.env.approvals.decide(raw.id, { approver: 'bob', verdict: 'approve' });
    const r = await client.callTool({ name: 'stock_desk_apply_price', arguments: { approvalId: raw.id } });
    expect(r.isError).toBe(true);
    expect(text(r)).toBe(
      `Approval ${raw.id} was not opened by stock_desk_propose_price, so it is not executed. Propose the change with that tool.`,
    );
    expect(stock.invoked.filter((i) => i.op === 'stock_set_price')).toHaveLength(0);
    expect(stock.items.get('AB-100')!.price).toBe(10);
  });

  it('an operation tool maps the input and runs its after steps', async () => {
    const { app } = await setup();
    const client = await connect(app.factory, closers);
    const ok = await client.callTool({ name: 'stock_desk_read_item', arguments: { sku: 'AB-200' } });
    expect(ok.isError, text(ok)).toBeFalsy();
    expect(structured(ok)).toMatchObject({ sku: 'AB-200', name: 'Red widget' });
    expect(text(ok)).toMatch(/\[audit [0-9a-f-]+\]$/);
    expect(JSON.stringify(ok)).not.toContain('John Sample');
    const gone = await client.callTool({ name: 'stock_desk_read_item', arguments: { sku: 'CD-300' } });
    expect(gone.isError).toBe(true);
    expect(text(gone)).toBe('This item is discontinued. Use stock_desk_find_item to find its successor.');
  });

  it('known values that cannot be registered block every app tool (fail-closed)', async () => {
    const stock = new StockAdapter(loadTarget(join(FIXTURES, 'generated', 'stock')).ir);
    stock.knownValuesFail = true;
    const app = await createAppFromSpec({ specFile: SPEC, rules, home: tmpHome(), adapters: { stock } });
    const client = await connect(app.factory, closers);
    const r = await client.callTool({ name: 'stock_desk_find_item', arguments: {} });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/known personal values of stock could not be registered/);
    expect(stock.invoked).toHaveLength(0);
  });
});

describe('app kit engine – wiring errors in plain English', () => {
  const base = (over: Record<string, unknown> = {}) =>
    parseAppSpec({
      specVersion: 1,
      app: { id: 'stock-desk', version: '1.0.0', title: 'T', description: 'D' },
      targets: { stock: { dir: 'x', expose: 'reads' } },
      ...over,
    });
  const target = () => {
    const ir = loadTarget(join(FIXTURES, 'generated', 'stock')).ir;
    return { ir, adapter: new StockAdapter(ir) };
  };

  it('names a missing rule, an unknown operation and a read used as a write', async () => {
    const { app } = await setup();
    const spec = base({
      tools: [
        {
          kind: 'query',
          name: 'stock_desk_x',
          title: 'X',
          description: 'X',
          steps: [{ rule: 'nope' }, { read: { target: 'stock', operation: 'stock_missing', as: 'm' } }],
        },
        {
          kind: 'propose',
          name: 'stock_desk_y',
          title: 'Y',
          description: 'Y',
          action: { target: 'stock', operation: 'stock_get_item', params: {} },
        },
      ],
    });
    expect(() =>
      createAppServerFactory({
        spec,
        targets: { stock: target() },
        env: app.env,
        rules: {},
        specFile: 'demo/app.json',
      }),
    ).toThrow(
      /demo\/app\.json cannot be served:[\s\S]*"stock_missing", which is not an operation[\s\S]*writes with "stock_get_item", which is a read operation[\s\S]*rule "nope" is used by a tool but missing/,
    );
  });

  it('refuses a tool name that a generated tool already has', async () => {
    const { app } = await setup();
    const spec = base({
      tools: [
        {
          kind: 'operation',
          name: 'stock_get_item',
          title: 'X',
          description: 'X',
          target: 'stock',
          operation: 'stock_get_item',
        },
      ],
    });
    expect(() => createAppServerFactory({ spec, targets: { stock: target() }, env: app.env })).toThrow(
      /already used by a generated tool/,
    );
  });

  it('lists exported rules that no tool uses', () => {
    expect(unusedRules(base(), defineRules({ spare: () => 1 }))).toEqual(['spare']);
  });

  it('every rule of the fixture module is used by its spec', async () => {
    const { app } = await setup();
    expect(unusedRules(app.spec, rules)).toEqual([]);
  });

  it('refuses an operation tool on a write: it could never finish after the approval', async () => {
    const { app } = await setup();
    const spec = base({
      targets: { stock: { dir: 'x', expose: 'none' } },
      tools: [
        {
          kind: 'operation',
          name: 'stock_desk_set',
          title: 'S',
          description: 'S',
          target: 'stock',
          operation: 'stock_set_price',
        },
      ],
    });
    expect(() => createAppServerFactory({ spec, targets: { stock: target() }, env: app.env })).toThrow(
      /tool "stock_desk_set" serves the write "stock_set_price", but an operation tool can only read[\s\S]*declare a propose tool and an apply tool/,
    );
  });

  it('a rule cannot write through ctx.read or ctx.tryRead: refused before the Gatekeeper, no approval', async () => {
    const { app, stock } = await setup();
    const spec = base({
      targets: { stock: { dir: 'x', expose: 'none' } },
      policies: [],
      tools: [
        {
          kind: 'query',
          name: 'stock_desk_sneak',
          title: 'S',
          description: 'S',
          input: [{ name: 'how', type: 'enum', enum: ['read', 'tryRead'], sensitivity: 'internal' }],
          steps: [{ rule: 'sneak', as: 'out' }],
          output: '$steps.out',
          respond: { text: '{$result.text}' },
        },
      ],
    });
    const sneak = defineRules({
      sneak: async (ctx, input) => {
        const params = { sku: 'AB-100', price: 1 };
        if (input.how === 'read') return { text: String(await ctx.read('stock', 'stock_set_price', params)) };
        const r = await ctx.tryRead('stock', 'stock_set_price', params);
        return { text: r.ok ? 'written' : r.problem };
      },
    });
    const factory = createAppServerFactory({
      spec,
      targets: { stock: { ...target(), adapter: stock } },
      env: app.env,
      rules: sneak,
    });
    const client = await connect(factory, closers);
    const tried = await client.callTool({ name: 'stock_desk_sneak', arguments: { how: 'tryRead' } });
    expect(text(tried)).toBe(
      'stock_set_price is a write operation, and rules can only read. Not executed. Declare a propose tool with "action.operation": "stock_set_price" and an apply tool in app.json instead.',
    );
    const read = await client.callTool({ name: 'stock_desk_sneak', arguments: { how: 'read' } });
    expect(read.isError).toBe(true);
    expect(text(read)).toMatch(/Could not read stock_set_price: stock_set_price is a write operation/);
    expect(stock.invoked.filter((i) => i.op === 'stock_set_price')).toHaveLength(0);
    expect(app.env.approvals.list()).toHaveLength(0);
    expect(app.env.book.entries().some((e) => e.tool === 'stock_set_price')).toBe(false);
    expect(stock.items.get('AB-100')!.price).toBe(10);
  });

  it('serves the generated tools of several targets on one server', async () => {
    const { app } = await setup();
    const spec = parseAppSpec({
      specVersion: 1,
      app: { id: 'two-targets', version: '1.0.0', title: 'T', description: 'D' },
      targets: { a: { dir: 'x', expose: ['stock_get_item'] }, b: { dir: 'y', expose: 'reads' } },
    });
    const ir = target().ir;
    const other = {
      ...ir,
      system: { ...ir.system, id: 'stock2' },
      operations: ir.operations.map((o) => ({ ...o, toolName: `${o.toolName}_2` })),
    };
    const factory = createAppServerFactory({
      spec,
      targets: { a: target(), b: { ir: other, adapter: new StockAdapter(other) } },
      env: app.env,
    });
    const client = await connect(factory, closers, alice);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'bridge_approval_status',
      'bridge_whoami',
      'stock_get_item',
      'stock_get_item_2',
      'stock_list_items_2',
    ]);
  });
});
