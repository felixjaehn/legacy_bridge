/**
 * The RFC adapter behind the runtime: the Gatekeeper hands the adapter an approval only after a different person
 * approved and the approval entry is in the audit log; only then is BAPI_TRANSACTION_COMMIT sent.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSapMockRfc } from '@legacy-bridge/sap-mock/rfc';
import { createOperationRunner, BridgeEnvironment } from '@legacy-bridge/runtime';
import { describe, expect, it } from 'vitest';
import { parseRfcSignature, RfcAdapter } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../..');
const ir = parseRfcSignature(readFileSync(join(root, 'legacy/purchasing.rfc.json'), 'utf8'));
const policies = [readFileSync(join(root, 'generated/purchasing/policies/purchasing.cedar'), 'utf8')];
const op = (id: string) => ir.operations.find((o) => o.id === id)!;
const alice = { id: 'alice', groups: ['purchasing-writers'] };
const order = {
  POHEADER: { VENDOR: '17300002', PURCH_ORG: '1010' },
  POITEM: [{ MATERIAL: 'RM-2000', PLANT: '1010', QUANTITY: '40' }],
};

function setup() {
  const sap = createSapMockRfc({ today: () => '20261106' });
  const env = BridgeEnvironment.open({
    home: mkdtempSync(join(tmpdir(), 'rfc-guarded-')),
    policies,
    approvalBaseUrl: 'http://localhost:4747',
  });
  const adapter = new RfcAdapter(ir, { transport: sap.transport });
  return { sap, env, run: createOperationRunner({ ir, adapter, env }) };
}
const commits = (sap: ReturnType<typeof createSapMockRfc>) =>
  sap.calls.filter((c) => c.functionModule === 'BAPI_TRANSACTION_COMMIT').length;

describe('RFC adapter behind the Gatekeeper', () => {
  it('reads pass and are audited with intent and outcome', async () => {
    const { env, run } = setup();
    const r = await run({
      op: op('BAPI_PO_GETDETAIL1'),
      principal: alice,
      client: 'test',
      params: { PURCHASEORDER: '4500000001' },
    });
    expect(r).toMatchObject({ status: 'ok' });
    expect(env.book.entries().map((e) => e.kind)).toEqual(['intent', 'outcome']);
  });

  it('a purchase order waits with the TESTRUN result until a different person approves, then commits once', async () => {
    const { sap, env, run } = setup();
    const pending = await run({ op: op('BAPI_PO_CREATE1'), principal: alice, client: 'test', params: order });
    expect(pending.status).toBe('pending');
    if (pending.status !== 'pending') return;
    expect(pending.dryRun).toMatchObject({ testRun: true, wouldSucceed: true });
    expect(commits(sap)).toBe(0);
    expect(sap.purchaseOrders.size).toBe(1);

    // Calling again before approval does nothing.
    const early = await run({
      op: op('BAPI_PO_CREATE1'),
      principal: alice,
      client: 'test',
      params: {},
      approvalId: pending.approvalId,
    });
    expect(early.status).toBe('pending');
    expect(() => env.approvals.decide(pending.approvalId, { approver: 'alice', verdict: 'approve' })).toThrow();
    expect(commits(sap)).toBe(0);

    env.approvals.decide(pending.approvalId, { approver: 'bob', verdict: 'approve' });
    const done = await run({
      op: op('BAPI_PO_CREATE1'),
      principal: alice,
      client: 'test',
      params: {},
      approvalId: pending.approvalId,
    });
    expect(done).toMatchObject({ status: 'ok', documentNumber: '4500000002' });
    expect(commits(sap)).toBe(1);
    expect(sap.purchaseOrders.get('4500000002')!.header).toMatchObject({ VENDOR: '17300002' });

    const entries = env.book.entries();
    const outcome = entries.at(-1)!;
    expect(outcome).toMatchObject({ kind: 'outcome', result: { status: 'ok', documentNumber: '4500000002' } });
    // The approval entry by bob was written before the commit-carrying outcome.
    const approvalIdx = entries.findIndex(
      (e) => e.kind === 'approval' && e.approval?.id === pending.approvalId && e.approval.approver === 'bob',
    );
    expect(approvalIdx).toBeGreaterThan(-1);
    expect(approvalIdx).toBeLessThan(entries.length - 1);

    // Single use: the same approval cannot commit a second order.
    const again = await run({
      op: op('BAPI_PO_CREATE1'),
      principal: alice,
      client: 'test',
      params: {},
      approvalId: pending.approvalId,
    });
    expect(again.status).toBe('blocked');
    expect(commits(sap)).toBe(1);
  });

  it('records a RETURN type E after approval as a failed outcome with the plain-English message', async () => {
    const { sap, env, run } = setup();
    const params = { ...order, POHEADER: { VENDOR: '99999999', PURCH_ORG: '1010' } };
    const pending = await run({ op: op('BAPI_PO_CREATE1'), principal: alice, client: 'test', params });
    if (pending.status !== 'pending') throw new Error('expected pending');
    expect(pending.dryRun).toMatchObject({ wouldSucceed: false });
    env.approvals.decide(pending.approvalId, { approver: 'bob', verdict: 'approve' });
    const r = await run({
      op: op('BAPI_PO_CREATE1'),
      principal: alice,
      client: 'test',
      params: {},
      approvalId: pending.approvalId,
    });
    expect(r.status).toBe('error');
    expect(commits(sap)).toBe(0);
    const outcome = env.book.entries().at(-1)!;
    expect(outcome).toMatchObject({ kind: 'outcome', result: { status: 'error' } });
    expect(JSON.stringify(outcome)).toContain('Supplier 99999999 is not known in purchasing');
  });

  it('denies principals without a policy (default deny) and never reaches SAP', async () => {
    const { sap, run } = setup();
    const r = await run({
      op: op('BAPI_PO_CREATE1'),
      principal: { id: 'mallory', groups: [] },
      client: 'test',
      params: order,
    });
    expect(r.status).toBe('blocked');
    expect(sap.calls).toEqual([]);
  });
});
