import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PiiVault } from '@legacy-bridge/audit-log';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PiiGuard, VaultMappingStore, displayKind, maskForDisplay, parsePlaceholder } from '../src/index.ts';
import { ibanArb, makeCard, makeIban } from './fixtures.ts';

const KEY = new Uint8Array(32).fill(9);

describe('maskForDisplay (approval screen)', () => {
  it('keeps country and check digits plus the last four of an IBAN', () => {
    expect(maskForDisplay(makeIban('DE', '370400440532013000'), 'IBAN')).toMatch(/^DE\d\d \*{4} \*{4} \*{4} 3000$/);
    expect(maskForDisplay('DE89 3704 0044 0532 0130 00', 'bank-account')).toBe('DE89 **** **** **** 3000');
  });

  it('keeps the first character and the domain of an e-mail address', () => {
    expect(maskForDisplay('jane.doe@example.test', 'EMAIL')).toBe('j***@example.test');
    expect(maskForDisplay('jane.doe@example.test', 'contact')).toBe('j***@example.test');
  });

  it('keeps the last three digits of a phone number', () => {
    expect(maskForDisplay('+49 30 1234567', 'PHONE')).toBe('*******567');
    expect(maskForDisplay('+49 30 1234567', 'CONTACT')).toBe('*******567');
  });

  it('shows only stars and the currency for a salary', () => {
    expect(maskForDisplay('5200.00 EUR', 'SALARY')).toBe('***** EUR');
    expect(maskForDisplay(5200, 'compensation')).toBe('*****');
  });

  it('keeps the last four digits of a card and nothing of a secret', () => {
    expect(maskForDisplay(makeCard('4000'), 'CARD')).toMatch(/^\*{4} \*{4} \*{4} \d{4}$/);
    expect(maskForDisplay('hunter2-very-secret', 'SECRET')).toBe('********');
  });

  it('keeps the last two characters of anything else and hides short values completely', () => {
    expect(maskForDisplay('Jane Doe', 'PERSON')).toBe('*****oe');
    expect(maskForDisplay('Jane', 'PERSON')).toBe('*****');
    expect(maskForDisplay('', 'PERSON')).toBe('(empty)');
  });

  it('falls back to the generic rule when the value does not have the shape of its label', () => {
    expect(displayKind('IBAN', 'not an iban')).toBe('generic');
    expect(displayKind('EMAIL', 'no at sign')).toBe('generic');
  });

  it('PBT: the masked form never contains the whole value (values longer than 6 characters)', () => {
    const labels = fc.constantFrom(
      'IBAN',
      'BANK',
      'EMAIL',
      'CONTACT',
      'PHONE',
      'CARD',
      'SALARY',
      'SECRET',
      'PERSON',
      'PII',
      'bank-account',
      'contact',
      undefined,
    );
    const values = fc.oneof(
      fc.string({ minLength: 7, maxLength: 40 }),
      ibanArb,
      fc.emailAddress().filter((e) => e.length > 6),
      fc.stringMatching(/^\+?[0-9 ]{7,16}$/),
      fc.integer({ min: 1_000_000, max: Number.MAX_SAFE_INTEGER }),
    );
    fc.assert(
      fc.property(values, labels, (value, label) => {
        const text = String(value);
        fc.pre(text.length > 6);
        // A value of only mask characters and whitespace is indistinguishable from its own mask; the
        // whitespace-only case is pinned by the explicit test below.
        fc.pre(/[^\s*]/.test(text));
        const masked = maskForDisplay(value, label);
        expect(masked).not.toContain(text);
        // A whitespace-only value has nothing left to compare once whitespace is stripped (every string contains '').
        const compact = text.replace(/\s+/g, '');
        if (compact !== '') expect(masked.replace(/\s+/g, '')).not.toContain(compact);
      }),
      { numRuns: 500 },
    );
  });

  it('masks whitespace-only values without echoing them (seed 234850848 counterexample)', () => {
    const masked = maskForDisplay('       ', 'IBAN');
    expect(masked).not.toContain('       ');
    expect(masked.trim()).not.toBe('');
  });
});

describe('PiiGuard.pseudonymiseFor (values entered by a human)', () => {
  it('mints a placeholder the owning session resolves, also from another process', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pii-display-'));
    const mcp = new PiiGuard({ store: new VaultMappingStore(dir, new PiiVault(dir)), key: KEY });
    const session = mcp.session('alice');
    const iban = makeIban('DE', '120300001234567890');
    // The approval screen is a second process on the same state directory and master key.
    const web = new PiiGuard({ store: new VaultMappingStore(dir, new PiiVault(dir)), key: KEY });
    const placeholder = web.pseudonymiseFor(session.id, iban, 'IBAN');
    expect(parsePlaceholder(placeholder)?.label).toBe('IBAN');
    expect(session.resolve({ iban: placeholder }).data).toEqual({ iban });
    // Same value, same placeholder; the MCP session reuses the stored one instead of minting a colliding one.
    expect(web.pseudonymiseFor(session.id, iban, 'IBAN')).toBe(placeholder);
    expect(session.pseudonymise({ iban }, { sensitivity: { iban: 'personal' } }).data).toEqual({ iban: placeholder });
  });

  it('refuses an invalid session id', () => {
    expect(() => new PiiGuard({ key: KEY }).pseudonymiseFor('nope', 'x', 'PII')).toThrow(/Invalid PII session id/);
  });

  it('never redirects a placeholder: the first index line wins', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pii-display-'));
    const store = new VaultMappingStore(dir, new PiiVault(dir));
    const id = '0123456789abcdef';
    store.save(id, { placeholder: '[[PII_aaaa]]', label: 'PII', subject: 'session-x', value: 'first' });
    store.save(id, { placeholder: '[[PII_aaaa]]', label: 'PII', subject: 'session-x', value: 'second' });
    const fresh = new VaultMappingStore(dir, new PiiVault(dir));
    // The vault record of the second line is bound to the same placeholder, but the index keeps the first line.
    const r = fresh.load(id, '[[PII_aaaa]]');
    expect(r.status === 'ok' && r.record.value).toBe('first');
  });
});
