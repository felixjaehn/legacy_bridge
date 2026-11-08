import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSapMockRfc } from '@legacy-bridge/sap-mock/rfc';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { canonicalDecimal, fromAbap, parseRfcSignature, RfcAdapter, toAbap, type AbapType } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const ir = parseRfcSignature(readFileSync(join(here, '../../../legacy/purchasing.rfc.json'), 'utf8'));
const op = (id: string) => ir.operations.find((o) => o.id === id)!;

const order = (overrides: Record<string, unknown> = {}) => ({
  POHEADER: { VENDOR: '17300001', PURCH_ORG: '1010', COMP_CODE: '1010', DOC_TYPE: 'NB' },
  POITEM: [{ PO_ITEM: '00010', MATERIAL: 'RM-1000', PLANT: '1010', QUANTITY: '200', PO_UNIT: 'PC' }],
  ...overrides,
});
const approved = { principal: 'alice', approval: { id: 'apr-1', approver: 'bob' } };

function setup() {
  const sap = createSapMockRfc({ today: () => '20261106' });
  return { sap, adapter: new RfcAdapter(ir, { transport: sap.transport }) };
}

describe('RfcAdapter reads (Req 2)', () => {
  it('lists info records with ABAP values turned into IR values', async () => {
    const { adapter } = setup();
    const r = await adapter.invoke(op('BAPI_INFORECORD_GETLIST'), { VENDOR: '17300001' }, { principal: 'alice' });
    const data = r.data as { INFORECORD_GENERAL: Array<Record<string, unknown>>; INFORECORD_PURCHORG: unknown[] };
    expect(data.INFORECORD_GENERAL.map((g) => g.INFO_REC)).toEqual(['5300000123', '5300000124']);
    expect(data.INFORECORD_GENERAL[0]).toMatchObject({ MATERIAL: 'RM-1000', CREATED_AT: '2025-06-02' });
    expect(data.INFORECORD_PURCHORG[0]).toMatchObject({ NET_PRICE: '12.40', CURRENCY: 'EUR', PLND_DELRY: '10' });
    expect(r.documentNumber).toBeUndefined();
  });

  it('turns a RETURN message of type E into a plain-English error (Req 2.3)', async () => {
    const { adapter } = setup();
    await expect(
      adapter.invoke(op('BAPI_PO_GETDETAIL1'), { PURCHASEORDER: '4500000999' }, { principal: 'alice' }),
    ).rejects.toThrow(
      /rejected BAPI_PO_GETDETAIL1: Purchase order 4500000999 does not exist\. \(ZDEMO 019\)\. Check the input/,
    );
  });

  it('rejects values that do not fit the ABAP type before anything is sent', async () => {
    const { sap, adapter } = setup();
    await expect(
      adapter.invoke(op('BAPI_PO_GETDETAIL1'), { PURCHASEORDER: '45000000011' }, { principal: 'alice' }),
    ).rejects.toThrow(/longer than 10 characters\. Shorten it\. Nothing was sent/);
    expect(sap.calls).toEqual([]);
  });
});

