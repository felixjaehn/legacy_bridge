import { randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'bridge_approval_session';

/**
 * Session cookie name for the server behind `url`. Browsers scope cookies by host, not by port, so every port gets
 * its own name: the console and an app's approval screen on localhost do not sign each other out.
 */
export function sessionCookieName(url: string): string {
  const port = new URL(url).port;
  return port ? `${SESSION_COOKIE}_${port}` : SESSION_COOKIE;
}

export interface Session {
  userId: string;
  /** Per-session CSRF token, embedded in forms and required on every state-changing request. */
  csrf: string;
  expiresAt: number;
}

/** In-memory sessions of the local approval screen. A restart logs everybody out. */
export class SessionStore {
  private readonly sessions = new Map<string, Session>();
  now: () => number = () => Date.now();

  constructor(private readonly ttlMs = 8 * 3600_000) {}

  create(userId: string): { token: string; session: Session } {
    const token = randomBytes(32).toString('base64url');
    const session = { userId, csrf: randomBytes(32).toString('base64url'), expiresAt: this.now() + this.ttlMs };
    this.sessions.set(token, session);
    return { token, session };
  }

  get(token: string | undefined): Session | undefined {
    if (!token) return undefined;
    const s = this.sessions.get(token);
    if (!s) return undefined;
    if (this.now() > s.expiresAt) {
      this.sessions.delete(token);
      return undefined;
    }
    return s;
  }

  destroy(token: string | undefined): void {
    if (token) this.sessions.delete(token);
  }
}

export function tokensEqual(a: string | undefined, b: string): boolean {
  if (!a) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Same-origin check for state-changing requests: the browser's Origin (or Referer) must name the host the request
 * was sent to. Requests without either header are refused.
 */
export function sameOrigin(req: Request): boolean {
  const host = (req.headers.get('host') ?? new URL(req.url).host).toLowerCase();
  const source = req.headers.get('origin') ?? req.headers.get('referer');
  if (!source || source === 'null') return false;
  try {
    return new URL(source).host.toLowerCase() === host;
  } catch {
    return false;
  }
}
