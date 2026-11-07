import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { effectiveClassification, toToolInputSchema, validateIR, type Field, type TypeRef } from '@legacy-bridge/ir';
import { describe, expect, it } from 'vitest';
import {
  CopybookError,
  decodeRecord,
  deriveSystemId,
  encodeRecord,
  parseCopybook,
  parseCopybookLayout,
  parsePicture,
  type LayoutItem,
} from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../..');
const customerCpy = readFileSync(join(root, 'legacy/customer.cpy'), 'utf8');
const policyCpy = readFileSync(join(here, 'fixtures/policy.cpy'), 'utf8');
const ir = parseCopybook(customerCpy, { systemId: 'customer-master', sourceFile: 'legacy/customer.cpy' });
const fieldsOf = (t: TypeRef | undefined): Field[] => (t?.kind === 'object' ? t.fields : []);
const byName = (fs: Field[]) => Object.fromEntries(fs.map((f) => [f.name, f]));

// Regenerate after an intentional change: BRIDGE_UPDATE_GOLDEN=1 pnpm vitest run packages/adapter-copybook
function golden(file: string, value: unknown) {
  const p = join(here, 'fixtures', file);
  if (process.env.BRIDGE_UPDATE_GOLDEN) writeFileSync(p, `${JSON.stringify(value, null, 2)}\n`);
  expect(JSON.parse(JSON.stringify(value))).toEqual(JSON.parse(readFileSync(p, 'utf8')));
}

describe('copybook → Bridge IR – customer master (golden, Req 1)', () => {
  it('matches the golden IR (test/fixtures/customer-master.ir.json)', () => golden('customer-master.ir.json', ir));

  it('is valid IR with read-only list/get tools named <system>_<verb>_<object>', () => {
    expect(validateIR(ir)).toMatchObject({ ok: true });
    expect(ir.system).toMatchObject({ id: 'customer-master', kind: 'copybook', name: 'Customer Master' });
    expect(ir.operations.map((o) => `${o.toolName}:${effectiveClassification(o)}`)).toEqual([
      'customer_master_list_customers:read',
      'customer_master_get_customer:read',
    ]);
    for (const o of ir.operations) expect(toToolInputSchema(ir, o)).toHaveProperty('type', 'object');
    const get = ir.operations[1]!;
    expect(get.input).toMatchObject([{ name: 'customerId', required: true, key: true }]);
    expect(get.binding).toMatchObject({ kind: 'get', keys: ['customerId'], recordLength: 340 });
    expect(ir.operations[0]!.paging).toEqual({ style: 'offset', defaultPageSize: 50 });
  });

  it('marks bank data and contact data sensitive so the Gatekeeper masks them (security rule 5)', () => {
    const f = byName(fieldsOf(ir.types.Customer));
    expect(f.bankDetails!.sensitivity).toBe('personal');
    for (const x of fieldsOf(f.bankDetails!.type)) expect(x.sensitivity, x.name).toBe('personal');
    expect(f.contactEmail!.sensitivity).toBe('personal');
    expect(f.contactPhone!.sensitivity).toBe('personal');
    // A customer may be a natural person: the name is personal until a human confirms otherwise.
    expect(f.customerName).toMatchObject({ sensitivity: 'personal', category: 'person-name' });
    expect(f.bankDetails!.category).toBe('bank-account');
    expect(f.contactEmail!.category).toBe('contact');
    expect(f.creditLimit).toMatchObject({ sensitivity: 'internal', sensitivitySource: 'inferred' });
  });

  it('maps pictures to IR types and keeps COBOL names, 88 levels and REDEFINES in titles/descriptions', () => {
    const f = byName(fieldsOf(ir.types.Customer));
    expect(f.customerId).toMatchObject({ title: 'CUSTOMER-ID', type: { kind: 'integer', min: 0, max: 9999999999 } });
    expect(f.customerName!.type).toEqual({ kind: 'string', maxLength: 35 });
    expect(f.customerStatus!.description).toContain('"A" (STATUS-ACTIVE), "B" (STATUS-BLOCKED), "X" (STATUS-ARCHIVED)');
    expect(f.creditLimit!.type).toEqual({ kind: 'string', format: 'decimal' });
    expect(f.creditLimit!.description).toBe(
      'PIC S9(9)V99 COMP-3; decimal as string, up to 9 digits before and 2 after the point',
    );
    expect(f.customerSince!.required).toBe(false);
    expect(f.customerSinceParts!.description).toContain('same bytes as CUSTOMER-SINCE (REDEFINES)');
    expect(f.quarterSales!.type).toMatchObject({ kind: 'array', maxItems: 4, items: { kind: 'object' } });
    expect(Object.keys(f)).not.toContain('filler');
  });
});

