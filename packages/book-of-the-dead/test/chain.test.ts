import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { BookOfTheDead, GENESIS_HASH, PiiVault, canonicalJson, generateAnchorKey, redact } from '../src/index.ts';

const fresh = () => mkdtempSync(join(tmpdir(), 'botd-'));

function seedBook(dir: string, n: number, principal = 'clerk-7'): BookOfTheDead {
  const book = BookOfTheDead.open(dir);
  for (let i = 0; i < n; i++) {
    book.append({
      kind: i % 2 === 0 ? 'intent' : 'outcome',
      correlationId: `c${Math.floor(i / 2)}`,
      principal,
      tool: 'echo_read_message',
      params: { message: `m${i}` },
      ...(i % 2 ? { result: { status: 'ok' as const } } : {}),
    });
  }
  return book;
}

describe('canonicalJson', () => {
  it('is independent of key order', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 1, e: 0 }] } })).toBe(
      canonicalJson({ a: { c: [3, { e: 0, f: 1 }], d: 2 }, b: 1 }),
    );
  });
  it('drops undefined and rejects non-finite numbers', () => {
    expect(canonicalJson({ a: undefined, b: 1 })).toBe('{"b":1}');
    expect(() => canonicalJson({ a: Number.NaN })).toThrow(/finite/);
  });
});

describe('Book of the Dead – chain', () => {
  it('links entries with seq, prevHash and hash (Req 1.1)', () => {
    const book = seedBook(fresh(), 3);
    const [a, b, c] = book.entries();
    expect(a!.seq).toBe(1);
    expect(a!.prevHash).toBe(GENESIS_HASH);
    expect(b!.prevHash).toBe(a!.hash);
    expect(c!.prevHash).toBe(b!.hash);
    expect(book.verify().ok).toBe(true);
  });

  it('continues the chain after reopening', () => {
    const dir = fresh();
    seedBook(dir, 2);
    const book = BookOfTheDead.open(dir);
    const e = book.append({ kind: 'event', correlationId: 'x' });
    expect(e.seq).toBe(3);
    expect(book.verify().ok).toBe(true);
  });

  it('detects any single-character change in any entry (Req 1.4, PBT)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 12 }),
        fc.nat(),
        fc.nat(),
        fc.constantFrom('0', '1', 'a', 'z', ' ', '"', '}', 'Ä'),
        (n, lineSeed, posSeed, ch) => {
          const dir = fresh();
          const book = seedBook(dir, n);
          const file = book.file;
          const lines = readFileSync(file, 'utf8').trimEnd().split('\n');
          const li = lineSeed % lines.length;
          const line = lines[li]!;
          const pos = posSeed % line.length;
          if (line[pos] === ch) return; // not a change
          lines[li] = line.slice(0, pos) + ch + line.slice(pos + 1);
          writeFileSync(file, lines.join('\n') + '\n');
          const r = BookOfTheDead.open(dir, { readOnly: true }).verify();
          expect(r.ok).toBe(false);
          expect(r.firstBreak!.line).toBeLessThanOrEqual(li + 1);
        },
      ),
      { numRuns: 150 },
    );
  });

  it('detects deleted and swapped entries (PBT)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 10 }), fc.nat(), fc.boolean(), (n, seed, swap) => {
        const dir = fresh();
        const book = seedBook(dir, n);
        const lines = readFileSync(book.file, 'utf8').trimEnd().split('\n');
        const i = seed % (lines.length - 1);
        if (swap) [lines[i], lines[i + 1]] = [lines[i + 1]!, lines[i]!];
        else lines.splice(i, 1);
        writeFileSync(book.file, lines.join('\n') + '\n');
        expect(BookOfTheDead.open(dir, { readOnly: true }).verify().ok).toBe(false);
      }),
      { numRuns: 60 },
    );
  });

  it('lists intents without outcome as open correlations (Req 2.2)', () => {
    const book = BookOfTheDead.open(fresh());
    book.append({ kind: 'intent', correlationId: 'done' });
    book.append({ kind: 'outcome', correlationId: 'done', result: { status: 'ok' } });
    book.append({ kind: 'intent', correlationId: 'crashed' });
    expect(book.verify().openCorrelations).toEqual(['crashed']);
    expect(book.byCorrelation('done')).toHaveLength(2);
  });

  it('fails closed when the log cannot be written (Req 3.1)', () => {
    const dir = fresh();
    const book = seedBook(dir, 1);
    chmodSync(book.file, 0o444);
    try {
      expect(() => book.append({ kind: 'event', correlationId: 'x' })).toThrow(/Book of the Dead/);
    } finally {
      chmodSync(book.file, 0o644);
    }
    expect(book.entries()).toHaveLength(1);
  });
});