describe('RfcAdapter writes: TESTRUN, commit gate, RETURN (Req 3)', () => {
  it('a dry run sets TESTRUN, rolls back and never mutates the SAP mock', async () => {
    const { sap, adapter } = setup();
    const before = sap.snapshot();
    const r = await adapter.dryRun(op('BAPI_PO_CREATE1'), order(), { principal: 'alice' });
    expect(r).toMatchObject({ testRun: true, wouldSucceed: true });
    const bad = await adapter.dryRun(op('BAPI_PO_CREATE1'), order({ POITEM: [] }), { principal: 'alice' });
    expect(bad).toMatchObject({ wouldSucceed: false, messages: [expect.objectContaining({ type: 'E' })] });
    expect(sap.snapshot()).toBe(before);
    expect(sap.calls.map((c) => `${c.functionModule}:${c.testRun}`)).toEqual([
      'BAPI_PO_CREATE1:true',
      'BAPI_TRANSACTION_ROLLBACK:false',
      'BAPI_PO_CREATE1:true',
      'BAPI_TRANSACTION_ROLLBACK:false',
    ]);
  });

  it('PBT: TESTRUN never mutates the SAP mock, whatever the order looks like', async () => {
    const item = fc.record({
      MATERIAL: fc.constantFrom('RM-1000', 'RM-1001', 'RM-2000', 'NOPE'),
      QUANTITY: fc.constantFrom('0', '1', '250.5', '-3'),
    });
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('17300001', '17300002', '99999999', ''),
        fc.array(item, { maxLength: 3 }),
        async (vendor, items) => {
          const { sap, adapter } = setup();
          const before = sap.snapshot();
          await adapter
            .dryRun(op('BAPI_PO_CREATE1'), order({ POHEADER: { VENDOR: vendor, PURCH_ORG: '1010' }, POITEM: items }), {
              principal: 'alice',
            })
            .catch(() => undefined);
          expect(sap.snapshot()).toBe(before);
          expect(sap.calls.some((c) => c.functionModule === 'BAPI_TRANSACTION_COMMIT')).toBe(false);
        },
      ),
      { numRuns: 60 },
    );
  });

  it('refuses a write without approval, or approved by the principal, before calling SAP', async () => {
    const { sap, adapter } = setup();
    const create = op('BAPI_PO_CREATE1');
    await expect(adapter.invoke(create, order(), { principal: 'alice' })).rejects.toThrow(
      /needs an approval by a second person before BAPI_TRANSACTION_COMMIT may run\. Nothing was sent/,
    );
    await expect(
      adapter.invoke(create, order(), { principal: 'alice', approval: { id: 'a', approver: 'alice' } }),
    ).rejects.toThrow(/second person/);
    expect(sap.calls).toEqual([]);
  });

  it('accepts a Gatekeeper auto approval under a named Cedar policy; an empty policy list is refused', async () => {
    const { sap, adapter } = setup();
    const create = op('BAPI_PO_CREATE1');
    await expect(
      adapter.invoke(create, order(), { principal: 'alice', autoApproval: { policies: [] } }),
    ).rejects.toThrow(/second person/);
    await expect(
      adapter.invoke(create, order(), { principal: 'alice', autoApproval: { policies: [''] } }),
    ).rejects.toThrow(/second person/);
    expect(sap.calls).toEqual([]);
    const r = await adapter.invoke(create, order(), {
      principal: 'alice',
      autoApproval: { policies: ['procurement-auto-approve-small-orders'] },
    });
    expect(r.documentNumber).toBe('4500000002');
    expect(sap.calls.map((c) => c.functionModule)).toEqual(['BAPI_PO_CREATE1', 'BAPI_TRANSACTION_COMMIT']);
  });

  it('with approval: BAPI, then BAPI_TRANSACTION_COMMIT in the same session, and the document number', async () => {
    const { sap, adapter } = setup();
    const r = await adapter.invoke(op('BAPI_PO_CREATE1'), order(), approved);
    expect(r.documentNumber).toBe('4500000002');
    expect(sap.purchaseOrders.get('4500000002')!.items[0]).toMatchObject({ MATERIAL: 'RM-1000', NET_PRICE: '12.40' });
    expect(sap.calls.map((c) => `${c.session}:${c.functionModule}`)).toEqual([
      '1:BAPI_PO_CREATE1',
      '1:BAPI_TRANSACTION_COMMIT',
    ]);
    const read = await adapter.invoke(op('BAPI_PO_GETDETAIL1'), { PURCHASEORDER: '4500000002' }, { principal: 'x' });
    expect(read.data).toMatchObject({
      POHEADER: { PO_NUMBER: '4500000002', VENDOR: '17300001', DOC_DATE: '2026-11-06' },
    });
  });

  it('RETURN type E on a write: rollback, nothing committed, plain-English error (Req 3.4)', async () => {
    const { sap, adapter } = setup();
    const before = sap.snapshot();
    await expect(
      adapter.invoke(op('BAPI_PO_CREATE1'), order({ POHEADER: { VENDOR: '99999999', PURCH_ORG: '1010' } }), approved),
    ).rejects.toThrow(/Supplier 99999999 is not known in purchasing.*Nothing was committed\. Check the input values/);
    expect(sap.snapshot()).toBe(before);
    expect(sap.calls.map((c) => c.functionModule)).toEqual(['BAPI_PO_CREATE1', 'BAPI_TRANSACTION_ROLLBACK']);
  });

  it('PBT: no BAPI_TRANSACTION_COMMIT without an approval by a different person, over any call sequence', async () => {
    const step = fc.record({
      kind: fc.constantFrom('invoke-write', 'dry-run', 'read'),
      approval: fc.option(
        fc.record({ id: fc.constantFrom('', 'apr-1'), approver: fc.constantFrom('', 'alice', 'bob', 'carol') }),
        { nil: undefined },
      ),
      valid: fc.boolean(),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 8 }), async (steps) => {
        const { sap, adapter } = setup();
        let allowedCommits = 0;
        for (const s of steps) {
          const ctx = { principal: 'alice', ...(s.approval ? { approval: s.approval } : {}) };
          const input = s.valid ? order() : order({ POITEM: [] });
          const legit = Boolean(s.approval?.id && s.approval.approver && s.approval.approver !== 'alice');
          if (s.kind === 'invoke-write') {
            const r = await adapter.invoke(op('BAPI_PO_CREATE1'), input, ctx).catch((e: Error) => e);
            if (!(r instanceof Error)) {
              expect(legit && s.valid).toBe(true);
              allowedCommits++;
            }
          } else if (s.kind === 'dry-run') await adapter.dryRun(op('BAPI_PO_CREATE1'), input, ctx);
          else await adapter.invoke(op('BAPI_INFORECORD_GETLIST'), {}, ctx);
        }
        const commits = sap.calls.filter((c) => c.functionModule === 'BAPI_TRANSACTION_COMMIT').length;
        expect(commits).toBe(allowedCommits);
        expect(sap.purchaseOrders.size).toBe(1 + allowedCommits);
      }),
      { numRuns: 100 },
    );
  });

  it('explains a missing transport configuration', async () => {
    const adapter = new RfcAdapter(ir, {});
    await expect(adapter.invoke(op('BAPI_INFORECORD_GETLIST'), {}, { principal: 'a' })).rejects.toThrow(
      /No RFC transport configured.*adapter\.transportModule/,
    );
  });

  it('loads the SAP mock transport module by name, like bridge.config.json does', async () => {
    const adapter = new RfcAdapter(ir, { transportModule: '@legacy-bridge/sap-mock/rfc', baseDir: here });
    const r = await adapter.invoke(op('BAPI_INFORECORD_GETLIST'), { MAX_ROWS: 1 }, { principal: 'a' });
    expect((r.data as { INFORECORD_GENERAL: unknown[] }).INFORECORD_GENERAL).toHaveLength(1);
  });
});

