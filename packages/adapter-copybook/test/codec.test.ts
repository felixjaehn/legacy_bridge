/**
 * Record codec: PBT encode/decode roundtrip over PIC shapes, usages and both encodings, plus known byte patterns
 * and the plain-English errors for overflow and scale (Req 2).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  decodeRecord,
  encodeRecord,
  fromUnscaled,
  parseCopybookLayout,
  type Encoding,
  type LayoutItem,
} from '../src/index.ts';

type Usage = 'display' | 'packed' | 'binary';
const USAGE_CLAUSE: Record<Usage, string> = { display: '', packed: ' COMP-3', binary: ' COMP' };

function pic(digits: number, scale: number, signed: boolean): string {
  const int = digits - scale;
  return `${signed ? 'S' : ''}${int ? `9(${int})` : ''}${scale ? `V9(${scale})` : ''}`;
}

/** A one-field record "01 R. 05 V PIC ... ." and its layout item. */
function single(p: string, usage: Usage): { layout: LayoutItem; item: LayoutItem } {
  const layout = parseCopybookLayout(`01 R.\n   05 V PIC ${p}${USAGE_CLAUSE[usage]}.\n`)[0]!;
  return { layout, item: layout.children![0]! };
}

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex').toUpperCase();
const enc = (p: string, usage: Usage, v: unknown, e: Encoding = 'ebcdic') =>
  hex(encodeRecord(single(p, usage).layout, { v }, e));

const shape = fc
  .record({
    usage: fc.constantFrom<Usage>('display', 'packed', 'binary'),
    digits: fc.integer({ min: 1, max: 31 }),
    signed: fc.boolean(),
    encoding: fc.constantFrom<Encoding>('ebcdic', 'ascii'),
  })
  .map((s) => ({ ...s, digits: s.usage === 'binary' ? Math.min(s.digits, 18) : s.digits }))
  .chain((s) => fc.record({ scale: fc.integer({ min: 0, max: s.digits }) }).map((x) => ({ ...s, ...x })));

describe('numeric roundtrip (PBT, Req 2.1)', () => {
  it('decode(encode(v)) == v for any PIC, usage, sign, scale and encoding, incl. negative COMP-3', () => {
    fc.assert(
      fc.property(
        shape.chain((s) => {
          const max = 10n ** BigInt(s.digits) - 1n;
          const edges = [0n, max, ...(s.signed ? [-max, -1n] : [1n])];
          return fc
            .oneof(fc.constantFrom(...edges), fc.bigInt({ min: s.signed ? -max : 0n, max }))
            .map((u) => ({ ...s, u }));
        }),
        ({ usage, digits, scale, signed, encoding, u }) => {
          const { layout, item } = single(pic(digits, scale, signed), usage);
          const value = fromUnscaled(u, item);
          const bytes = encodeRecord(layout, { v: value }, encoding);
          expect(bytes).toHaveLength(layout.size);
          expect(decodeRecord(layout, bytes, encoding)).toEqual({ v: value });
          if (usage === 'packed' && u < 0n) expect(bytes.at(-1)! & 0xf).toBe(0xd);
        },
      ),
      { numRuns: 500 },
    );
  });

  it('accepts numbers and strings with extra trailing zeros, and treats -0 as 0', () => {
    const { layout } = single('S9(5)V99', 'packed');
    const d = (v: unknown) => decodeRecord(layout, encodeRecord(layout, { v }, 'ebcdic'), 'ebcdic').v;
    expect(d(12.5)).toBe('12.50');
    expect(d('+00012.5000')).toBe('12.50');
    expect(d('-0')).toBe('0.00');
    expect(d('.5')).toBe('0.50');
  });
});

