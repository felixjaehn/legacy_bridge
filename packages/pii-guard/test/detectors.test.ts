import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  detect,
  detectBirthDates,
  detectCards,
  detectEmails,
  detectIbans,
  detectIds,
  detectPhones,
  ibanValid,
  luhnValid,
  wholeValueLabel,
} from '../src/index.ts';
import { ibanArb, makeCard, makeIban } from './fixtures.ts';

const values = (spans: Array<{ value: string }>) => spans.map((s) => s.value);

describe('IBAN (ISO 13616 mod-97)', () => {
  const iban = makeIban('DE', '370400440532013000');

  it('accepts a valid checksum with and without spaces and rejects a wrong one', () => {
    expect(ibanValid(iban)).toBe(true);
    expect(ibanValid(iban.replace(/(.{4})/g, '$1 ').trim())).toBe(true);
    const wrong = iban.slice(0, 2) + ((Number(iban.slice(2, 4)) + 1) % 100).toString().padStart(2, '0') + iban.slice(4);
    expect(ibanValid(wrong)).toBe(false);
    expect(ibanValid('XX00 0000 0000 0001')).toBe(false);
    expect(ibanValid('DE12')).toBe(false);
  });

  it('PBT: every generated IBAN is valid and any single changed digit breaks it', () => {
    fc.assert(
      fc.property(ibanArb, fc.nat(), fc.integer({ min: 1, max: 9 }), (i, pos, delta) => {
        expect(ibanValid(i)).toBe(true);
        const p = 4 + (pos % (i.length - 4));
        const changed = i.slice(0, p) + ((Number(i[p]) + delta) % 10) + i.slice(p + 1);
        expect(ibanValid(changed)).toBe(false);
      }),
      { numRuns: 300 },
    );
  });

  it('finds IBANs in text, also grouped and followed by an upper-case word', () => {
    const grouped = iban.replace(/(.{4})/g, '$1 ').trim();
    expect(values(detectIbans(`Pay to ${grouped} AB today`))).toEqual([grouped]);
    expect(values(detectIbans(`iban=${iban}.`))).toEqual([iban]);
    expect(detectIbans('XX00 0000 0000 0000 0001 invalid')).toEqual([]);
  });
});

describe('payment cards (Luhn)', () => {
  it('accepts Luhn-valid numbers of 13 to 19 digits only', () => {
    const card = makeCard('4111', 16);
    expect(luhnValid(card)).toBe(true);
    expect(luhnValid(card.slice(0, -1) + ((Number(card.at(-1)) + 1) % 10))).toBe(false);
    expect(luhnValid('123456789012')).toBe(false); // too short
    expect(luhnValid(makeCard('5', 19))).toBe(true);
  });

  it('finds cards with spaces or dashes and ignores longer digit runs', () => {
    const card = makeCard('4111', 16);
    const spaced = card.replace(/(.{4})/g, '$1 ').trim();
    expect(values(detectCards(`card ${spaced} exp 12/29`))).toEqual([spaced]);
    expect(values(detectCards(`card ${card.replace(/(.{4})/g, '$1-').slice(0, -1)}`))).toHaveLength(1);
    expect(detectCards(`order ${card}12345`)).toEqual([]); // 21 digits: no card hidden inside a longer number
  });
});

describe('e-mail, phone, identifiers, birth dates', () => {
  it('finds e-mail addresses', () => {
    expect(values(detectEmails('Write to mortimer.grave@crypt.example, thanks'))).toEqual([
      'mortimer.grave@crypt.example',
    ]);
  });

  it('finds international and national phone numbers but not dates, amounts or plain numbers', () => {
    expect(values(detectPhones('Call +49 30 1234567 or 030 1234567. Mobile 0171-2345678'))).toEqual([
      '+49 30 1234567',
      '030 1234567',
      '0171-2345678',
    ]);
    expect(detectPhones('Due 06/11/2026, amount 0.50 EUR, order 4500001234, qty 100')).toEqual([]);
  });

  it('finds identifiers with configurable patterns', () => {
    expect(values(detectIds('SSN 123-45-6789, NI AB 12 34 56 C, tax 12/345/67890'))).toEqual([
      '123-45-6789',
      'AB 12 34 56 C',
      '12/345/67890',
    ]);
    expect(values(detectIds('member ZZ-0042', [{ label: 'MEMBER', pattern: /ZZ-\d{4}/ }]))).toEqual(['ZZ-0042']);
  });

  it('treats a date as a birth date only after a cue', () => {
    expect(values(detectBirthDates('Born on 1970-01-31, DOB: 31.01.1970, date of birth 1/31/1970'))).toEqual([
      '1970-01-31',
      '31.01.1970',
      '1/31/1970',
    ]);
    expect(detectBirthDates('Delivered 1970-01-31')).toEqual([]);
  });

  it('combines detectors without overlaps and leaves existing placeholders alone', () => {
    const iban = makeIban('NL', '000123456789012345');
    const spans = detect(`[[IBAN_20c2]] ${iban} grave@crypt.example +44 20 7946 0000`);
    expect(spans.map((s) => s.label)).toEqual(['IBAN', 'EMAIL', 'PHONE']);
    expect(wholeValueLabel(iban)).toBe('IBAN');
    expect(wholeValueLabel(`x ${iban}`)).toBeUndefined();
  });
});
