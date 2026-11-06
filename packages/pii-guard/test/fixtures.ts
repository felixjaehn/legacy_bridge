/** Invented test data generators (no real people, accounts or cards). */
import fc from 'fast-check';

const mod97 = (digits: string) => {
  let r = 0;
  for (const d of digits) r = (r * 10 + Number(d)) % 97;
  return r;
};
const toDigits = (s: string) => [...s].map((c) => (c >= 'A' && c <= 'Z' ? String(c.charCodeAt(0) - 55) : c)).join('');

/** An IBAN with a correct ISO 13616 checksum for an invented BBAN. */
export function makeIban(country: string, bban: string): string {
  const check = 98 - mod97(toDigits(bban + country + '00'));
  return `${country}${String(check).padStart(2, '0')}${bban}`;
}

/** A Luhn-valid card number with the given prefix digits and total length. */
export function makeCard(prefix: string, length = 16): string {
  let body = prefix.padEnd(length - 1, '7');
  body = body.slice(0, length - 1);
  for (let c = 0; c <= 9; c++) {
    const n = body + c;
    let sum = 0;
    for (let i = 0; i < n.length; i++) {
      let d = Number(n[n.length - 1 - i]);
      if (i % 2 === 1) {
        d *= 2;
        if (d > 9) d -= 9;
      }
      sum += d;
    }
    if (sum % 10 === 0) return n;
  }
  throw new Error('unreachable');
}

export const ibanArb = fc
  .tuple(fc.constantFrom('DE', 'GB', 'NL', 'FR', 'AT'), fc.stringMatching(/^[0-9]{18}$/))
  .map(([c, b]) => makeIban(c, b));

const nameWord = fc.stringMatching(/^[A-Z][a-z]{3,9}$/);

/** Invented master data: name, IBAN, e-mail, salary. */
export const personArb = fc.record({
  id: fc.stringMatching(/^[0-9]{6}$/),
  name: fc.tuple(nameWord, nameWord).map(([a, b]) => `${a} ${b}ghast`),
  iban: ibanArb,
  email: fc
    .tuple(fc.stringMatching(/^[a-z]{3,8}$/), fc.stringMatching(/^[a-z]{3,8}$/))
    .map(([a, b]) => `${a}.${b}@crypt.example`),
  salary: fc.integer({ min: 30_000, max: 250_000 }),
});

export type Person = { id: string; name: string; iban: string; email: string; salary: number };
