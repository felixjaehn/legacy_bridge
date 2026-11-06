import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SEED_USERS, UserDirectory, hashPassword, verifyPassword } from '../src/index.ts';

const file = () => join(mkdtempSync(join(tmpdir(), 'users-')), 'users.json');

describe('demo users', () => {
  it('seeds invented demo users: one requester, two approvers and one read-only auditor', () => {
    const f = file();
    const dir = UserDirectory.open(f);
    expect(dir.all().map((u) => u.id)).toEqual(['alice', 'bob', 'carol', 'erin']);
    expect(dir.get('alice')!.roles).toEqual(['requester']);
    expect(dir.get('bob')!.roles).toContain('approver');
    expect(dir.get('erin')!.roles).toEqual(['auditor']);
    expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual(SEED_USERS);
    expect(statSync(f).mode & 0o077).toBe(0);
  });

  it('allows name-only login only in dev mode', () => {
    const dir = UserDirectory.open(file());
    expect(dir.login('bob', undefined, true).ok).toBe(true);
    expect(dir.login('bob', undefined, false)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/no password/),
    });
    expect(dir.login('mallory', undefined, true).ok).toBe(false);
  });

  it('checks scrypt password hashes', () => {
    const f = file();
    writeFileSync(
      f,
      JSON.stringify([
        { id: 'dave', displayName: 'Dave', roles: ['approver'], passwordHash: hashPassword('s3cret-demo') },
      ]),
    );
    const dir = UserDirectory.open(f);
    expect(dir.login('dave', 's3cret-demo', false).ok).toBe(true);
    expect(dir.login('dave', 'wrong', true).ok).toBe(false);
    expect(dir.login('dave', undefined, true).ok).toBe(false);
    expect(verifyPassword('x', 'plain')).toBe(false);
  });

  it('explains a broken users file', () => {
    const f = file();
    writeFileSync(f, '{"id": 1}');
    expect(() => UserDirectory.open(f)).toThrow(/JSON array of users/);
    writeFileSync(f, '[{"id": "Bad Id"}]');
    expect(() => UserDirectory.open(f)).toThrow(/lowercase/);
  });
});
