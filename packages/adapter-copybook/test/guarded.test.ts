/**
 * The copybook adapter behind the runtime: Gatekeeper, audit log and masking apply as for every adapter.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCustomerMaster } from '@legacy-bridge/cobol-batch';
import { effectiveClassification } from '@legacy-bridge/ir';
import { createOperationRunner, BridgeEnvironment } from '@legacy-bridge/runtime';
import { describe, expect, it } from 'vitest';
import { CopybookFileAdapter, parseCopybook } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../..');
const ir = parseCopybook(readFileSync(join(root, 'legacy/customer.cpy'), 'utf8'), { systemId: 'customer-master' });
const policies = [readFileSync(join(root, 'generated/customer-master/policies/customer-master.cedar'), 'utf8')];
const op = (kind: string) => ir.operations.find((o) => o.binding.kind === kind)!;

function setup() {
  const env = BridgeEnvironment.open({
    home: mkdtempSync(join(tmpdir(), 'copybook-guarded-')),
    policies,
    approvalBaseUrl: 'http://localhost:4747',
  });
  const bytes = buildCustomerMaster('ebcdic');
  const adapter = new CopybookFileAdapter(ir, { dataFile: 'CUSTMAST.DAT', encoding: 'ebcdic', readFile: () => bytes });
  return { env, run: createOperationRunner({ ir, adapter, env }) };
}

describe('copybook adapter behind the Gatekeeper', () => {
  it('offers read tools only', () => {
    expect(ir.operations.map((o) => effectiveClassification(o))).toEqual(['read', 'read']);
  });

  it('pseudonymises bank details and contact data of customer 1000 and keeps them out of the audit log', async () => {
    const { env, run } = setup();
    const r = await run({
      op: op('get'),
      principal: { id: 'carol', groups: ['customer-master-readers'] },
      client: 'test',
      params: { customerId: 1000 },
    });
    expect(r.status).toBe('ok');
    const json = JSON.stringify(r);
    expect(json).toContain('25000.00');
    for (const secret of [
      'Riverside Lamp Works Ltd',
      'XX13TESTB00000001000',
      'TESTXXR1XXX',
      'anna.schmidt@',
      '+99 555 0100 13',
    ])
      expect(json, secret).not.toContain(secret);
    expect(json).toMatch(/\[\[(PERSON|IBAN|BANK|EMAIL|PHONE|CONTACT|PII)_[0-9a-f]{4,8}\]\]/);
    expect(env.book.entries().map((e) => e.kind)).toEqual(['intent', 'outcome']);
    expect(JSON.stringify(env.book.entries())).not.toContain('XX13TESTB');
  });

  it('denies principals without a policy (default deny) and still audits the attempt', async () => {
    const { env, run } = setup();
    const r = await run({ op: op('list'), principal: { id: 'mallory', groups: [] }, client: 'test', params: {} });
    expect(r.status).toBe('blocked');
    expect(env.book.entries().length).toBeGreaterThan(0);
  });
});
