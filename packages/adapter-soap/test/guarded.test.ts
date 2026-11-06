/**
 * The SOAP adapter behind the runtime: Gatekeeper, Book of the Dead and masking apply exactly as for OData.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHauntedPost } from '@necro/haunted-post';
import { createOperationRunner, NecroEnvironment } from '@necro/runtime';
import { describe, expect, it } from 'vitest';
import { parseWsdl, SoapAdapter } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../..');
const ir = parseWsdl(readFileSync(join(root, 'legacy/haunted-post.wsdl'), 'utf8'), { systemId: 'haunted-post' });
const policies = [readFileSync(join(root, 'generated/haunted-post/policies/haunted-post.cedar'), 'utf8')];
const op = (id: string) => ir.operations.find((o) => o.id === id)!;
const alice = { id: 'alice', groups: ['haunted-post-writers'] };

function setup() {
  const hp = createHauntedPost({ today: () => '2026-11-06' });
  const env = NecroEnvironment.open({
    home: mkdtempSync(join(tmpdir(), 'soap-guarded-')),
    policies,
    approvalBaseUrl: 'http://localhost:4747',
  });
  const adapter = new SoapAdapter(ir, { fetch: async (u, i) => hp.app.fetch(new Request(u, i)) });
  return { hp, env, run: createOperationRunner({ ir, adapter, env }) };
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
    expect(json).toContain('HP0000000001');
    expect(json).not.toContain('Morticia Vale');
    expect(json).not.toContain('13 Lantern Row');
    expect(env.book.entries().map((e) => e.kind)).toEqual(['intent', 'outcome']);
    expect(JSON.stringify(env.book.entries())).not.toContain('Morticia Vale');
  });

  it('a redelivery waits for a second person, then carries the confirmation number into the outcome', async () => {
    const { hp, env, run } = setup();
    const params = { trackingNumber: 'HP0000000003', preferredDate: '2026-11-12' };
    const pending = await run({ op: op('RequestRedelivery'), principal: alice, client: 'test', params });
    expect(pending.status).toBe('pending');
    expect(hp.redeliveries).toHaveLength(0);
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
    expect(hp.redeliveries).toHaveLength(1);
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
      params: { trackingNumber: 'HP0000000999' },
    });
    expect(r.status).not.toBe('ok');
    const outcome = env.book.entries().at(-1)!;
    expect(outcome.kind).toBe('outcome');
    expect(JSON.stringify(outcome)).toContain('Shipment HP0000000999 is unknown');
  });
});
