import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CONFIDENCE_THRESHOLD,
  DATA_CATEGORIES,
  BridgeIRSchema,
  SENSITIVITIES,
  effectiveSensitivity,
  guessSensitivity,
  inferField,
  operationFields,
  type Field,
  type BridgeIR,
  type Sensitivity,
} from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const rank = (s: Sensitivity) => SENSITIVITIES.indexOf(s);
const str = { kind: 'string' } as const;

// The heuristic before data understanding, copied verbatim: the new rules must never be weaker.
const OLD_PERSONAL =
  /(iban|bank|account.?holder|email|e.?mail|phone|mobile|fax|tax.?(id|number)|vat|birth|salary|wage|passport|social.?security|ssn|personal|private)/i;
const OLD_SECRET = /(password|passwd|secret|pin\b|token|credential)/i;
const oldGuess = (name: string, label?: string): Sensitivity => {
  const s = `${name} ${label ?? ''}`;
  return OLD_SECRET.test(s) ? 'secret' : OLD_PERSONAL.test(s) ? 'personal' : 'internal';
};

describe('inferField – rule table', () => {
  it.each([
    ['Iban', undefined, 'bank-account', 'personal'],
    ['BANK-IBAN', 'BANK-IBAN', 'bank-account', 'personal'],
    ['GrossSalary', undefined, 'compensation', 'personal'],
    ['net_pay', undefined, 'compensation', 'personal'],
    ['EmailAddress', undefined, 'contact', 'personal'],
    ['Password', undefined, 'credential', 'secret'],
    ['apiToken', undefined, 'credential', 'secret'],
    ['DateOfBirth', undefined, 'birth-date', 'personal'],
    ['FirstName', undefined, 'person-name', 'personal'],
    ['Street', undefined, 'address', 'personal'],
    ['TaxNumber', undefined, 'tax-id', 'personal'],
    ['Currency', undefined, 'currency', 'internal'],
    ['OrderQuantity', undefined, 'quantity', 'internal'],
    ['NetPriceAmount', undefined, 'amount', 'internal'],
  ] as const)('%s → %s / %s', (name, label, category, sensitivity) => {
    const r = inferField(name, label, str);
    expect(r).toMatchObject({ category, sensitivity, source: 'inferred' });
    expect(r.confidence).toBeGreaterThanOrEqual(CONFIDENCE_THRESHOLD);
  });

  it('marks an ambiguous name as person-name with low confidence', () => {
    const r = inferField('Name', undefined, str);
    expect(r).toMatchObject({ category: 'person-name', sensitivity: 'personal' });
    expect(r.confidence).toBeLessThan(CONFIDENCE_THRESHOLD);
  });

  it('uses type hints and leaves plain fields internal', () => {
    expect(inferField('ValidFrom', undefined, { kind: 'string', format: 'date' }).category).toBe('date');
    expect(inferField('Material', undefined, str)).toMatchObject({ category: 'other', sensitivity: 'internal' });
    expect(inferField('Plant', undefined, str, { key: true }).category).toBe('identifier');
  });

  it('lets a sap:semantics annotation decide (declared, confidence 1)', () => {
    expect(inferField('Mail', undefined, str, { sapSemantics: 'email;type=work' })).toEqual({
      category: 'contact',
      sensitivity: 'personal',
      confidence: 1,
      source: 'declared',
    });
    expect(inferField('Waers', undefined, str, { sapSemantics: 'currency-code' })).toMatchObject({
      category: 'currency',
      sensitivity: 'internal',
      source: 'declared',
    });
    // unknown annotation values fall back to the words
    expect(inferField('Iban', undefined, str, { sapSemantics: 'whatever' }).source).toBe('inferred');
  });

  it('PBT: never weaker than the old heuristic; guessSensitivity is a thin wrapper', () => {
    const word = fc.constantFrom(
      'iban',
      'Bank',
      'email',
      'E_Mail',
      'phone',
      'fax',
      'TaxId',
      'vat',
      'birth',
      'Salary',
      'wage',
      'passport',
      'ssn',
      'personal',
      'private',
      'password',
      'secret',
      'pin',
      'token',
      'credential',
      'name',
      'material',
      'price',
      'plant',
      'note',
      'Currency',
      'qty',
      'x',
      '_',
      '-',
      'Account Holder',
    );
    fc.assert(
      fc.property(
        fc.array(word, { minLength: 1, maxLength: 4 }),
        fc.option(fc.array(word, { maxLength: 3 })),
        (n, l) => {
          const name = n.join('');
          const label = l?.join(' ');
          const r = inferField(name, label, str);
          expect(rank(r.sensitivity)).toBeGreaterThanOrEqual(rank(oldGuess(name, label)));
          expect(guessSensitivity(name, label)).toBe(r.sensitivity);
          expect(DATA_CATEGORIES).toContain(r.category);
          expect(r.confidence).toBeGreaterThanOrEqual(0);
          expect(r.confidence).toBeLessThanOrEqual(1);
        },
      ),
      { numRuns: 500 },
    );
  });
});

const fieldArb: fc.Arbitrary<Field> = fc.record(
  {
    name: fc.stringMatching(/^[A-Za-z][A-Za-z0-9_]{0,15}$/),
    type: fc.constant(str),
    required: fc.boolean(),
    key: fc.boolean(),
    sensitivity: fc.constantFrom(...SENSITIVITIES),
    sensitivitySource: fc.constantFrom('inferred', 'declared', 'confirmed'),
    confidence: fc.double({ min: 0, max: 1, noNaN: true }),
    category: fc.constantFrom(...DATA_CATEGORIES),
  },
  { requiredKeys: ['name', 'type', 'required', 'key', 'sensitivity'] },
);

