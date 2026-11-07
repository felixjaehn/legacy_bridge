import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BridgeIRSchema,
  effectiveClassification,
  toToolInputSchema,
  toZodInput,
  validateIR,
  type Field,
  type BridgeIR,
  type Operation,
  type TypeRef,
} from '../src/index.ts';

const ident = fc.stringMatching(/^[a-z][a-z0-9_]{0,15}$/);

const leafType: fc.Arbitrary<TypeRef> = fc.oneof(
  fc.record({
    kind: fc.constant('string' as const),
    maxLength: fc.option(fc.integer({ min: 1, max: 255 }), { nil: undefined }),
  }),
  fc.record({ kind: fc.constant('integer' as const) }),
  fc.record({
    kind: fc.constant('number' as const),
    precision: fc.option(fc.integer({ min: 1, max: 31 }), { nil: undefined }),
    scale: fc.option(fc.integer({ min: 0, max: 14 }), { nil: undefined }),
  }),
  fc.record({ kind: fc.constant('boolean' as const) }),
);

const typeRef: fc.Arbitrary<TypeRef> = fc.oneof(
  leafType,
  fc.record({ kind: fc.constant('array' as const), items: leafType }),
);

const field: fc.Arbitrary<Field> = fc.record({
  name: ident,
  type: typeRef,
  required: fc.boolean(),
  key: fc.boolean(),
  sensitivity: fc.constantFrom('public', 'internal', 'personal', 'secret'),
});

const operation = (i: number): fc.Arbitrary<Operation> =>
  fc.record({
    id: fc.constant(`op${i}`),
    toolName: fc.constant(`tool_${i}`),
    title: fc.string({ maxLength: 20 }),
    description: fc.string({ maxLength: 40 }),
    classification: fc.constantFrom('read', 'write', 'critical'),
    classificationSource: fc.constantFrom('inferred', 'confirmed', 'unknown'),
    input: fc.uniqueArray(field, { selector: (f) => f.name, maxLength: 5 }),
    output: typeRef,
    supportsDryRun: fc.boolean(),
    binding: fc.dictionary(ident, fc.oneof(fc.string(), fc.integer(), fc.boolean()), { maxKeys: 3 }),
  });

const irArb: fc.Arbitrary<BridgeIR> = fc.integer({ min: 0, max: 4 }).chain((n) =>
  fc.record({
    irVersion: fc.constant('1' as const),
    system: fc.record({
      id: ident,
      kind: fc.constantFrom('odata', 'soap', 'rfc', 'copybook', 'echo'),
      name: fc.string({ minLength: 1, maxLength: 20 }),
      sourceHash: fc.stringMatching(/^[0-9a-f]{64}$/),
    }),
    types: fc.constant({}),
    operations: fc.tuple(...Array.from({ length: n }, (_, i) => operation(i))),
  }),
);

const sample: BridgeIR = {
  irVersion: '1',
  system: { id: 'inforecord', kind: 'odata', name: 'Purchasing info records', sourceHash: 'a'.repeat(64) },
  types: {},
  operations: [
    {
      id: 'A_PurchasingInfoRecord.list',
      toolName: 'inforecord_list_info_records',
      title: 'List info records',
      description: 'List purchasing info records',
      classification: 'read',
      classificationSource: 'inferred',
      input: [
        {
          name: 'Supplier',
          type: { kind: 'string', maxLength: 10 },
          required: true,
          key: false,
          sensitivity: 'internal',
        },
        {
          name: 'Material',
          type: { kind: 'string', maxLength: 40 },
          required: false,
          key: false,
          sensitivity: 'public',
        },
      ],
      output: { kind: 'array', items: { kind: 'object', fields: [] } },
      paging: { style: 'skiptoken', defaultPageSize: 50 },
      supportsDryRun: false,
      binding: { entitySet: 'A_PurchasingInfoRecord', method: 'GET' },
    },
  ],
};

describe('Bridge IR', () => {
  it('roundtrips any valid IR through JSON unchanged (Req 1.4)', () => {
    fc.assert(
      fc.property(irArb, (ir) => {
        const parsed = BridgeIRSchema.parse(JSON.parse(JSON.stringify(ir)));
        expect(JSON.parse(JSON.stringify(parsed))).toEqual(JSON.parse(JSON.stringify(ir)));
      }),
      { numRuns: 200 },
    );
  });

  it('turns any unknown classification into critical (Req 2.1)', () => {
    fc.assert(
      fc.property(
        fc.string().filter((s) => !['read', 'write', 'critical'].includes(s)),
        (cls) => {
          const raw = structuredClone(sample) as unknown as { operations: Array<Record<string, unknown>> };
          raw.operations[0]!.classification = cls;
          expect(BridgeIRSchema.parse(raw).operations[0]!.classification).toBe('critical');
        },
      ),
    );
    const raw = structuredClone(sample) as unknown as { operations: Array<Record<string, unknown>> };
    delete raw.operations[0]!.classification;
    expect(BridgeIRSchema.parse(raw).operations[0]!.classification).toBe('critical');
  });

  it('treats operations with unknown classification source as critical (Req 2.2)', () => {
    const op = { ...sample.operations[0]!, classificationSource: 'unknown' as const };
    expect(effectiveClassification(op)).toBe('critical');
    expect(effectiveClassification(sample.operations[0]!)).toBe('read');
  });

  it('builds JSON Schema with required fields and paging params (Req 3.1–3.3)', () => {
    const js = toToolInputSchema(sample, sample.operations[0]!) as {
      properties: Record<string, unknown>;
      required: string[];
    };
    expect(js.required).toEqual(['Supplier']);
    expect(Object.keys(js.properties)).toEqual(expect.arrayContaining(['Supplier', 'Material', 'cursor', 'pageSize']));
    const zod = toZodInput(sample, sample.operations[0]!);
    expect(zod.safeParse({ Supplier: '100000' }).success).toBe(true);
    expect(zod.safeParse({ Supplier: 'x'.repeat(11) }).success).toBe(false);
    expect(zod.safeParse({}).success).toBe(false);
  });

  it('reports duplicate and malformed tool names with paths (Req 4.2, 4.3)', () => {
    const bad = structuredClone(sample);
    bad.operations.push({ ...bad.operations[0]!, id: 'dup' });
    bad.operations.push({ ...bad.operations[0]!, id: 'x', toolName: 'Not Snake' });
    const r = validateIR(bad);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.problems.join('\n')).toMatch(/duplicate tool name "inforecord_list_info_records"/);
    expect(r.problems.join('\n')).toMatch(/operations\.2\.toolName/);
  });

  it('reports unresolvable type references', () => {
    const bad = structuredClone(sample);
    bad.operations[0]!.output = { kind: 'ref', name: 'Missing' };
    const r = validateIR(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join()).toMatch(/unknown type "Missing"/);
  });
});
