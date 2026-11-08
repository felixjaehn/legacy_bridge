/**
 * Batch-input mode: change records from a second copybook are dry-run checked and appended only with an approval.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCustomerMaster, CUSTOMERS } from '@legacy-bridge/cobol-batch';
import { effectiveClassification, toZodInput } from '@legacy-bridge/ir';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  appendAtomically,
  CopybookFileAdapter,
  decodeRecord,
  encodeRecord,
  lockFileOf,
  parseCopybook,
  type BatchInputBinding,
} from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../..');
const changeText = readFileSync(join(here, 'fixtures/customer-change.cpy'), 'utf8');
const ir = parseCopybook(readFileSync(join(root, 'legacy/customer.cpy'), 'utf8'), {
  systemId: 'customer-master',
  batchInput: {
    text: changeText,
    sourceFile: 'customer-change.cpy',
    stamp: { approvalId: 'APPROVAL-REF', correlationId: 'CORRELATION-ID' },
    maxRecords: 5,
  },
});
const append = ir.operations.find((o) => o.binding.kind === 'append')!;
const binding = append.binding as unknown as BatchInputBinding;
const master = buildCustomerMaster('ascii');
const approval = { id: '0b5d2f9e-1111-4c4c-9d9d-000000000001', approver: 'bob' };

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'copybook-batch-'));
  const adapter = new CopybookFileAdapter(ir, {
    baseDir: dir,
    dataFile: 'CUSTMAST.DAT',
    encoding: 'ascii',
    readFile: () => master,
    batchInput: { file: 'CUSTCHG.DAT' },
  });
  return { dir, file: join(dir, 'CUSTCHG.DAT'), adapter };
}

const bank = (customerId: number, iban = 'XX13TESTB00000009999') => ({
  changeType: 'B',
  customerId,
  effectiveDate: 20261201,
  bankChange: { newAccountHolder: 'Invented Holder Ltd', newIban: iban, newBic: 'TESTXXR1XXX' },
  changeReason: 'BANK',
});
const limit = (customerId: number, newCreditLimit: string) => ({
  changeType: 'L',
  customerId,
  effectiveDate: 20261201,
  limitChange: { newCreditLimit },
  changeReason: 'RISK',
});

const decodeAll = (bytes: Uint8Array) =>
  Array.from({ length: bytes.length / binding.recordLength }, (_, i) =>
    decodeRecord(binding.layout, bytes.subarray(i * binding.recordLength, (i + 1) * binding.recordLength), 'ascii'),
  );

describe('batch-input description', () => {
  it('adds one append write per change-record layout, critical until a person confirms it', () => {
    expect(ir.operations.map((o) => o.toolName)).toEqual([
      'customer_master_list_customers',
      'customer_master_get_customer',
      'customer_master_append_customer_changes',
    ]);
    expect(append.classification).toBe('write');
    expect(append.classificationSource).toBe('unknown');
    expect(effectiveClassification(append)).toBe('critical');
    expect(append.supportsDryRun).toBe(true);
    expect(append.input).toHaveLength(1);
    expect(append.input[0]).toMatchObject({ name: 'records', required: true, sensitivity: 'personal' });
    expect(append.input[0]!.type).toMatchObject({ kind: 'array', maxItems: 5 });
    expect(binding).toMatchObject({
      record: 'CUSTOMER-CHANGE-RECORD',
      recordLength: 175,
      masterKey: 'customerId',
      referenceField: 'customerId',
      stamp: { approvalId: 'approvalRef', correlationId: 'correlationId' },
      allowedValues: { changeType: ['B', 'L'] },
    });
  });

  it('keeps stamp fields out of the tool input and marks bank and limit fields', () => {
    const type = ir.types.CustomerChange as { kind: 'object'; fields: Array<{ name: string; sensitivity: string }> };
    expect(type.fields.map((f) => f.name)).toEqual([
      'changeType',
      'customerId',
      'effectiveDate',
      'bankChange',
      'limitChange',
      'changeReason',
    ]);
    expect(type.fields.find((f) => f.name === 'bankChange')!.sensitivity).toBe('personal');
    const schema = toZodInput(ir, append);
    expect(schema.safeParse({ records: [bank(1000)] }).success).toBe(true);
    expect(schema.safeParse({ records: [] }).success).toBe(true); // count is checked by the adapter
    expect(schema.safeParse({ records: Array.from({ length: 6 }, () => bank(1000)) }).success).toBe(false);
  });

  it('hashes both copybooks into the description hash', () => {
    const alone = parseCopybook(readFileSync(join(root, 'legacy/customer.cpy'), 'utf8'), {
      systemId: 'customer-master',
    });
    expect(ir.system.sourceHash).not.toBe(alone.system.sourceHash);
  });
});

describe('batch-input dry run', () => {
  it('encodes and checks the records without writing', async () => {
    const { adapter, file } = setup();
    const r = (await adapter.dryRun(append, { records: [bank(1000), limit(1001, '30000.00')] })) as Record<
      string,
      unknown
    >;
    expect(r).toMatchObject({ valid: true, file: 'CUSTCHG.DAT', recordLength: 175, recordCount: 2 });
    expect((r.records as Array<Record<string, unknown>>)[1]).toMatchObject({
      changeType: 'L',
      customerId: 1001,
      limitChange: { newCreditLimit: '30000.00' },
    });
    expect(existsSync(file)).toBe(false);
  });

  it('lists every problem by record and field, without echoing the values', async () => {
    const { adapter } = setup();
    const r = (await adapter.dryRun(append, {
      records: [
        bank(4711),
        { ...bank(1000), changeType: 'Q' },
        bank(1000, 'XX13TESTB0000000999912345678901234567890'),
        { ...limit(1000, '1.00'), approvalRef: 'self-approved' },
      ],
    })) as { valid: boolean; problems: string[]; message: string };
    expect(r.valid).toBe(false);
    expect(r.problems).toEqual([
      'Record 1: no master record has this customerId. Read the master record first.',
      'Record 2: changeType must be one of "B", "L".',
      expect.stringMatching(/^Record 3: NEW-IBAN \(bankChange\.newIban\): the value has 40 characters/),
      'Record 4: approvalRef is filled by the adapter at execution. Leave it out.',
    ]);
    expect(r.message).not.toContain('XX13TESTB0000000999912345678901234567890');
    expect(r.message).toMatch(/Fix the records and request the change again\.$/);
  });

  it('refuses an empty or too large batch', async () => {
    const { adapter } = setup();
    expect(await adapter.dryRun(append, { records: [] })).toMatchObject({ valid: false });
    expect(await adapter.dryRun(append, { records: Array.from({ length: 6 }, () => bank(1000)) })).toMatchObject({
      valid: false,
      problems: [expect.stringMatching(/at most 5/)],
    });
  });
});

describe('batch-input append', () => {
  it('refuses without a consumed approval and writes nothing', async () => {
    const { adapter, file } = setup();
    await expect(adapter.invoke(append, { records: [bank(1000)] }, { principal: 'alice' })).rejects.toThrow(
      /only after a different person approved them/,
    );
    expect(existsSync(file)).toBe(false);
  });

  it('accepts a Gatekeeper auto approval (stamped AUTO); an empty policy list is refused', async () => {
    const { adapter, file } = setup();
    await expect(
      adapter.invoke(append, { records: [bank(1000)] }, { principal: 'alice', autoApproval: { policies: [] } }),
    ).rejects.toThrow(/only after a different person approved them/);
    expect(existsSync(file)).toBe(false);
    await adapter.invoke(
      append,
      { records: [bank(1000)] },
      { principal: 'alice', autoApproval: { policies: ['some-auto-policy'] }, correlationId: 'corr-a' },
    );
    expect(decodeAll(readFileSync(file))[0]).toMatchObject({ approvalRef: 'AUTO', correlationId: 'corr-a' });
  });

  it('appends all records of one call atomically, stamps approval and correlation id, returns a document number', async () => {
    const { adapter, file } = setup();
    const ctx = { principal: 'alice', approval, correlationId: 'corr-1' };
    const first = await adapter.invoke(append, { records: [bank(1000), limit(1002, '500.00')] }, ctx);
    expect(first.data).toMatchObject({ file: 'CUSTCHG.DAT', firstSequence: 1, lastSequence: 2, recordCount: 2 });
    expect(first.documentNumber).toMatch(/^CUSTCHG-\d{14}\/000001-000002$/);
    const second = await adapter.invoke(append, { records: [bank(1001)] }, { ...ctx, correlationId: 'corr-2' });
    expect(second.documentNumber).toMatch(/\/000003-000003$/);
    const rows = decodeAll(readFileSync(file));
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ ...bank(1000), approvalRef: approval.id, correlationId: 'corr-1' });
    expect(rows[1]).toMatchObject({ changeType: 'L', customerId: 1002, limitChange: { newCreditLimit: '500.00' } });
    expect(rows[2]).toMatchObject({ customerId: 1001, correlationId: 'corr-2' });
  });

  it('refuses invalid records at execution too and leaves the file unchanged', async () => {
    const { adapter, file } = setup();
    writeFileSync(file, encodeRecord(binding.layout, bank(1000), 'ascii'));
    const before = readFileSync(file);
    await expect(
      adapter.invoke(append, { records: [bank(1000), bank(4711)] }, { principal: 'alice', approval }),
    ).rejects.toThrow(/Record 2: no master record/);
    expect(readFileSync(file).equals(before)).toBe(true);
  });

  it('refuses to append to a damaged file', async () => {
    const { adapter, file } = setup();
    writeFileSync(file, 'half a record');
    await expect(adapter.invoke(append, { records: [bank(1000)] }, { principal: 'alice', approval })).rejects.toThrow(
      /not a whole number of 175-byte records/,
    );
  });
});

const ids = CUSTOMERS.map((c) => c.customerId);
const text = (max: number) =>
  fc
    .string({
      unit: fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz0123456789-.&'),
      maxLength: max,
    })
    .map((s) => s.trimEnd());
const change = fc.oneof(
  fc.record({
    changeType: fc.constant('B'),
    customerId: fc.constantFrom(...ids),
    effectiveDate: fc.integer({ min: 20000101, max: 20991231 }),
    bankChange: fc.record({ newAccountHolder: text(35), newIban: text(34), newBic: text(11) }),
    changeReason: text(4),
  }),
  fc.record({
    changeType: fc.constant('L'),
    customerId: fc.constantFrom(...ids),
    effectiveDate: fc.integer({ min: 20000101, max: 20991231 }),
    limitChange: fc.record({
      newCreditLimit: fc.bigInt({ min: -99_999_999_999n, max: 99_999_999_999n }).map((u) => {
        const a = (u < 0n ? -u : u).toString().padStart(3, '0');
        return `${u < 0n ? '-' : ''}${a.slice(0, -2)}.${a.slice(-2)}`;
      }),
    }),
    changeReason: text(4),
  }),
);

describe('batch-input properties (PBT)', () => {
  it('encode/decode roundtrips every change record', () => {
    fc.assert(
      fc.property(change, fc.constantFrom('ascii' as const, 'ebcdic' as const), (c, enc) => {
        const back = decodeRecord(binding.layout, encodeRecord(binding.layout, c, enc), enc);
        const view = c.changeType === 'B' ? 'bankChange' : 'limitChange';
        expect({ ...back, [view]: back[view] }).toMatchObject(c);
      }),
      { numRuns: 200 },
    );
  });

  it('appending batches never changes the records already in the file', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.array(change, { minLength: 1, maxLength: 5 }), { minLength: 1, maxLength: 5 }),
        async (batches) => {
          const { adapter, file } = setup();
          const expected: Array<Record<string, unknown>> = [];
          for (const [i, records] of batches.entries()) {
            const r = await adapter.invoke(
              append,
              { records },
              { principal: 'alice', approval, correlationId: `c${i}` },
            );
            expect(r.data).toMatchObject({
              firstSequence: expected.length + 1,
              lastSequence: expected.length + records.length,
            });
            expected.push(...records);
            const rows = decodeAll(readFileSync(file));
            expect(rows).toHaveLength(expected.length);
            rows.forEach((row, j) => expect(row).toMatchObject(expected[j]!));
          }
        },
      ),
      { numRuns: 25 },
    );
  });

  it('appendAtomically leaves no temp file behind', async () => {
    const { dir, file } = setup();
    await appendAtomically(file, [new Uint8Array(175)], 175);
    await appendAtomically(file, [new Uint8Array(175), new Uint8Array(175)], 175);
    expect(readFileSync(file).length).toBe(525);
    expect(readFileSync(file).length % 175).toBe(0);
    expect(readdirSync(dir).filter((f) => f.endsWith('.tmp') || f.endsWith('.lock'))).toEqual([]);
  });
});

describe('batch-input concurrent appends', () => {
  it('serialises appends from several processes: no batch is lost, no record is torn', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'copybook-concurrent-'));
    const file = join(dir, 'CHANGES.DAT');
    const worker = join(here, 'fixtures/append-worker.ts');
    const tags = ['A', 'B', 'C', 'D'];
    const perWorker = 20;
    const codes = await Promise.all(
      tags.map(
        (tag) =>
          new Promise<number | null>((done) =>
            spawn(process.execPath, ['--import', 'tsx', worker, file, tag, String(perWorker)], {
              cwd: root,
              stdio: ['ignore', 'ignore', 'inherit'],
            }).on('exit', done),
          ),
      ),
    );
    expect(codes).toEqual([0, 0, 0, 0]);
    const text = readFileSync(file, 'latin1');
    expect(text.length).toBe(tags.length * perWorker * 8);
    const rows = text.match(/.{8}/g)!;
    for (const tag of tags) {
      const mine = rows.filter((r) => r.startsWith(tag)).map((r) => Number(r.slice(1)));
      // Every record arrived once, in the order its process appended it.
      expect(mine).toEqual(Array.from({ length: perWorker }, (_, i) => i));
    }
    expect(readdirSync(dir).sort()).toEqual(['CHANGES.DAT']);
  }, 60_000);

  it('refuses in plain English while another append holds the lock, and appends nothing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'copybook-locked-'));
    const file = join(dir, 'CHANGES.DAT');
    writeFileSync(lockFileOf(file), '4242 2026-11-01T00:00:00.000Z\n');
    await expect(appendAtomically(file, [new Uint8Array(8)], 8, { lockWaitMs: 50 })).rejects.toThrow(
      /Another append to CHANGES\.DAT has held its lock .* delete \.CHANGES\.DAT\.lock\./,
    );
    expect(existsSync(file)).toBe(false);
    expect(existsSync(lockFileOf(file))).toBe(true);
  });

  it('waits for a held lock without blocking the event loop, then appends once it is free', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'copybook-wait-'));
    const file = join(dir, 'CHANGES.DAT');
    writeFileSync(lockFileOf(file), '4242 2026-11-01T00:00:00.000Z\n');
    let ticks = 0;
    const timer = setInterval(() => ticks++, 5);
    setTimeout(() => rmSync(lockFileOf(file)), 120);
    try {
      const done = await appendAtomically(file, [new TextEncoder().encode('A0000001')], 8, { lockWaitMs: 2_000 });
      expect(done).toEqual({ first: 1, last: 1 });
    } finally {
      clearInterval(timer);
    }
    // Other work in the process kept running while the append waited for the lock.
    expect(ticks).toBeGreaterThan(5);
    expect(readFileSync(file, 'latin1')).toBe('A0000001');
    expect(existsSync(lockFileOf(file))).toBe(false);
  });

  it('names a missing batch-input folder instead of failing with a system error', async () => {
    await expect(
      appendAtomically(join(tmpdir(), 'no-such-folder-4242', 'X.DAT'), [new Uint8Array(8)], 8),
    ).rejects.toThrow(/does not exist\. Create it or fix adapter\.batchInput\.file/);
  });
});
