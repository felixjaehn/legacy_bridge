import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createMcpHandler, type McpServer } from '@modelcontextprotocol/server';
import { sha256Hex } from '@legacy-bridge/audit-log';
import type { Identity } from './server.ts';

export interface TokenRecord {
  hash: string;
  audience: string;
  principal: string;
  groups: string[];
  label: string;
  createdAt: string;
  /** Who issued the token, when that is known (console). They can never approve the principal's requests. */
  issuedBy?: string;
}

/**
 * Bearer tokens issued *for this server* (audience). Only SHA-256 hashes are stored.
 * Tokens for another audience are rejected – no token passthrough.
 */
export class TokenRegistry {
  constructor(readonly file: string) {}

  issue(r: { audience: string; principal: string; groups: string[]; label: string; issuedBy?: string }): string {
    const token = `bridge_${randomBytes(24).toString('base64url')}`;
    const all = this.all();
    all.push({ ...r, hash: sha256Hex(token), createdAt: new Date().toISOString() });
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600 });
    renameSync(tmp, this.file);
    return token;
  }

  verify(token: string, audience: string): TokenRecord | undefined {
    const h = Buffer.from(sha256Hex(token));
    return this.all().find(
      (r) => r.audience === audience && h.length === r.hash.length && timingSafeEqual(h, Buffer.from(r.hash)),
    );
  }

  private all(): TokenRecord[] {
    return existsSync(this.file) ? (JSON.parse(readFileSync(this.file, 'utf8')) as TokenRecord[]) : [];
  }
}

export interface HttpOptions {
  factory: (identity: Identity) => McpServer;
  tokens: TokenRegistry;
  audience: string;
  allowedHosts?: string[];
}

/** DNS-rebinding protection: Host (or URL host) and Origin must be in the allow list. */
export function hostProblem(req: Request, hosts: string[]): Response | undefined {
  const hostname = (h: string) => (h.startsWith('[') ? h.slice(0, h.indexOf(']') + 1) : h.split(':')[0]!).toLowerCase();
  const host = req.headers.get('host') ?? new URL(req.url).host;
  if (!hosts.includes(hostname(host))) return new Response(`Host ${host} is not allowed`, { status: 403 });
  const origin = req.headers.get('origin');
  if (origin) {
    let oh = '';
    try {
      oh = hostname(new URL(origin).host);
    } catch {
      /* invalid origin */
    }
    if (!hosts.includes(oh)) return new Response(`Origin ${origin} is not allowed`, { status: 403 });
  }
  return undefined;
}

/** Web-standard fetch handler: host/origin checks → bearer for this audience → MCP handler. */
export function createHttpFetch(
  o: HttpOptions,
): ((req: Request) => Promise<Response>) & { close: () => Promise<void> } {
  const hosts = o.allowedHosts ?? ['localhost', '127.0.0.1', '[::1]'];
  const handler = createMcpHandler(({ authInfo }) => {
    const extra = (authInfo?.extra ?? {}) as { principal?: string; groups?: string[]; issuedBy?: string };
    if (!extra.principal) throw new Error('unauthenticated');
    return o.factory({
      principal: {
        id: extra.principal,
        groups: extra.groups ?? [],
        ...(extra.issuedBy && extra.issuedBy !== extra.principal ? { issuedBy: extra.issuedBy } : {}),
      },
    });
  });

  const fn = async (req: Request): Promise<Response> => {
    const problem = hostProblem(req, hosts);
    if (problem) return problem;
    const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '');
    const rec = m ? o.tokens.verify(m[1]!, o.audience) : undefined;
    if (!rec) {
      return new Response(
        JSON.stringify({
          error: 'invalid_token',
          error_description: `A bearer token for audience ${o.audience} is required.`,
        }),
        {
          status: 401,
          headers: {
            'content-type': 'application/json',
            'www-authenticate': `Bearer realm="${o.audience}", error="invalid_token"`,
          },
        },
      );
    }
    return handler.fetch(req, {
      authInfo: {
        token: m![1]!,
        clientId: rec.label,
        scopes: [],
        extra: { principal: rec.principal, groups: rec.groups, ...(rec.issuedBy ? { issuedBy: rec.issuedBy } : {}) },
      },
    });
  };
  return Object.assign(fn, { close: () => handler.close() });
}
