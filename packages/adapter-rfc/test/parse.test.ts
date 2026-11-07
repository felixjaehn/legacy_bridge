import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { effectiveClassification, toToolInputSchema, validateIR, type TypeRef } from '@legacy-bridge/ir';
import { describe, expect, it } from 'vitest';
import { classify, deriveTool, parseRfcSignature, type RfcBinding } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const text = readFileSync(join(here, '../../../legacy/purchasing.rfc.json'), 'utf8');
const ir = parseRfcSignature(text, { sourceFile: 'legacy/purchasing.rfc.json' });
const op = (id: string) => ir.operations.find((o) => o.id === id)!;
const fieldsOf = (t: TypeRef | undefined) => (t?.kind === 'object' ? t.fields : []);

const minimal = (fm: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    system: { name: 'Tiny' },
    functionModules: [{ functionModule: 'BAPI_THING_GETLIST', ...fm }],
    ...extra,
  });

describe('RFC signature – purchasing (golden, Req 1)', () => {
  // Regenerate after an intentional change: BRIDGE_UPDATE_GOLDEN=1 pnpm vitest run packages/adapter-rfc
  it('matches the golden IR (test/fixtures/purchasing.ir.json)', () => {
    const golden = join(here, 'fixtures/purchasing.ir.json');
    if (process.env.BRIDGE_UPDATE_GOLDEN) {
      mkdirSync(dirname(golden), { recursive: true });
      writeFileSync(golden, `${JSON.stringify(ir, null, 2)}\n`);
    }
    expect(ir).toEqual(JSON.parse(readFileSync(golden, 'utf8')));
  });

  it('produces a valid IR with a JSON schema per tool', () => {
    expect(validateIR(ir)).toMatchObject({ ok: true });
    expect(ir.system).toMatchObject({ id: 'purchasing', kind: 'rfc', sourceFile: 'legacy/purchasing.rfc.json' });
    for (const o of ir.operations) expect(toToolInputSchema(ir, o)).toHaveProperty('type', 'object');
  });

  it('names tools <system>_<verb>_<object> and classifies by BAPI verb (Req 1.3)', () => {
    expect(ir.operations.map((o) => `${o.toolName}:${effectiveClassification(o)}:${o.supportsDryRun}`)).toEqual([
      'purchasing_list_info_records:read:false',
      'purchasing_get_purchase_order:read:false',
      'purchasing_create_purchase_order:write:true',
    ]);
    expect(classify('BAPI_DEMO_UNKNOWN')).toEqual({ classification: 'critical', source: 'unknown' });
    expect(classify('BAPI_PO_DELETE')).toEqual({ classification: 'critical', source: 'inferred' });
    expect(deriveTool('BAPI_PO_CREATE1')).toBe('create_po');
    expect(deriveTool('BAPI_INFORECORD_GETLIST')).toBe('list_inforecord');
  });

  it('maps ABAP types to IR types and hides TESTRUN from the agent (Req 1.2)', () => {
    const create = op('BAPI_PO_CREATE1');
    expect(create.input.map((f) => `${f.name}:${f.required}`)).toEqual(['POHEADER:true', 'POITEM:true']);
    expect(fieldsOf(create.output).map((f) => f.name)).toEqual(['EXPPURCHASEORDER', 'RETURN']);
    const item = fieldsOf(ir.types.BAPIMEPOITEM);
    expect(item.find((f) => f.name === 'QUANTITY')!.type).toEqual({ kind: 'string', format: 'decimal' });
    expect(item.find((f) => f.name === 'PO_ITEM')!.type).toEqual({ kind: 'string', maxLength: 5 });
    expect(fieldsOf(ir.types.BAPIEINA).find((f) => f.name === 'CREATED_AT')!.type).toEqual({
      kind: 'string',
      format: 'date',
    });
    const b = create.binding as unknown as RfcBinding;
    expect(b).toMatchObject({
      protocol: 'rfc',
      commit: true,
      commitFunction: 'BAPI_TRANSACTION_COMMIT',
      testRun: 'TESTRUN',
      documentNumber: 'EXPPURCHASEORDER',
    });
    expect((op('BAPI_INFORECORD_GETLIST').binding as unknown as RfcBinding).commit).toBe(false);
  });

  it('explains broken signatures in plain English (Req 1.4)', () => {
    expect(() => parseRfcSignature('{ nope')).toThrow(/not valid JSON/);
    expect(() => parseRfcSignature(JSON.stringify({ system: { name: 'x' }, functionModules: [] }))).toThrow(
      /functionModules/,
    );
    expect(() => parseRfcSignature(minimal({ importing: [{ name: 'X', type: 'NOSUCH' }] }))).toThrow(
      /structure NOSUCH, which is not defined/,
    );
    expect(() => parseRfcSignature(minimal({ importing: [{ name: 'X', type: 'CHAR' }] }))).toThrow(/has no length/);
    expect(() =>
      parseRfcSignature(
        JSON.stringify({
          system: { name: 'x' },
          functionModules: [{ functionModule: 'BAPI_TRANSACTION_COMMIT' }],
        }),
      ),
    ).toThrow(/must not be a tool/);
    expect(() => parseRfcSignature(minimal({ testRun: 'TESTRUN' }))).toThrow(/importing parameter of type FLAG/);
    expect(() => parseRfcSignature(minimal({ commit: true }))).toThrow(/Reads are never committed/);
  });
});

describe('RFC signature – data understanding', () => {
  it('gives every field a category; a declared sensitivity keeps its value with source declared', () => {
    const tiny = parseRfcSignature(
      minimal({
        importing: [
          { name: 'IBAN', type: 'CHAR', length: 34, description: 'Payee account' },
          { name: 'PAYEE_REF', type: 'CHAR', length: 10, description: 'Payee reference', sensitivity: 'public' },
        ],
      }),
    );
    const [iban, ref] = tiny.operations[0]!.input;
    expect(iban).toMatchObject({ category: 'bank-account', sensitivity: 'personal', sensitivitySource: 'inferred' });
    expect(ref).toMatchObject({ category: 'identifier', sensitivity: 'public', sensitivitySource: 'declared' });
    for (const f of ir.operations.flatMap((o) => o.input)) expect(f.category, f.name).toBeDefined();
  });
});