describe('known byte patterns (Req 2.2)', () => {
  it('COMP-3: digits in nibbles, sign C / D / F', () => {
    expect(enc('S9(5)V99', 'packed', '-123.45')).toBe('0012345D');
    expect(enc('S9(5)V99', 'packed', '123.45')).toBe('0012345C');
    expect(enc('9(3)', 'packed', 7)).toBe('007F');
    expect(enc('S9(31)', 'packed', `-${'9'.repeat(31)}`)).toBe(`${'99'.repeat(15)}9D`);
  });

  it('COMP: big-endian two-complement in 2, 4 or 8 bytes', () => {
    expect(enc('9(4)', 'binary', 1234)).toBe('04D2');
    expect(enc('S9(4)', 'binary', -2)).toBe('FFFE');
    expect(enc('S9(9)', 'binary', -1)).toBe('FFFFFFFF');
    expect(enc('9(18)', 'binary', '999999999999999999')).toBe('0DE0B6B3A763FFFF');
  });

  it('zoned DISPLAY: trailing overpunch sign in EBCDIC and ASCII', () => {
    expect(enc('S9(3)', 'display', -123)).toBe('F1F2D3');
    expect(enc('S9(3)', 'display', 120)).toBe('F1F2C0');
    expect(enc('9(3)', 'display', 120)).toBe('F1F2F0');
    expect(Buffer.from(encodeRecord(single('S9(3)', 'display').layout, { v: -123 }, 'ascii')).toString()).toBe('12L');
    // GnuCOBOL writes negative ASCII zoned digits as p..y; reading accepts them.
    expect(decodeRecord(single('S9(3)', 'display').layout, Buffer.from('12s'), 'ascii')).toEqual({ v: -123 });
  });

  it('alphanumeric: padded with spaces, trailing spaces trimmed on read', () => {
    const layout = parseCopybookLayout('01 R.\n   05 NAME PIC X(6).\n')[0]!;
    expect(hex(encodeRecord(layout, { name: 'Ab' }, 'ebcdic'))).toBe('C18240404040');
    expect(decodeRecord(layout, encodeRecord(layout, { name: ' Ab' }, 'ascii'), 'ascii')).toEqual({ name: ' Ab' });
  });
});

describe('plain-English errors (Req 2.3)', () => {
  const { layout } = single('S9(3)V99', 'packed');
  const put = (v: unknown) => encodeRecord(layout, { v }, 'ebcdic');

  it('refuses values that overflow the picture instead of truncating them', () => {
    expect(() => put('1000.00')).toThrow(
      'V (v): 1000.00 does not fit PIC S9(3)V99 COMP-3 (at most 3 digits before the decimal point).',
    );
    expect(() => put(-1000)).toThrow(/does not fit/);
  });

  it('refuses more decimals than the scale instead of rounding them', () => {
    expect(() => put('1.234')).toThrow(
      'V (v): 1.234 has 3 decimal places, but PIC S9(3)V99 COMP-3 allows 2. Round the value first.',
    );
  });

  it('refuses negative values for unsigned fields, junk and text that is too long', () => {
    const u = single('9(3)', 'display').layout;
    expect(() => encodeRecord(u, { v: -1 }, 'ascii')).toThrow(/is negative, but PIC 9\(3\) has no sign/);
    expect(() => put('12,5')).toThrow(/is not a number/);
    expect(() => put(1e21)).toThrow(/Pass it as a decimal string/);
    const x = parseCopybookLayout('01 R.\n   05 NAME PIC X(3).\n')[0]!;
    expect(() => encodeRecord(x, { name: 'Hello' }, 'ascii')).toThrow(
      'NAME (name): "Hello" has 5 characters, but PIC X(3) holds 3.',
    );
    expect(() => encodeRecord(x, { nmae: 'G' }, 'ascii')).toThrow('record has no field "nmae". Known fields: name.');
  });

  it('reports damaged bytes when reading', () => {
    expect(() => decodeRecord(layout, Uint8Array.of(0x12, 0x3a, 0x4c), 'ebcdic')).toThrow(
      /123A4C are not valid packed decimal/,
    );
    expect(() => decodeRecord(layout, Uint8Array.of(0x12, 0x34, 0x56), 'ebcdic')).toThrow(
      /no packed-decimal sign nibble/,
    );
    const z = single('9(3)', 'display').layout;
    expect(() => decodeRecord(z, Buffer.from('1A '), 'ascii')).toThrow(/is not a zoned decimal/);
    const b = single('9(4)', 'binary').layout;
    expect(() => decodeRecord(b, Uint8Array.of(0x27, 0x10), 'ebcdic')).toThrow(
      /has more digits than PIC 9\(4\) COMP allows/,
    );
  });
});
