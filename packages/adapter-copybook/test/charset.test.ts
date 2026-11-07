import { execFileSync } from 'node:child_process';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CodecError, CP037_TO_UNICODE, decodeText, encodeText } from '../src/index.ts';

function iconvCp037(): number[] | undefined {
  try {
    const out = execFileSync('iconv', ['-f', 'IBM037', '-t', 'UTF-16BE'], {
      input: Buffer.from([...Array(256).keys()]),
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    return Array.from({ length: out.length / 2 }, (_, i) => out.readUInt16BE(i * 2));
  } catch {
    return undefined;
  }
}
const reference = iconvCp037();

describe('EBCDIC code page 037', () => {
  it('maps the 256 bytes one-to-one onto U+0000..U+00FF', () => {
    expect(CP037_TO_UNICODE).toHaveLength(256);
    expect([...CP037_TO_UNICODE].sort((a, b) => a - b)).toEqual([...Array(256).keys()]);
  });

  it('has the well-known positions (space, digits, letters, brackets, overpunch signs)', () => {
    const e = (s: string) => Buffer.from(encodeText(s, 'ebcdic')).toString('hex').toUpperCase();
    expect(e(' ')).toBe('40');
    expect(e('0123456789')).toBe('F0F1F2F3F4F5F6F7F8F9');
    expect(e('AIJRSZ')).toBe('C1C9D1D9E2E9');
    expect(e('airsz')).toBe('818999A2A9');
    expect(e('[]{}')).toBe('BABBC0D0');
    expect(e('.,$@#')).toBe('4B6B5B7C7B');
  });

  it.skipIf(!reference)('matches the system iconv table for IBM037', () => {
    expect([...CP037_TO_UNICODE]).toEqual(reference);
  });

  it('round-trips every Latin-1 string (PBT)', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 255 }), { maxLength: 64 }), (codes) => {
        const s = String.fromCharCode(...codes);
        expect(decodeText(encodeText(s, 'ebcdic'), 'ebcdic')).toBe(s);
      }),
      { numRuns: 300 },
    );
  });

  it('round-trips every 7-bit string in ASCII (PBT)', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 127 }), { maxLength: 64 }), (codes) => {
        const s = String.fromCharCode(...codes);
        expect(decodeText(encodeText(s, 'ascii'), 'ascii')).toBe(s);
      }),
      { numRuns: 300 },
    );
  });

  it('refuses characters the code page cannot hold, in plain English', () => {
    expect(() => encodeText('Grüße', 'ascii')).toThrow(/cannot be written in ASCII/);
    expect(() => encodeText('Check ✓', 'ebcdic')).toThrow(CodecError);
    expect(() => encodeText('€', 'ebcdic')).toThrow(/code page 037/);
    expect(() => decodeText(Uint8Array.of(0xc1), 'ascii')).toThrow(/set adapter.encoding to "ebcdic"/);
  });
});
