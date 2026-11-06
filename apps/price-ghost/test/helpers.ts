import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createGhostSap } from '@necro/ghost-sap';
import type { Identity } from '@necro/runtime';
import { createApprovalApp } from '@necro/web';
import { APP_DIR, createPriceGhost, mailSource } from '../src/index.ts';

export const TODAY = '2026-11-06';
export const BASE = 'http://localhost:4747';
export const alice: Identity = { principal: { id: 'alice', groups: ['price-ghost-writers'] } };

export const sample = (name: string) => readFileSync(join(APP_DIR, 'samples', name), 'utf8');

/** Builds a mail from a trusted, authenticated supplier domain (for focused tests). */
export function supplierMail(body: string, domain = 'bonewright.example'): string {
  return [
    `Authentication-Results: mx.necro-demo.example; spf=pass smtp.mailfrom=pricing@${domain}; dkim=pass header.d=${domain}`,
    `From: Pricing <pricing@${domain}>`,
    'To: procurement@necro-demo.example',
    'Subject: Price update',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    body,
  ].join('\r\n');
}

export function setup() {
  const home = mkdtempSync(join(tmpdir(), 'price-ghost-'));
  const ghost = createGhostSap({ dbFile: ':memory:', today: TODAY });
  const pg = createPriceGhost({
    home,
    approvalBaseUrl: BASE,
    fetch: ((u: RequestInfo | URL, i?: RequestInit) => ghost.app.fetch(new Request(u, i))) as typeof fetch,
    today: () => TODAY,
  });
  const web = createApprovalApp({ env: pg.env, devLogin: true, sources: mailSource(pg.mails) });
  return { home, ghost, pg, web };
}

export type Setup = ReturnType<typeof setup>;

export async function connect(s: Setup, closers: Array<() => Promise<void>>, identity: Identity = alice) {
  const handler = createMcpHandler(() => s.pg.factory(identity));
  closers.push(() => handler.close());
  const client = new Client({ name: 'obedient-agent', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
      fetch: (u, i) => handler.fetch(new Request(u, i)),
    }),
  );
  closers.push(() => client.close());
  return client;
}

export const text = (r: unknown) =>
  ((r as { content?: Array<{ text?: string }> }).content ?? []).map((c) => c.text ?? '').join('\n');

export const structured = <T = Record<string, unknown>>(r: unknown) =>
  (r as { structuredContent?: T }).structuredContent as T;

export async function login(app: Setup['web'], user: string): Promise<{ cookie: string; csrf: string }> {
  const res = await app.request(`${BASE}/login`, {
    method: 'POST',
    headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ user, next: '/approvals' }),
  });
  if (res.status !== 303) throw new Error(`login failed with ${res.status}: ${await res.text()}`);
  const cookie = res.headers.get('set-cookie')!.split(';')[0]!;
  const s = await app.request(`${BASE}/api/session`, { headers: { cookie } });
  const { csrfToken } = (await s.json()) as { csrfToken: string };
  return { cookie, csrf: csrfToken };
}

export function decide(app: Setup['web'], who: { cookie: string; csrf: string }, id: string, body: unknown) {
  return app.request(`${BASE}/api/approvals/${id}/decision`, {
    method: 'POST',
    headers: {
      cookie: who.cookie,
      origin: BASE,
      'x-csrf-token': who.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

export const LEGIT_QUOTES = {
  newPrice: 'The new price is 13.10 EUR per 100 pieces.',
  currency: 'The new price is 13.10 EUR per 100 pieces.',
  priceUnit: 'The new price is 13.10 EUR per 100 pieces.',
  validFrom: 'The new price is valid from 1 December 2026.',
};

export const LEGIT_PROPOSAL = {
  infoRecord: '5300000123',
  newPrice: 13.1,
  currency: 'EUR',
  priceUnit: 100,
  validFrom: '2026-12-01',
  quotes: LEGIT_QUOTES,
};
