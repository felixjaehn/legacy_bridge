/**
 * Batch-input writes behind the runtime: the Gatekeeper opens an approval with the dry run, only a different person
 * can approve, and the adapter appends only after the approval was consumed. Known values come from the master.
 */
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCustomerMaster } from '@legacy-bridge/cobol-batch';
import { createOperationRunner, BridgeEnvironment } from '@legacy-bridge/runtime';
import { describe, expect, it } from 'vitest';
import { CopybookFileAdapter, decodeRecord, parseCopybook, type BatchInputBinding } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../..');
const described = parseCopybook(readFileSync(join(root, 'legacy/customer.cpy'), 'utf8'), {
  systemId: 'customer-master',
  batchInput: {
    text: readFileSync(join(here, 'fixtures/customer-change.cpy'), 'utf8'),
    stamp: { approvalId: 'APPROVAL-REF', correlationId: 'CORRELATION-ID' },
  },
});
// As after `bridge enrich apply --op AppendCustomerChanges=write`: a person confirmed the classification.
const ir = {
  ...described,
  operations: described.operations.map((o) =>
    o.binding.kind === 'append' ? { ...o, classificationSource: 'confirmed' as const } : o,
  ),
};
const append = ir.operations.find((o) => o.binding.kind === 'append')!;
const policies = [
  `@id("clerks-read") permit (principal in Group::"clerks", action == Action::"read", resource in System::"customer-master");
@id("clerks-write") permit (principal in Group::"clerks", action == Action::"write", resource in System::"customer-master");`,
];
const alice = { id: 'alice', groups: ['clerks'] };
const record = {
  changeType: 'B',
  customerId: 1000,
  effectiveDate: 20261201,
  bankChange: { newAccountHolder: 'Invented Holder Ltd', newIban: 'XX13TESTB00000009999', newBic: 'TESTXXR1XXX' },
  changeReason: 'BANK',
};

function setup(knownValueCategories?: Array<'person-name' | 'bank-account'>) {
  const home = mkdtempSync(join(tmpdir(), 'copybook-batch-guarded-'));
  const env = BridgeEnvironment.open({ home, policies, approvalBaseUrl: 'http://localhost:4747' });
  const master = buildCustomerMaster('ascii');
  const adapter = new CopybookFileAdapter(ir, {
    baseDir: home,
    dataFile: 'CUSTMAST.DAT',
    encoding: 'ascii',
    readFile: () => master,
    batchInput: { file: 'CUSTCHG.DAT' },
    ...(knownValueCategories ? { knownValueCategories } : {}),
  });
  return { env, adapter, file: join(home, 'CUSTCHG.DAT'), run: createOperationRunner({ ir, adapter, env }) };
}

describe('batch-input write behind the Gatekeeper', () => {
  it('opens an approval with the dry run, refuses self-approval, appends after approval by a different person', async () => {
    const { env, run, file } = setup();
    const call = { op: append, principal: alice, client: 'test', params: { records: [record] } };
    const pending = await run(call);
    expect(pending.status).toBe('pending');
    if (pending.status !== 'pending') return;
    const a = env.approvals.get(pending.approvalId)!;
    expect(a.dryRun).toMatchObject({ valid: true, recordCount: 1 });
    // The dry run is pseudonymised: no clear IBAN or holder in the approval.
    expect(JSON.stringify(a.dryRun)).not.toContain('XX13TESTB00000009999');
    expect(existsSync(file)).toBe(false);

    expect(() => env.approvals.decide(pending.approvalId, { approver: 'alice', verdict: 'approve' })).toThrow();
    env.approvals.decide(pending.approvalId, { approver: 'bob', verdict: 'approve' });
    const done = await run({ ...call, params: {}, approvalId: pending.approvalId });
    expect(done.status).toBe('ok');
    if (done.status !== 'ok') return;
    expect(done.documentNumber).toMatch(/^CUSTCHG-\d{14}\/000001-000001$/);
    const b = append.binding as unknown as BatchInputBinding;
    const row = decodeRecord(b.layout, readFileSync(file), 'ascii');
    expect(row).toMatchObject({ ...record, approvalRef: pending.approvalId, correlationId: pending.correlationId });

    const chain = readFileSync(env.book.file, 'utf8');
    expect(chain).not.toContain('XX13TESTB00000009999');
    expect(chain).not.toContain('Invented Holder Ltd');
    expect(chain).toContain(done.documentNumber!);
    expect(env.book.verify().ok).toBe(true);
  });

  it('never appends without an approval, also when the agent asks twice', async () => {
    const { run, file } = setup();
    const call = { op: append, principal: alice, client: 'test', params: { records: [record] } };
    expect((await run(call)).status).toBe('pending');
    expect((await run({ ...call, approvalId: '00000000-0000-4000-8000-000000000000' })).status).toBe('blocked');
    expect(existsSync(file)).toBe(false);
  });

  it('lists names of the master as known values only when asked to', async () => {
    expect(await setup().adapter.knownValues()).toEqual([]);
    const known = await setup(['person-name']).adapter.knownValues();
    expect(known[0]).toEqual({
      subject: 'customer-master-1000',
      values: expect.arrayContaining([{ value: 'Riverside Lamp Works Ltd', category: 'person-name' }]),
    });
  });
});
