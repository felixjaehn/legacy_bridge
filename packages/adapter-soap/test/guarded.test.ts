/**
 * The SOAP adapter behind the runtime: Gatekeeper, audit log and masking apply exactly as for OData.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createParcelTracking } from '@legacy-bridge/parcel-tracking';
import { createOperationRunner, BridgeEnvironment } from '@legacy-bridge/runtime';
import { describe, expect, it } from 'vitest';
import { parseWsdl, SoapAdapter } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../..');
const ir = parseWsdl(readFileSync(join(root, 'legacy/parcel-tracking.wsdl'), 'utf8'), { systemId: 'parcel-tracking' });
const policies = [readFileSync(join(root, 'generated/parcel-tracking/policies/parcel-tracking.cedar'), 'utf8')];
const op = (id: string) => ir.operations.find((o) => o.id === id)!;
const alice = { id: 'alice', groups: ['parcel-tracking-writers'] };

function setup() {
  const pt = createParcelTracking({ today: () => '2026-11-06' });
  const env = BridgeEnvironment.open({
    home: mkdtempSync(join(tmpdir(), 'soap-guarded-')),
    policies,
    approvalBaseUrl: 'http://localhost:4747',
  });
  const adapter = new SoapAdapter(ir, { fetch: async (u, i) => pt.app.fetch(new Request(u, i)) });
  return { pt, env, run: createOperationRunner({ ir, adapter, env }) };
}

describe('SOAP adapter behind the Gatekeeper', () => {
  it('masks personal fields (recipient, address) in results and audits the read', async () => {
    const { env, run } = setup();
    const r = await run({
      op: op('ListShipmentsByCustomer'),
      principal: alice,
      client: 'test',
      params: { customerId: '1000' },
    });
    expect(r.status).toBe('ok');
    const json = JSON.stringify(r);
    expect(json).toContain('PT0000000001');
    expect(json).not.toContain('Anna Schmidt');
    expect(json).not.toContain('13 Mill Row');
    expect(env.book.entries().map((e) => e.kind)).toEqual(['intent', 'outcome']);
    expect(JSON.stringify(env.book.entries())).not.toContain('Anna Schmidt');
  });

  it('a redelivery waits for a second person, then carries the confirmation number into the outcome', async () => {
    const { pt, env, run } = setup();
    const params = { trackingNumber: 'PT0000000003', preferredDate: '2026-11-12' };
    const pending = await run({ op: op('RequestRedelivery'), principal: alice, client: 'test', params });
    expect(pending.status).toBe('pending');
    expect(pt.redeliveries).toHaveLength(0);
    if (pending.status !== 'pending') return;
    expect(() => env.approvals.decide(pending.approvalId, { approver: 'alice', verdict: 'approve' })).toThrow();
    env.approvals.decide(pending.approvalId, { approver: 'bob', verdict: 'approve' });
    const done = await run({
      op: op('RequestRedelivery'),
      principal: alice,
      client: 'test',
      params: {},
      approvalId: pending.approvalId,
    });
    expect(done).toMatchObject({ status: 'ok', documentNumber: 'RD000001' });
    expect(pt.redeliveries).toHaveLength(1);
    const outcome = env.book.entries().at(-1)!;
    expect(outcome.kind).toBe('outcome');
    expect(JSON.stringify(outcome)).toContain('RD000001');
  });

  it('records a SOAP fault as a failed outcome with the plain-English message', async () => {
    const { env, run } = setup();
    const r = await run({
      op: op('TrackShipment'),
      principal: alice,
      client: 'test',
      params: { trackingNumber: 'PT0000000999' },
    });
    expect(r.status).not.toBe('ok');
    const outcome = env.book.entries().at(-1)!;
    expect(outcome.kind).toBe('outcome');
    expect(JSON.stringify(outcome)).toContain('Shipment PT0000000999 is unknown');
  });
});
