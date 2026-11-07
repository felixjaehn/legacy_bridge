import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PiiVault } from '@necro/book-of-the-dead';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  PiiGuard,
  PlaceholderError,
  VaultMappingStore,
  findPlaceholders,
  fingerprintPii,
  parsePlaceholder,
  type PiiFieldInfo,
} from '../src/index.ts';
import { ibanArb, makeIban, personArb, type Person } from './fixtures.ts';

const KEY = new Uint8Array(32).fill(7);
const INFO: PiiFieldInfo = {
  sensitivity: { name: 'personal', iban: 'personal', email: 'personal', salary: 'personal', id: 'internal' },
  categories: { name: 'person-name', iban: 'bank-account', email: 'contact', salary: 'compensation' },
};

function persistent(dir = mkdtempSync(join(tmpdir(), 'pii-'))) {
  const vault = new PiiVault(dir);
  return { dir, vault, guard: new PiiGuard({ store: new VaultMappingStore(dir, vault), key: KEY }) };
}

/** Every file under a directory except key files, as one string. */
function filesText(dir: string): string {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.endsWith('.key'))
    .map((e) => readFileSync(join(e.parentPath, e.name), 'utf8'))
    .join('\n');
}

describe('placeholders', () => {
  it('use the IR category or the detector as label and stay stable per value within a session', () => {
    const s = new PiiGuard({ key: KEY }).openSession();
    const iban = makeIban('DE', '370400440532013000');
    const { data, replaced } = s.pseudonymise(
      [
        { id: '1', name: 'Mortimer Grave', iban, email: 'm.grave@crypt.example', salary: 52000 },
        { id: '2', name: 'Mortimer Grave', iban: 'XX00 1234', email: '', salary: null },
      ],
      INFO,
    );
    const [a, b] = data as Array<Record<string, unknown>>;
    expect(a!.id).toBe('1');
    expect(a!.name).toMatch(/^\[\[PERSON_[0-9a-f]{4}\]\]$/);
    expect(a!.iban).toMatch(/^\[\[IBAN_[0-9a-f]{4}\]\]$/); // detector refines bank-account to IBAN
    expect(b!.iban).toMatch(/^\[\[BANK_[0-9a-f]{4}\]\]$/);
    expect(a!.email).toMatch(/^\[\[EMAIL_/);
    expect(a!.salary).toMatch(/^\[\[SALARY_/);
    expect(b!.name).toBe(a!.name);
    expect(b!.email).toBe('');
    expect(b!.salary).toBeNull();
    expect(replaced.map((r) => r.path)).toEqual([
      '[0].name',
      '[0].iban',
      '[0].email',
      '[0].salary',
      '[1].name',
      '[1].iban',
    ]);
  });

  it('pseudonymises detector hits in any string, also in fields declared public', () => {
    const s = new PiiGuard({ key: KEY }).openSession();
    const iban = makeIban('GB', '000012345678901234');
    const r = s.pseudonymise(
      { publicIban: iban, note: `Refund to ${iban}, call +49 30 1234567, born 1970-01-31`, shipped: '2026-11-06' },
      { sensitivity: { publicIban: 'public' } },
    );
    const out = r.data as Record<string, string>;
    expect(out.publicIban).toMatch(/^\[\[IBAN_/);
    expect(out.note).toMatch(
      /^Refund to \[\[IBAN_[0-9a-f]+\]\], call \[\[PHONE_[0-9a-f]+\]\], born \[\[DOB_[0-9a-f]+\]\]$/,
    );
    expect(out.shipped).toBe('2026-11-06');
    expect(out.publicIban).toBe(findPlaceholders(out.note!)[0]!.placeholder);
  });

  it('pseudonymises birth-date fields and registered known values (whole and inside text)', () => {
    const guard = new PiiGuard({ key: KEY });
    guard.registerKnownValues('customer-1000', [
      { value: 'Ravenmoor Lantern Works', category: 'person-name' },
      { value: 4711, category: 'person-identifier' },
    ]);
    const s = guard.openSession();
    const r = s.pseudonymise(
      { dob: '1970-01-31', company: 'Ravenmoor Lantern Works', text: 'Ask Ravenmoor Lantern Works Ltd', no: 4711 },
      { categories: { dob: 'birth-date' } },
    );
    const out = r.data as unknown as Record<string, string>;
    expect(out.dob).toMatch(/^\[\[DOB_/);
    expect(out.company).toMatch(/^\[\[PERSON_/);
    expect(out.text).toBe(`Ask ${out.company} Ltd`);
    expect(out.no).toMatch(/^\[\[PERSONID_/);
    expect(() => guard.registerKnownValues('../etc', [{ value: 'x' }])).toThrow(/Invalid data subject id/);
  });

  it('lengthens a placeholder when the short form collides with a different value', () => {
    const s = new PiiGuard({ key: KEY }).openSession();
    const seen = new Map<string, string>();
    let longer = 0;
    for (let i = 0; i < 3000; i++) {
      const p = s.pseudonymise({ n: `Name ${i}` }, { sensitivity: { n: 'personal' } }).data.n as string;
      expect(seen.has(p)).toBe(false);
      seen.set(p, `Name ${i}`);
      if (parsePlaceholder(p)!.hex.length > 4) longer++;
    }
    expect(longer).toBeGreaterThan(0); // 3000 values in a 65536 space: birthday collisions are certain
    for (const [p, v] of seen) expect(s.resolve(p).data).toBe(v);
  });
});

describe('resolve', () => {
  it('PBT (b): pseudonymise → resolve is exact for structured data, numbers, booleans and free text', () => {
    const s = new PiiGuard({ key: KEY }).openSession();
    const record = fc.record({
      id: fc.stringMatching(/^[0-9]{1,6}$/),
      name: fc.string({ maxLength: 20 }),
      iban: fc.oneof(ibanArb, fc.constant('')),
      salary: fc.oneof(fc.integer(), fc.constant(null)),
      vip: fc.boolean(),
      note: fc
        .tuple(fc.string({ maxLength: 10 }), ibanArb, fc.string({ maxLength: 10 }))
        .map(([a, i, b]) => `${a} ${i} ${b}`),
      tags: fc.array(fc.string({ maxLength: 8 }), { maxLength: 3 }),
    });
    const info: PiiFieldInfo = { sensitivity: { ...INFO.sensitivity, vip: 'secret' }, categories: INFO.categories };
    fc.assert(
      fc.property(fc.array(record, { maxLength: 5 }), (data) => {
        const p = s.pseudonymise(data, info);
        expect(s.resolve(p.data).data).toEqual(data);
      }),
      { numRuns: 200 },
    );
  });

  it('PBT (c): placeholders of principal A are rejected for principal B, by an opened session and under another key', () => {
    const a = persistent();
    fc.assert(
      fc.property(personArb, (person: Person) => {
        const sa = a.guard.session('alice');
        const p = sa.pseudonymise(person, INFO).data as Record<string, unknown>;
        expect(sa.resolve(p).data).toEqual(person);
        const sb = a.guard.session('bob');
        expect(() => sb.resolve({ iban: p.iban })).toThrow(PlaceholderError);
        expect(() => a.guard.openSession().resolve({ iban: p.iban })).toThrow(PlaceholderError);
        // A restart (same state directory and master key) keeps alice's placeholders resolvable for alice only.
        const restarted = persistent(a.dir).guard;
        expect(restarted.session('alice').resolve(p).data).toEqual(person);
        expect(() => restarted.session('bob').resolve({ name: p.name })).toThrow(/not issued in this session/);
        // Another master key (another installation) derives other sessions.
        const foreign = new PiiGuard({
          store: new VaultMappingStore(a.dir, a.vault),
          key: new Uint8Array(32).fill(9),
        }).session('alice');
        expect(() => foreign.resolve(p.name)).toThrow(/not issued in this session/);
      }),
      { numRuns: 50 },
    );
  });

  it('fingerprints are keyed: stable under one key, different under another, never the plain SHA-256', () => {
    const g = new PiiGuard({ key: KEY });
    const iban = makeIban('DE', '370400440532013000');
    const f = g.fingerprint(iban);
    expect(f).toMatch(/^hmac-sha256:[0-9a-f]{12}$/);
    expect(g.fingerprint(iban)).toBe(f);
    expect(new PiiGuard({ key: new Uint8Array(32).fill(9) }).fingerprint(iban)).not.toBe(f);
    expect(f).not.toContain(createHash('sha256').update(JSON.stringify(iban)).digest('hex').slice(0, 12));
    expect(f).not.toContain(createHash('sha256').update(iban).digest('hex').slice(0, 12));
    expect(fingerprintPii(`pay ${iban}`, { fingerprint: g.fingerprint })).toBe(`pay [redacted IBAN ${f}]`);
  });

  it('the book filter still catches the longest value first after many mints', () => {
    const g = new PiiGuard({ key: KEY });
    const s = g.session('alice');
    for (let i = 0; i < 2000; i++) s.pseudonymiseValue(`Customer ${i}`, 'PERSON');
    s.pseudonymiseValue('Customer 1999 Ravenmoor', 'PERSON');
    expect(g.scrubClear('to Customer 1999 Ravenmoor and Customer 7')).toBe(
      'to [pii PERSON removed] and [pii PERSON removed]',
    );
  });

  it('resolves placeholders inside free text and reports every unknown one in plain English', () => {
    const s = new PiiGuard({ key: KEY }).openSession();
    const iban = makeIban('AT', '1904300234573201');
    const ph = s.pseudonymise({ iban }, { sensitivity: { iban: 'personal' } }).data.iban as string;
    expect(s.resolve({ note: `Pay ${ph} by Friday` }).data).toEqual({ note: `Pay ${iban} by Friday` });
    try {
      s.resolve({ a: '[[IBAN_dead]]', b: [`x [[PERSON_beef]]`] });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(PlaceholderError);
      expect((e as PlaceholderError).problems.map((p) => p.path)).toEqual(['a', 'b[0]']);
      expect((e as Error).message).toMatch(
        /^Placeholders \[\[IBAN_dead\]\], \[\[PERSON_beef\]\] were not issued in this session.*Read the record again/,
      );
    }
  });
});

describe('encrypted mapping in the PII vault', () => {
  it('stores no clear value on disk and lets another process look a placeholder up by session id', () => {
    const a = persistent();
    const s = a.guard.session('alice');
    const iban = makeIban('DE', '120300001234567890');
    const p = s.pseudonymise({ name: 'Mortimer Grave', iban }, INFO).data as Record<string, string>;
    const disk = filesText(a.dir);
    expect(disk).not.toContain('Mortimer');
    expect(disk).not.toContain(iban);
    expect(disk).toContain(p.name);
    const other = persistent(a.dir).guard;
    expect(other.lookup(s.id, p.iban!)).toMatchObject({ status: 'ok', record: { value: iban, label: 'IBAN' } });
    expect(other.lookup('../../etc', p.iban!)).toEqual({ status: 'unknown' });
  });

  it('shredding a subject makes its placeholders unresolvable, other subjects keep working', () => {
    for (const make of [() => persistent().guard, () => new PiiGuard({ key: KEY })]) {
      const guard = make();
      guard.registerKnownValues('customer-1000', [{ value: 'Ravenmoor Lantern Works', category: 'person-name' }]);
      const s = guard.session('alice');
      const p = s.pseudonymise(
        { company: 'Ravenmoor Lantern Works', other: 'Mortimer Grave' },
        {
          sensitivity: { other: 'personal' },
        },
      ).data as Record<string, string>;
      guard.shred('customer-1000');
      expect(() => s.resolve(p.company)).toThrow(/erased \(crypto-shredded\)/);
      expect(s.resolve(p.other).data).toBe('Mortimer Grave');
      // The value is forgotten as a known value; seen again it gets a new placeholder of the session subject.
      expect(s.pseudonymise({ c: 'Ravenmoor Lantern Works' }, { sensitivity: { c: 'personal' } }).data.c).not.toBe(
        p.company,
      );
    }
  });
});

describe('Book of the Dead filter', () => {
  it('replaces known and pseudonymised clear values in free-form entry parts only', () => {
    const guard = new PiiGuard({ key: KEY });
    guard.registerKnownValues('customer-1000', [{ value: 'Ravenmoor Lantern Works', category: 'person-name' }]);
    guard
      .openSession()
      .pseudonymise(
        { name: 'Mortimer Grave' },
        { sensitivity: { name: 'personal' }, categories: { name: 'person-name' } },
      );
    const e = guard.bookFilter({
      kind: 'intent',
      correlationId: 'c',
      principal: 'alice',
      intent: 'Update Mortimer Grave and Ravenmoor Lantern Works Ltd',
      params: { who: 'Mortimer Grave', n: 3 },
      result: { status: 'error', message: 'No Mortimer Grave', responseHash: 'abc' },
    });
    expect(e.intent).toBe('Update [pii PERSON removed] and [pii PERSON removed] Ltd');
    expect(e.params).toEqual({ who: '[pii PERSON removed]', n: 3 });
    expect(e.result).toEqual({ status: 'error', message: 'No [pii PERSON removed]', responseHash: 'abc' });
    expect(e.principal).toBe('alice');
  });
});
