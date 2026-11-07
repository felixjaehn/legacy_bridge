import type { Field, BridgeIR, TypeRef } from '@legacy-bridge/ir';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decodeFields, encodeFields, encodeScalar, escapeXml, xmlParser, type XmlNode } from '../src/index.ts';

const f = (name: string, type: TypeRef, required = true): Field => ({
  name,
  type,
  required,
  key: false,
  sensitivity: 'internal',
});

const types: BridgeIR['types'] = {
  Line: {
    kind: 'object',
    fields: [
      f('sku', { kind: 'string', maxLength: 20 }),
      f('qty', { kind: 'integer' }),
      f('note', { kind: 'string' }, false),
    ],
  },
};

/** One schema that covers every XSD kind the adapter maps: strings, ints, decimals, doubles, booleans, dates, arrays. */
const FIELDS: Field[] = [
  f('text', { kind: 'string' }),
  f('short', { kind: 'string', maxLength: 5 }, false),
  f('count', { kind: 'integer', min: -2147483648, max: 2147483647 }),
  f('amount', { kind: 'string', format: 'decimal' }),
  f('ratio', { kind: 'number' }, false),
  f('flag', { kind: 'boolean' }),
  f('day', { kind: 'string', format: 'date' }),
  f('at', { kind: 'string', format: 'datetime' }, false),
  f('tags', { kind: 'array', items: { kind: 'string' } }),
  f('lines', { kind: 'array', items: { kind: 'ref', name: 'Line' } }, false),
  f('nested', { kind: 'object', fields: [f('inner', { kind: 'string' }), f('n', { kind: 'integer' }, false)] }, false),
];

/** Strings XML 1.0 can carry, with the special characters over-represented. */
const special = fc.constantFrom('<', '>', '&', '"', "'", '\r', '\n', '\t', ' ', ']]>', '&amp;', '<!--', 'ü', '€', '😱');
const xmlChar = fc
  .string({ unit: 'binary', maxLength: 3 })
  .filter((s) => !/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(s));
const xmlString = (maxLength = 30) =>
  fc.array(fc.oneof(special, xmlChar), { maxLength: 10 }).map((p) => [...p.join('')].slice(0, maxLength).join(''));
const date = fc
  .date({ min: new Date('1900-01-01T00:00:00Z'), max: new Date('2999-12-31T00:00:00Z'), noInvalidDate: true })
  .map((d) => d.toISOString());
const decimal = fc
  .tuple(fc.boolean(), fc.bigInt({ min: 0n, max: 10n ** 20n }), fc.option(fc.nat({ max: 999999 }), { nil: undefined }))
  .map(([neg, int, frac]) => `${neg ? '-' : ''}${int}${frac === undefined ? '' : `.${frac}`}`);
const line = fc.record({ sku: xmlString(20), qty: fc.integer(), note: xmlString() }, { requiredKeys: ['sku', 'qty'] });

const value = fc.record(
  {
    text: xmlString(),
    short: xmlString(5),
    count: fc.integer(),
    amount: decimal,
    ratio: fc.double(),
    flag: fc.boolean(),
    day: date.map((d) => d.slice(0, 10)),
    at: date,
    tags: fc.array(xmlString(), { maxLength: 4 }),
    lines: fc.array(line, { minLength: 1, maxLength: 3 }),
    nested: fc.record({ inner: xmlString(), n: fc.integer() }, { requiredKeys: ['inner'] }),
  },
  { requiredKeys: ['text', 'count', 'amount', 'flag', 'day', 'tags'] },
);

function roundtrip(fields: Field[], v: Record<string, unknown>, prefix = ''): unknown {
  const xml = `<root xmlns:tns="urn:t">${encodeFields(fields, v, { types, prefix })}</root>`;
  const doc = xmlParser.parse(xml) as { root: XmlNode };
  return decodeFields(fields, doc.root, { types });
}

describe('XSD value <-> XML roundtrip (PBT, Req 2.1)', () => {
  it('decodes exactly what it encoded, for every kind and XML special characters', () => {
    fc.assert(
      fc.property(value, fc.constantFrom('', 'tns:'), (v, prefix) => {
        expect(roundtrip(FIELDS, v, prefix)).toEqual(v);
      }),
      { numRuns: 300 },
    );
  });

  it('keeps leading/trailing whitespace, CR and CDATA-like text in strings', () => {
    const v = { text: '  a\r\nb ]]> <x/> &lt; ', count: 0, amount: '-0.50', flag: false, day: '2026-12-01', tags: [] };
    expect(roundtrip(FIELDS, v)).toEqual(v);
  });

  it('roundtrips doubles including -0, infinities and NaN', () => {
    for (const ratio of [-0, Infinity, -Infinity, NaN, 1e21, 5e-324, -1.5]) {
      const v = { text: '', count: 1, amount: '1', flag: true, day: '2026-01-01', tags: ['x'], ratio };
      expect((roundtrip(FIELDS, v) as { ratio: number }).ratio).toBe(ratio);
    }
  });
});

describe('XML escaping and validation', () => {
  it('escapes the five XML special characters and CR', () => {
    expect(escapeXml(`<a href="x">&'\r`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&apos;&#13;');
  });

  it('writes fields in schema order, arrays as repeated elements and omits absent optionals', () => {
    const xml = encodeFields(
      FIELDS,
      {
        tags: ['b', 'a'],
        day: '2026-12-01',
        flag: true,
        amount: '12.50',
        count: 7,
        text: 'x',
      },
      { types, prefix: 'tns:' },
    );
    expect(xml).toBe(
      '<tns:text>x</tns:text><tns:count>7</tns:count><tns:amount>12.50</tns:amount><tns:flag>true</tns:flag>' +
        '<tns:day>2026-12-01</tns:day><tns:tags>b</tns:tags><tns:tags>a</tns:tags>',
    );
  });

  it.each([
    [{ kind: 'string' }, 'a\u0001b', 'control character'],
    [{ kind: 'string', maxLength: 3 }, 'abcd', 'longer than 3 characters'],
    [{ kind: 'string', format: 'date' }, '01.12.2026', 'expected a date like 2026-12-01'],
    [{ kind: 'string', format: 'decimal' }, '12,50', 'expected a decimal number like 12.50'],
    [{ kind: 'integer' }, 1.5, 'expected a whole number'],
    [{ kind: 'integer', max: 100 }, 101, 'must be at most 100'],
    [{ kind: 'boolean' }, 'yes', 'expected true or false'],
  ] as Array<[TypeRef, unknown, string]>)('refuses %j value %j with a plain-English error', (t, v, msg) => {
    expect(() => encodeScalar(t, v, 'field')).toThrow(msg);
  });

  it('names missing required and unknown fields', () => {
    expect(() => encodeFields(FIELDS, { text: 'x' }, { types })).toThrow('Field count: is required');
    expect(() => encodeFields([f('a', { kind: 'string' })], { a: 'x', b: 1 }, { types })).toThrow(
      'unknown field(s) b. Allowed: a',
    );
  });

  it('refuses values the system sends that do not match the declared type', () => {
    const doc = xmlParser.parse('<r><count>seven</count></r>') as { r: XmlNode };
    expect(() => decodeFields([f('count', { kind: 'integer' })], doc.r, { types })).toThrow(
      'Field count: the system sent "seven" where a whole number was expected.',
    );
  });
});