describe('layout – REDEFINES, OCCURS, FILLER (golden, Req 1.3)', () => {
  const layout = parseCopybookLayout(policyCpy, { recordName: 'POLICY' })[0]!;
  const child = (n: string) => layout.children!.find((c) => c.name === n)!;

  it('matches the golden layout (test/fixtures/policy.layout.json)', () => golden('policy.layout.json', layout));

  it('wraps a copybook without 01 level and computes offsets and sizes', () => {
    expect(layout).toMatchObject({ name: 'POLICY', size: 53 });
    const at = (n: string) => [child(n).offset, child(n).size, child(n).occurs];
    expect(at('HOLDER-DATA')).toEqual([9, 12, undefined]);
    expect(at('HOLDER-PERSON')).toEqual([9, 12, undefined]);
    expect(at('HOLDER-FIRM')).toEqual([9, 12, undefined]);
    expect(at('PREMIUM-SCHEDULE')).toEqual([21, 7, 3]);
    expect(at('RISK-SCORES')).toEqual([42, 3, 2]);
    const firm = child('HOLDER-FIRM').children!.map((c: LayoutItem) => [c.name, c.offset, c.size, c.kind]);
    expect(firm).toEqual([
      ['FIRM-REG-NO', 0, 4, 'packed'],
      ['FIRM-EMPLOYEES', 4, 2, 'binary'],
      ['FILLER', 6, 6, 'alphanumeric'],
    ]);
  });

  it('decodes every REDEFINES view that fits and drops views that do not (golden records)', () => {
    for (const enc of ['ebcdic', 'ascii'] as const) {
      const person = encodeRecord(
        layout,
        {
          policyNo: 'PX-00013',
          holderKind: 'P',
          holderPerson: { birthDate: 19691031 },
          premiumSchedule: [
            { dueMonth: 1, amount: '120.50', paidFlag: 'Y' },
            { dueMonth: 7, amount: '-12.00', paidFlag: 'N' },
          ],
          riskScores: [-7, 42],
        },
        enc,
      );
      expect(decodeRecord(layout, person, enc)).toEqual({
        policyNo: 'PX-00013',
        holderKind: 'P',
        holderData: '19691031',
        holderPerson: { birthDate: 19691031 },
        // holderFirm is gone: "1969" is no packed decimal
        premiumSchedule: [
          { dueMonth: 1, amount: '120.50', paidFlag: 'Y' },
          { dueMonth: 7, amount: '-12.00', paidFlag: 'N' },
          { dueMonth: 0, amount: '0.00', paidFlag: '' },
        ],
        riskScores: [-7, 42],
      });
      const firm = encodeRecord(
        layout,
        { policyNo: 'FX-00666', holderKind: 'F', holderFirm: { firmRegNo: 1234567, firmEmployees: 42 } },
        enc,
      );
      const d = decodeRecord(layout, firm, enc);
      expect(d.holderFirm).toEqual({ firmRegNo: 1234567, firmEmployees: 42 });
      expect(d).not.toHaveProperty('holderPerson'); // packed bytes are no zoned date
      expect(Buffer.from(firm.subarray(9, 15)).toString('hex')).toBe('1234567f002a');
    }
  });

  it('refuses two views of the same bytes when writing', () => {
    expect(() =>
      encodeRecord(layout, { holderPerson: { birthDate: 1 }, holderFirm: { firmRegNo: 1 } }, 'ascii'),
    ).toThrow('holderPerson and holderFirm share the same bytes (REDEFINES HOLDER-DATA); give only one of them.');
    expect(() => encodeRecord(layout, { riskScores: [1, 2, 3] }, 'ascii')).toThrow(/3 entries given, but OCCURS 2/);
  });

  it('marks the birth date personal and lists 88-level values with THRU-less multi values', () => {
    const p = parseCopybook(policyCpy, { systemId: 'policies', recordName: 'POLICY-RECORD' });
    const f = byName(fieldsOf(p.types.Policy));
    expect(byName(fieldsOf(f.holderPerson!.type)).birthDate!.sensitivity).toBe('personal');
    expect(f.holderKind!.description).toContain('"P" (KIND-PERSON), "F"/"G" (KIND-FIRM)');
    expect(f.policyNo!.key).toBe(true);
    expect(p.operations.map((o) => o.toolName)).toEqual(['policies_list_policies', 'policies_get_policy']);
  });
});

