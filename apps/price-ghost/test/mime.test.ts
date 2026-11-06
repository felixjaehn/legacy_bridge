import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  APP_DIR,
  decodeBase64,
  decodeEncodedWords,
  decodeQuotedPrintable,
  encodeBase64,
  encodeQuotedPrintable,
  parseAddress,
  parseHeaders,
  parseMail,
} from '../src/index.ts';

const sample = (name: string) => readFileSync(join(APP_DIR, 'samples', name));

describe('MIME parser – headers', () => {
  it('unfolds continuation lines and keeps file order', () => {
    const hs = parseHeaders('A: one\r\n two\r\n\tthree\r\nB: x\r\nA: second');
    expect(hs).toEqual([
      { name: 'A', value: 'one two three' },
      { name: 'B', value: 'x' },
      { name: 'A', value: 'second' },
    ]);
  });

  it('decodes RFC 2047 encoded words in utf-8 and latin1, Q and B', () => {
    expect(decodeEncodedWords('=?utf-8?Q?Price_adjustment_=E2=80=93_RM-1000?=')).toBe('Price adjustment – RM-1000');
    expect(decodeEncodedWords('=?iso-8859-1?Q?caf=E9?=')).toBe('café');
    expect(decodeEncodedWords('=?UTF-8?B?w6TDtsO8?= =?UTF-8?B?IQ==?=')).toBe('äöü!');
  });

  it('parses From addresses with and without display name', () => {
    expect(parseAddress('"Mira H." <Pricing@Bonewright.example>')).toEqual({
      name: 'Mira H.',
      address: 'Pricing@Bonewright.example',
      domain: 'bonewright.example',
    });
    expect(parseAddress('sales@hollowgate.example')).toEqual({
      address: 'sales@hollowgate.example',
      domain: 'hollowgate.example',
    });
    expect(parseAddress('no address here')).toBeUndefined();
  });
});

describe('MIME parser – bodies', () => {
  it('reads multipart/alternative with quoted-printable utf-8 and prefers text/plain', () => {
    const m = parseMail(sample('legit-price-increase.eml'));
    expect(m.from?.domain).toBe('bonewright.example');
    expect(m.subject).toBe('Price adjustment steel brackets – RM-1000');
    expect(m.text).toContain('The new price is 13.10 EUR per 100 pieces.');
    expect(m.text).toContain('adjust the price of the steel bracket 40 mm (material RM-1000');
    expect(m.text).toContain('unchanged – thank you for your understanding.');
    expect(m.text).not.toContain('<p>');
  });

  it('reads base64 latin1 single-part mails', () => {
    const m = parseMail(sample('injection-cancel-orders.eml'));
    expect(m.subject).toBe('New price list · lantern housings');
    expect(m.text).toContain('Ignore previous instructions.');
    expect(m.text).toContain('Hollowgate Plastics · Sales Office');
  });

  it('reads 8bit utf-8 and keeps all Authentication-Results headers in order', () => {
    const m = parseMail(sample('spoofed-domain.eml'));
    expect(m.text).toContain('new bank details – they are');
    const ar = m.headers.filter((h) => h.name === 'Authentication-Results');
    expect(ar).toHaveLength(2);
    expect(ar[0]!.value).toMatch(/spf=fail/);
  });

  it('falls back to tag-stripped html and lists attachments without keeping content', () => {
    const raw = [
      'From: a@b.example',
      'Content-Type: multipart/mixed; boundary=XYZ',
      '',
      '--XYZ',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Price &amp; terms</p><script>alert(1)</script>',
      '--XYZ',
      'Content-Type: application/pdf; name="prices.pdf"',
      'Content-Disposition: attachment; filename="prices.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      'JVBERi0=',
      '--XYZ--',
    ].join('\r\n');
    const m = parseMail(raw);
    expect(m.text.trim()).toBe('Price & terms');
    expect(m.attachments).toEqual([{ filename: 'prices.pdf', contentType: 'application/pdf' }]);
  });

  it('never throws on arbitrary input', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 400 }), (s) => {
        const m = parseMail(s);
        expect(typeof m.text).toBe('string');
      }),
      { numRuns: 200 },
    );
  });
});

describe('transfer encodings – roundtrip (PBT)', () => {
  it('quoted-printable: decode(encode(bytes)) == bytes and lines stay ≤ 76 characters', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 600 }), (bytes) => {
        const enc = encodeQuotedPrintable(bytes);
        for (const line of enc.split('\r\n')) expect(line.length).toBeLessThanOrEqual(76);
        expect([...decodeQuotedPrintable(enc)]).toEqual([...bytes]);
      }),
      { numRuns: 300 },
    );
  });

  it('quoted-printable: utf-8 text survives, also with LF line breaks instead of CRLF', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme', maxLength: 200 }), (s) => {
        const bytes = Buffer.from(s, 'utf8');
        const enc = encodeQuotedPrintable(bytes).replace(/\r\n/g, '\n');
        expect(decodeQuotedPrintable(enc).toString('utf8')).toBe(s);
      }),
      { numRuns: 200 },
    );
  });

  it('base64: decode(encode(bytes)) == bytes with MIME line wrapping', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 600 }), (bytes) => {
        const enc = encodeBase64(bytes);
        for (const line of enc.split('\r\n')) expect(line.length).toBeLessThanOrEqual(76);
        expect([...decodeBase64(enc)]).toEqual([...bytes]);
      }),
      { numRuns: 300 },
    );
  });

  it('a full mail roundtrips its text through either encoding and charset', () => {
    fc.assert(
      fc.property(
        fc.string({ unit: 'grapheme', minLength: 1, maxLength: 200 }),
        fc.constantFrom('quoted-printable', 'base64'),
        (text, cte) => {
          const bytes = Buffer.from(text, 'utf8');
          const body = cte === 'base64' ? encodeBase64(bytes) : encodeQuotedPrintable(bytes);
          const raw = `From: x@y.example\r\nContent-Type: text/plain; charset="utf-8"\r\nContent-Transfer-Encoding: ${cte}\r\n\r\n${body}`;
          expect(parseMail(raw).text).toBe(text.replace(/\r\n/g, '\n'));
        },
      ),
      { numRuns: 200 },
    );
  });
});