describe('effectiveSensitivity – unconfirmed means strict', () => {
  it('PBT: never weaker than the stored sensitivity; low-confidence inferred fields are at least personal', () => {
    fc.assert(
      fc.property(fieldArb, (f) => {
        const e = effectiveSensitivity(f);
        expect(rank(e)).toBeGreaterThanOrEqual(rank(f.sensitivity));
        const inferred = (f.sensitivitySource ?? 'inferred') === 'inferred';
        const confidence = f.confidence ?? inferField(f.name, f.title, f.type).confidence;
        if (inferred && confidence < CONFIDENCE_THRESHOLD) expect(rank(e)).toBeGreaterThanOrEqual(rank('personal'));
      }),
      { numRuns: 500 },
    );
  });

  it('PBT: personal-looking names stay personal or stricter, whatever was stored, until a human confirms', () => {
    const personalName = fc
      .tuple(fc.constantFrom('', 'Customer', 'Supplier', 'X'), fc.constantFrom('Name', 'Iban', 'Email', 'Note'))
      .map(([a, b]) => a + b);
    fc.assert(
      fc.property(
        personalName,
        fc.constantFrom<Sensitivity>('public', 'internal'),
        fc.option(fc.constantFrom('inferred' as const), { nil: undefined }),
        (name, stored, source) => {
          const inf = inferField(name, undefined, str);
          const f: Field = {
            name,
            type: str,
            required: false,
            key: false,
            sensitivity: stored,
            ...(source ? { sensitivitySource: source, confidence: inf.confidence } : {}),
          };
          const e = effectiveSensitivity(f);
          expect(rank(e)).toBeGreaterThanOrEqual(rank(inf.sensitivity));
          if (inf.sensitivity === 'personal' || inf.confidence < CONFIDENCE_THRESHOLD)
            expect(['personal', 'secret']).toContain(e);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('a human confirmation is the only way to relax a field', () => {
    const name: Field = {
      name: 'Name',
      type: str,
      required: false,
      key: false,
      sensitivity: 'personal',
      confidence: 0.5,
    };
    expect(effectiveSensitivity(name)).toBe('personal');
    expect(effectiveSensitivity({ ...name, sensitivity: 'internal' })).toBe('personal');
    expect(effectiveSensitivity({ ...name, sensitivity: 'internal', sensitivitySource: 'confirmed' })).toBe('internal');
  });
});

describe('backwards compatibility', () => {
  it('every committed ir.json and a minimal old-style field still validate unchanged', () => {
    const gen = join(here, '../../../generated');
    for (const d of readdirSync(gen)) {
      let raw: string;
      try {
        raw = readFileSync(join(gen, d, 'ir.json'), 'utf8');
      } catch {
        continue;
      }
      expect(BridgeIRSchema.safeParse(JSON.parse(raw)).success, d).toBe(true);
    }
    const old = {
      irVersion: '1',
      system: { id: 'old', kind: 'echo', name: 'Old', sourceHash: 'b'.repeat(64) },
      operations: [
        {
          id: 'o',
          toolName: 'old_get',
          title: '',
          description: '',
          classification: 'read',
          classificationSource: 'inferred',
          input: [{ name: 'Iban', type: str, sensitivity: 'personal' }],
          output: str,
        },
      ],
    };
    const parsed = BridgeIRSchema.parse(old);
    expect(parsed.operations[0]!.input[0]).toEqual({
      name: 'Iban',
      type: str,
      required: false,
      key: false,
      sensitivity: 'personal',
    });
  });

  it('rejects unknown categories and confidences outside 0..1', () => {
    const f = (extra: Record<string, unknown>) => ({
      irVersion: '1',
      system: { id: 'x', kind: 'echo', name: 'X', sourceHash: 'c'.repeat(64) },
      operations: [
        {
          id: 'o',
          toolName: 'x_get',
          title: '',
          description: '',
          classification: 'read',
          input: [{ name: 'A', type: str, ...extra }],
          output: str,
        },
      ],
    });
    expect(BridgeIRSchema.safeParse(f({ category: 'gossip' })).success).toBe(false);
    expect(BridgeIRSchema.safeParse(f({ confidence: 1.5 })).success).toBe(false);
    expect(BridgeIRSchema.safeParse(f({ semantics: { currencyField: 'Waers' }, category: 'amount' })).success).toBe(
      true,
    );
  });
});

describe('operationFields', () => {
  it('lists input and output fields with paths, following refs and arrays without looping', () => {
    const ir: BridgeIR = BridgeIRSchema.parse({
      irVersion: '1',
      system: { id: 's', kind: 'echo', name: 'S', sourceHash: 'd'.repeat(64) },
      types: {
        Person: {
          kind: 'object',
          fields: [
            { name: 'Iban', type: str },
            { name: 'Bank', type: { kind: 'object', fields: [{ name: 'Bic', type: str }] } },
            { name: 'Boss', type: { kind: 'ref', name: 'Person' } },
          ],
        },
      },
      operations: [
        {
          id: 'p.list',
          toolName: 's_list',
          title: '',
          description: '',
          classification: 'read',
          input: [{ name: 'Id', type: str }],
          output: { kind: 'array', items: { kind: 'ref', name: 'Person' } },
        },
      ],
    });
    const paths = operationFields(ir, ir.operations[0]!).map((x) => `${x.direction}:${x.path}`);
    expect(paths).toEqual([
      'input:input.Id',
      'output:output.Iban',
      'output:output.Bank',
      'output:output.Bank.Bic',
      'output:output.Boss',
    ]);
  });
});
