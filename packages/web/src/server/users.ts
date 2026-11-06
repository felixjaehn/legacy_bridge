import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type Role = 'requester' | 'approver' | 'auditor';

const ROLES: readonly Role[] = ['requester', 'approver', 'auditor'];

/** A local demo user. `id` is the pseudonymous principal id that also appears in the Book of the Dead. */
export interface DemoUser {
  id: string;
  displayName: string;
  roles: Role[];
  /** Optional `scrypt$<salt>$<hash>` (base64url). Without it the user can only log in when dev login is on. */
  passwordHash?: string;
}

/** Invented demo users. alice requests changes through the agent; bob and carol approve; erin audits (read-only). */
export const SEED_USERS: readonly DemoUser[] = [
  { id: 'alice', displayName: 'Alice (procurement clerk, requester)', roles: ['requester'] },
  { id: 'bob', displayName: 'Bob (purchasing lead, approver)', roles: ['approver'] },
  { id: 'carol', displayName: 'Carol (controller, second approver)', roles: ['approver'] },
  { id: 'erin', displayName: 'Erin (internal audit, read-only)', roles: ['auditor'] },
];

const ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export function hashPassword(password: string, salt = randomBytes(16)): string {
  const hash = scryptSync(password, salt, 32);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const actual = scryptSync(password, Buffer.from(salt, 'base64url'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function parseUsers(json: unknown, file: string): DemoUser[] {
  if (!Array.isArray(json)) throw new Error(`${file} must contain a JSON array of users. Fix or delete the file.`);
  return json.map((u, i) => {
    const r = u as Partial<DemoUser>;
    if (typeof r.id !== 'string' || !ID_RE.test(r.id))
      throw new Error(`User ${i + 1} in ${file} needs an id of lowercase letters, digits, ".", "_" or "-".`);
    const roles = Array.isArray(r.roles) ? r.roles.filter((x): x is Role => ROLES.includes(x)) : [];
    return {
      id: r.id,
      displayName: typeof r.displayName === 'string' ? r.displayName : r.id,
      roles,
      ...(typeof r.passwordHash === 'string' ? { passwordHash: r.passwordHash } : {}),
    };
  });
}

export type LoginResult = { ok: true; user: DemoUser } | { ok: false; message: string };

/** Users of the approval screen, stored in `statePaths().users` (users.json). Seeded with demo users on first use. */
export class UserDirectory {
  private constructor(
    readonly file: string,
    private readonly users: DemoUser[],
  ) {}

  static open(file: string): UserDirectory {
    if (!existsSync(file)) {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(SEED_USERS, null, 2), { mode: 0o600 });
      renameSync(tmp, file);
    }
    let json: unknown;
    try {
      json = JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
      throw new Error(`Cannot read ${file}: ${(e as Error).message}. Fix or delete the file to reseed demo users.`, {
        cause: e,
      });
    }
    return new UserDirectory(file, parseUsers(json, file));
  }

  all(): DemoUser[] {
    return [...this.users];
  }

  get(id: string): DemoUser | undefined {
    return this.users.find((u) => u.id === id);
  }

  login(id: string, password: string | undefined, devLogin: boolean): LoginResult {
    const user = this.get(id);
    const denied = { ok: false as const, message: 'Unknown user or wrong password. Check both and try again.' };
    if (!user) return denied;
    if (user.passwordHash) return password && verifyPassword(password, user.passwordHash) ? { ok: true, user } : denied;
    if (!devLogin)
      return {
        ok: false,
        message: `${id} has no password. Set a passwordHash in ${this.file} or start the screen with dev login.`,
      };
    return { ok: true, user };
  }
}
