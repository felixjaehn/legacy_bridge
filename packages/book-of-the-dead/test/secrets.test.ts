import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BookOfTheDead,
  SECRET_PLACEHOLDER,
  forgetSecrets,
  rememberSecret,
  scrubSecrets,
  scrubText,
} from '../src/index.ts';

afterEach(() => forgetSecrets());

describe('secret scrubbing', () => {
  it('removes registered secrets from every field before hashing, and the chain still verifies', () => {
    const secret = 'sk-invented-0123456789';
    rememberSecret(secret);
    const dir = mkdtempSync(join(tmpdir(), 'scrub-'));
    const book = BookOfTheDead.open(dir);
    book.append({
      kind: 'outcome',
      correlationId: 'c1',
      intent: `use ${secret}`,
      params: { url: `https://x.example/?key=${secret}`, [secret]: 1 },
      result: { status: 'error', message: `401 for ${secret}` },
    });
    const file = readFileSync(join(dir, 'chain.jsonl'), 'utf8');
    expect(file).not.toContain(secret);
    expect(file).toContain(SECRET_PLACEHOLDER);
    expect(book.verify().ok).toBe(true);
  });

  it('ignores values too short to be secrets and removes the longest match first', () => {
    rememberSecret('short');
    expect(scrubText('a short text')).toBe('a short text');
    rememberSecret('password12');
    rememberSecret('password1234');
    expect(scrubText('x password1234 y')).toBe(`x ${SECRET_PLACEHOLDER} y`);
    expect(scrubSecrets({ a: ['password12'] })).toEqual({ a: [SECRET_PLACEHOLDER] });
  });
});