describe('pictures and source format', () => {
  it('parses X/A/9/S/V and edited pictures', () => {
    expect(parsePicture('X(10)')).toMatchObject({ category: 'alphanumeric', length: 10 });
    expect(parsePicture('s9(7)v99')).toMatchObject({ category: 'numeric', digits: 9, scale: 2, signed: true });
    expect(parsePicture('ZZ,ZZ9.99CR')).toMatchObject({ category: 'edited', length: 11 });
    expect(() => parsePicture('9(3)P')).toThrow(/scaling positions/);
    expect(() => parsePicture('9(32)')).toThrow(/exceed the maximum of 31/);
  });

  it('reads fixed format with sequence numbers, indicator comments and inline *> comments', () => {
    const fixed = [
      '000100*  header comment',
      '000200 01  R.',
      '000300     05  A    PIC X(2).  *> inline comment',
      '000400D    05  DBG  PIC X.',
      '000500     05  B    PIC 9(3) COMP-3.'.padEnd(72) + 'IGNORED',
    ].join('\n');
    const [l] = parseCopybookLayout(fixed);
    expect(l!.children!.map((c) => [c.name, c.size])).toEqual([
      ['A', 2],
      ['B', 2],
    ]);
  });

  it('explains what it cannot read, with the line number', () => {
    const err = (t: string) => () => parseCopybook(t, { systemId: 'x' });
    expect(err('01 R.\n   05 A PIC X OCCURS 1 TO 5 DEPENDING ON N.')).toThrow(/Line 2: .*DEPENDING ON/);
    expect(err('01 R.\n   05 A COMP-1.')).toThrow(/floating point/);
    expect(err('01 R.\n   05 A PIC X(3) COMP-3.')).toThrow(/needs a numeric PIC/);
    expect(err('01 R.\n   05 A PIC X.\n   05 B REDEFINES Z PIC X.')).toThrow(/no item of that name/);
    expect(err('01 R.\n   05 A PIC X.\n   05 B REDEFINES A PIC X(2).')).toThrow(/is larger than A/);
    expect(err('01 R.\n   05 A PIC X')).toThrow(/does not end with a period/);
    expect(err('01 R.\n   05 A PIC X.\n01 S.\n   05 B PIC X.')).toThrow(/2 01-level records/);
    expect(err('01 R.\n   05 A PIC X SIGN LEADING SEPARATE.')).toThrow(/SIGN LEADING SEPARATE is not supported/);
    expect(err('01 R.\n   05 A PIC 9(4) COMP-5.')).toThrow(/native byte order/);
    expect(err('01 R.\n   05 A.')).toThrow(CopybookError);
  });

  it('derives system ids from file names', () => {
    expect(deriveSystemId('legacy/customer.cpy')).toBe('customer');
    expect(deriveSystemId('CUST_MAST.CPY')).toBe('cust-mast');
    expect(deriveSystemId('2024.cpy')).toBe('cb-2024');
  });
});