describe('Book of the Dead – anchors (Req 4)', () => {
  it('detects replacement of the whole file with another valid chain', () => {
    const dir = fresh();
    const key = generateAnchorKey();
    const book = seedBook(dir, 4);
    book.anchor(key.privateKey, '2026-11-12');
    expect(book.verify({ publicKey: key.publicKey }).ok).toBe(true);

    const forgedDir = fresh();
    seedBook(forgedDir, 4, 'forger'); // another valid chain of the same length
    const forged = readFileSync(join(forgedDir, 'chain.jsonl'));
    writeFileSync(book.file, forged);
    const r = BookOfTheDead.open(dir, { readOnly: true }).verify({ publicKey: key.publicKey });
    expect(r.ok).toBe(false);
    expect(r.firstBreak!.reason).toMatch(/anchor/);
  });

  it('rejects anchors with a bad signature', () => {
    const dir = fresh();
    const key = generateAnchorKey();
    const other = generateAnchorKey();
    const book = seedBook(dir, 2);
    book.anchor(key.privateKey, '2026-11-12');
    const r = book.verify({ publicKey: other.publicKey });
    expect(r.ok).toBe(false);
    expect(r.firstBreak!.reason).toMatch(/signature/);
  });
});

describe('PII vault and redaction (Req 5, 6)', () => {
  it('keeps PII out of the chain and shreds it without breaking verify', () => {
    const dir = fresh();
    const book = BookOfTheDead.open(dir);
    const vault = new PiiVault(dir);
    const ref = vault.put('supplier-4711', { contact: 'Jane Doe', email: 'jane@example.com' });
    book.append({ kind: 'event', correlationId: 'm1', data: { sender: ref } });
    expect(readFileSync(book.file, 'utf8')).not.toMatch(/Jane Doe/);
    expect(vault.get(ref)).toEqual({ contact: 'Jane Doe', email: 'jane@example.com' });

    vault.shred('supplier-4711');
    expect(() => vault.get(ref)).toThrow(/shredded/);
    expect(book.verify().ok).toBe(true);
  });

  it('replaces personal and secret params by fingerprints', () => {
    const out = redact(
      { iban: 'DE89370400440532013000', amount: '13.10', password: 'hunter2' },
      { iban: 'personal', amount: 'public', password: 'secret' },
    );
    expect(out.amount).toBe('13.10');
    expect(out.iban).toMatch(/^\[redacted sha256:[0-9a-f]{12}\]$/);
    expect(out.password).toMatch(/^\[redacted/);
    expect(JSON.stringify(out)).not.toMatch(/DE8937|hunter2/);
  });

  it('runs entry filters before hashing and writes nothing if a filter fails (fail-closed)', () => {
    const book = BookOfTheDead.open(fresh());
    book.addFilter((e) => ({ ...e, intent: e.intent?.replace('Jane Doe', '[pii PERSON removed]') }));
    book.append({ kind: 'intent', correlationId: 'f1', intent: 'Pay Jane Doe' });
    expect(readFileSync(book.file, 'utf8')).not.toContain('Jane Doe');
    expect(book.entries()[0]!.intent).toBe('Pay [pii PERSON removed]');
    book.addFilter(() => {
      throw new Error('vault unavailable');
    });
    expect(() => book.append({ kind: 'intent', correlationId: 'f2' })).toThrow(/vault unavailable/);
    expect(book.entries()).toHaveLength(1);
    expect(book.verify().ok).toBe(true);
  });
});
