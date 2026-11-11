/** Input field lists of app tools -> zod/v4 schemas: unit cases and property-based tests. */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fieldSensitivity, fieldsToZod, isIsoDate, signedPercent, type FieldSpec } from '../src/index.ts';

describe('field list -> zod', () => {
  const fields: FieldSpec[] = [
    { name: 'sku', type: 'string', pattern: '^[A-Z]{2}-\\d{3}$', sensitivity: 'internal' },
    { name: 'qty', type: 'integer', min: 1, max: '$settings.maxQty', sensitivity: 'public' },
    { name: 'when', type: 'date', optional: true },
    { name: 'reason', type: 'enum', enum: ['A', 'B'], default: 'A' },
    {
      name: 'lines',
      type: 'array',
      max: 2,
      optional: true,
      items: { type: 'object', fields: [{ name: 'who', type: 'string', sensitivity: 'personal' }] },
    },
  ];
  const schema = fieldsToZod(fields, { maxQty: 10 });

  it('accepts valid input, fills defaults and adds bridge_intent', () => {
    expect(schema.parse({ sku: 'AB-100', qty: 3, bridge_intent: 'why' })).toEqual({
      sku: 'AB-100',
      qty: 3,
      reason: 'A',
      bridge_intent: 'why',
    });
    expect(Object.keys(schema.shape)).toEqual(['sku', 'qty', 'when', 'reason', 'lines', 'bridge_intent']);
  });

  it('refuses values outside the declared constraints', () => {
    for (const bad of [
      { sku: 'ab-100', qty: 3 },
      { sku: 'AB-100', qty: 11 },
      { sku: 'AB-100', qty: 1.5 },
      { sku: 'AB-100', qty: 1, when: '6.11.2026' },
      { sku: 'AB-100', qty: 1, when: '2026-02-30' },
      { sku: 'AB-100', qty: 1, when: '2026-13-01' },
      { sku: 'AB-100', qty: 1, reason: 'C' },
      { sku: 'AB-100', qty: 1, lines: [{ who: 'a' }, { who: 'b' }, { who: 'c' }] },
    ])
      expect(schema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it('reports the strictest sensitivity per top-level field; an undeclared field counts as personal', () => {
    expect(fieldSensitivity(fields)).toEqual({
      sku: 'internal',
      qty: 'public',
      when: 'personal',
      reason: 'personal',
      lines: 'personal',
    });
    // A sensitivity declared on a container covers what is nested in it, unless a nested field is stricter.
    expect(
      fieldSensitivity([
        { name: 'a', type: 'array', sensitivity: 'internal', items: { type: 'string' } },
        {
          name: 'b',
          type: 'object',
          sensitivity: 'internal',
          fields: [{ name: 'x', type: 'string', sensitivity: 'secret' }],
        },
        { name: 'c', type: 'object', fields: [{ name: 'x', type: 'string', sensitivity: 'public' }] },
        {
          name: 'd',
          type: 'object',
          fields: [
            { name: 'x', type: 'string', sensitivity: 'public' },
            { name: 'y', type: 'string' },
          ],
        },
      ]),
    ).toEqual({ a: 'internal', b: 'secret', c: 'public', d: 'personal' });
  });

  it('the date type accepts calendar dates only', () => {
    const date = fieldsToZod([{ name: 'd', type: 'date' }], {}, { intent: false });
    expect(date.safeParse({ d: '2028-02-29' }).success).toBe(true);
    for (const d of ['2026-02-30', '2027-02-29', '2026-04-31', '2026-00-10', '2026-1-01'])
      expect(date.safeParse({ d }).success, d).toBe(false);
    expect(signedPercent(0.1234)).toBe('+12.3 %');
    expect(signedPercent(-0.05)).toBe('-5.0 %');
  });

  it('a bound that references a missing setting is a plain-English error', () => {
    expect(() => fieldsToZod([{ name: 'n', type: 'number', max: '$settings.nope' }], {})).toThrow(
      /does not resolve to a number. Set it in "settings"/,
    );
  });
});

describe('field list -> zod – properties', () => {
  it('a date is accepted exactly when it is a real calendar day (isIsoDate agrees with Date)', () => {
    const date = fieldsToZod([{ name: 'd', type: 'date' }], {}, { intent: false });
    fc.assert(
      fc.property(
        fc.integer({ min: 1000, max: 9999 }),
        fc.integer({ min: 0, max: 13 }),
        fc.integer({ min: 0, max: 32 }),
        (y, m, d) => {
          const s = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          const real = m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
          expect(isIsoDate(s)).toBe(real);
          expect(date.safeParse({ d: s }).success).toBe(real);
        },
      ),
    );
  });

  const bounds = fc
    .tuple(fc.integer({ min: -1000, max: 1000 }), fc.integer({ min: 0, max: 1000 }))
    .map(([lo, span]) => [lo, lo + span] as const);

  it('numbers and integers the schema accepts lie within min and max', () => {
    fc.assert(
      fc.property(bounds, fc.boolean(), fc.double({ noNaN: true }), ([min, max], int, v) => {
        const s = fieldsToZod([{ name: 'v', type: int ? 'integer' : 'number', min, max }], {}, { intent: false });
        const r = s.safeParse({ v });
        if (r.success) {
          expect(v).toBeGreaterThanOrEqual(min);
          expect(v).toBeLessThanOrEqual(max);
          if (int) expect(Number.isInteger(v)).toBe(true);
        } else expect(v < min || v > max || (int && !Number.isInteger(v))).toBe(true);
      }),
    );
  });

  it('strings the schema accepts have the declared length and match the pattern', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 5 }),
        fc.integer({ min: 0, max: 10 }),
        fc.string({ maxLength: 20 }),
        (min, span, v) => {
          const max = min + span;
          const s = fieldsToZod([{ name: 'v', type: 'string', min, max, pattern: '^[a-m]*$' }], {}, { intent: false });
          const ok = s.safeParse({ v }).success;
          expect(ok).toBe(v.length >= min && v.length <= max && /^[a-m]*$/.test(v));
        },
      ),
    );
  });

  it('enums accept exactly their values; optional fields may be left out', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.string({ minLength: 1, maxLength: 4 }), { minLength: 1, maxLength: 5 }),
        fc.string({ maxLength: 4 }),
        (values, v) => {
          const s = fieldsToZod([{ name: 'e', type: 'enum', enum: values, optional: true }], {}, { intent: false });
          expect(s.safeParse({ e: v }).success).toBe(values.includes(v));
          expect(s.safeParse({}).success).toBe(true);
        },
      ),
    );
  });

  it('arrays the schema accepts respect the item count', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 3 }), fc.array(fc.boolean(), { maxLength: 6 }), (max, v) => {
        const s = fieldsToZod([{ name: 'a', type: 'array', max, items: { type: 'boolean' } }], {}, { intent: false });
        expect(s.safeParse({ a: v }).success).toBe(v.length <= max);
      }),
    );
  });
});
