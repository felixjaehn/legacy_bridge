/**
 * Scaffolded apps run: `bridge new app --spec .kiro/specs/app-template/app.json` in a scratch root inside the
 * workspace (so the app resolves @legacy-bridge packages), loaded through its rendered src/index.ts against the
 * Parcel Tracking mock in process. The read-only profile serves no write tool and refuses a write even with a
 * permit and an approval by a different person (acceptance 3).
 */
import { appendFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createParcelTracking } from '@legacy-bridge/parcel-tracking';
import { createOperationRunner, type App, type CreateAppOptions, type Identity } from '@legacy-bridge/runtime';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { APP_TEMPLATE_SPEC, checkApp, scaffoldApp, type AppProfile } from '../src/index.ts';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const SCRATCH = join(REPO, '.bridge', 'test-new-app');
mkdirSync(SCRATCH, { recursive: true });
const roots: string[] = [];
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});
const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

const alice: Identity = { principal: { id: 'alice', groups: ['parcel-desk-clerks'] } };
const PERMITS = `
@id("parcel-desk-read-app")
permit (principal in Group::"parcel-desk-clerks", action == Action::"read", resource in System::"parcel-desk");
@id("parcel-desk-read-parcels")
permit (principal in Group::"parcel-desk-clerks", action == Action::"read", resource in System::"parcel-tracking");
@id("parcel-desk-write-parcels-anyway")
permit (principal in Group::"parcel-desk-clerks", action == Action::"write", resource in System::"parcel-tracking");
`;

async function scaffold(profile: AppProfile) {
  const root = mkdtempSync(join(SCRATCH, `${profile}-`));
  roots.push(root);
  const { dir } = scaffoldApp(root, 'parcel-desk', { spec: APP_TEMPLATE_SPEC, profile });
  expect(checkApp(root, 'parcel-desk').differing).toEqual([]);
  // The people who build the app add permits (a write permit too, to show the read-only profile still refuses).
  appendFileSync(join(dir, 'policies/parcel-desk.cedar'), PERMITS);
  const mod = (await import(pathToFileURL(join(dir, 'src/index.ts')).href)) as {
    createApp: (o: Omit<CreateAppOptions, 'specFile' | 'rules'>) => Promise<App>;
  };
  const pt = createParcelTracking({ today: () => '2026-11-06' });
  const app = await mod.createApp({
    home: mkdtempSync(join(tmpdir(), 'new-app-run-')),
    today: () => '2026-11-06',
    adapters: { parcels: { fetch: async (u: string | URL, i?: RequestInit) => pt.app.fetch(new Request(u, i)) } },
  });
  return { app, pt };
}

async function connect(app: App) {
  const handler = createMcpHandler(() => app.factory(alice));
  closers.push(() => handler.close());
  const client = new Client({ name: 'test-agent', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
      fetch: (u, i) => handler.fetch(new Request(u, i)),
    }),
  );
  closers.push(() => client.close());
  return client;
}

const text = (r: unknown) =>
  ((r as { content?: Array<{ type: string; text?: string }> }).content ?? []).map((c) => c.text ?? '').join('\n');

describe('a scaffolded app runs on the template', () => {
  it('read-only profile: no write tool, reads work, a write with permit and approval is blocked and audited', async () => {
    const { app, pt } = await scaffold('read-only');
    expect(app.spec.app.profile).toBe('read-only');
    const client = await connect(app);
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      'bridge_approval_status',
      'bridge_whoami',
      'parcel_desk_list_shipments',
      'parcel_desk_track_shipment',
    ]);
    for (const t of tools) expect(t.annotations?.readOnlyHint, t.name).not.toBe(false);

    const list = await client.callTool({ name: 'parcel_desk_list_shipments', arguments: { customerId: '1000' } });
    expect(list.isError, text(list)).toBeFalsy();
    expect(text(list)).toMatch(/^Shipments of customer 1000:\n {2}PT\d{10} /);
    expect(text(list)).toContain('  PT0000000001 IN_TRANSIT, shipped 2026-11-02');
    expect(text(list)).not.toContain('Anna Schmidt');

    const write = app.targets.parcels!.ir.operations.find((o) => o.toolName === 'parcel_tracking_request_redelivery')!;
    const run = createOperationRunner({
      ir: app.targets.parcels!.ir,
      adapter: app.targets.parcels!.adapter,
      env: app.env,
    });
    const params = { trackingNumber: 'PT0000000001', preferredDate: '2026-11-12' };
    const approval = app.env.approvals.create({
      correlationId: 'manual-1',
      system: 'parcel-tracking',
      tool: write.toolName,
      principal: 'alice',
      params,
      sensitivity: {},
      requiresSecondApproval: false,
    });
    app.env.approvals.decide(approval.id, { approver: 'bob', verdict: 'approve' });
    const before = app.env.book.entries().length;
    const r = await run({ op: write, principal: alice.principal, client: 'test', params, approvalId: approval.id });
    expect(r.status).toBe('blocked');
    if (r.status === 'blocked') expect(r.policies).toContain('app-read-only-parcel-desk');
    expect(pt.redeliveries).toHaveLength(0);
    const entries = app.env.book.entries().slice(before);
    expect(entries.map((e) => e.kind)).toEqual(['intent', 'outcome']);
    expect(entries[0]!.correlationId).toBe(entries[1]!.correlationId);
  });

  it('read-write profile: the same spec serves its propose and apply tools, and the rule stub refuses', async () => {
    const { app, pt } = await scaffold('read-write');
    const client = await connect(app);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['parcel_desk_propose_redelivery', 'parcel_desk_apply_redelivery']));
    const r = await client.callTool({
      name: 'parcel_desk_propose_redelivery',
      arguments: { trackingNumber: 'PT0000000001', preferredDate: '2026-11-12' },
    });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/Rule redeliveryWindow is not implemented yet\./);
    expect(app.env.approvals.list(() => true)).toHaveLength(0);
    expect(pt.redeliveries).toHaveLength(0);
  });
});