describe('ABAP value codec (Req 2.2)', () => {
  it('PBT: decimal values round-trip through CURR 11,2', () => {
    const t: AbapType = { kind: 'CURR', length: 11, decimals: 2 };
    fc.assert(
      fc.property(fc.bigInt({ min: -999999999n, max: 999999999n }), fc.integer({ min: 0, max: 99 }), (i, f) => {
        const v = `${i}.${String(f).padStart(2, '0')}`;
        const canonical = canonicalDecimal(v, 11, 2, 'x');
        expect(fromAbap(t, toAbap(t, v, 'x'))).toBe(canonical);
        expect(Number(canonical)).toBeCloseTo(Number(v), 2);
      }),
    );
  });

  it('PBT: dates, NUMC, CHAR and FLAG round-trip', () => {
    fc.assert(
      fc.property(
        fc.date({ min: new Date('1900-01-01'), max: new Date('9999-12-31'), noInvalidDate: true }),
        fc.nat({ max: 99999 }),
        fc.string({ maxLength: 10 }).map((s) => s.replace(/\s+$/, '')),
        fc.boolean(),
        (d, n, s, b) => {
          const iso = d.toISOString().slice(0, 10);
          expect(fromAbap({ kind: 'DATS' }, toAbap({ kind: 'DATS' }, iso, 'd'))).toBe(iso);
          const numc: AbapType = { kind: 'NUMC', length: 5 };
          expect(fromAbap(numc, toAbap(numc, String(n), 'n'))).toBe(String(n).padStart(5, '0'));
          const char: AbapType = { kind: 'CHAR', length: 10 };
          expect(fromAbap(char, toAbap(char, s, 'c'))).toBe(s);
          expect(fromAbap({ kind: 'FLAG' }, toAbap({ kind: 'FLAG' }, b, 'f'))).toBe(b);
        },
      ),
    );
  });

  it('rejects values that do not fit, in plain English', () => {
    expect(() => toAbap({ kind: 'CURR', length: 5, decimals: 2 }, '1234.5', 'P')).toThrow(/too large/);
    expect(() => toAbap({ kind: 'CURR', length: 11, decimals: 2 }, '1.234', 'P')).toThrow(/Round it to 2/);
    expect(() => toAbap({ kind: 'DATS' }, '2026-02-30', 'D')).toThrow(/not a valid date/);
    expect(() => toAbap({ kind: 'NUMC', length: 3 }, '12a', 'N')).toThrow(/digits only/);
  });
});
