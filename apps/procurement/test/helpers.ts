import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createSapMock, createSapMockRfc } from '@legacy-bridge/sap-mock';
import type { Identity } from '@legacy-bridge/runtime';
import { createApprovalApp } from '@legacy-bridge/web';
import { createApp } from '../src/index.ts';

export const TODAY = '2026-11-06';
export const BASE = 'http://localhost:4747';
export const alice: Identity = { principal: { id: 'alice', groups: ['procurement-buyers'] } };

/** In-memory SAP mock: OData service and RFC BAPIs on one database, fixed "today". */
export async function setup() {
  const home = mkdtempSync(join(tmpdir(), 'procurement-'));
  const sapMock = createSapMock({ dbFile: ':memory:', today: TODAY });
  const rfc = createSapMockRfc({ db: sapMock.db, today: () => TODAY.replace(/-/g, '') });
  const pg = await createApp({
    home,
    approvalBaseUrl: BASE,
    adapters: {
      inforecord: {
        fetch: ((u: RequestInfo | URL, i?: RequestInit) => sapMock.app.fetch(new Request(u, i))) as typeof fetch,
      },
      purchasing: { transport: rfc.transport },
    },
    today: () => TODAY,
  });
  const web = createApprovalApp({ env: pg.env, devLogin: true });
  return { home, sapMock, rfc, pg, web };
}

export type Setup = Awaited<ReturnType<typeof setup>>;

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

/** A price change within the 10 % threshold: 12.40 -> 12.90 EUR per 100 PC in org 1010 / plant 1010. */
export const VALIDITY_PROPOSAL = {
  infoRecord: '5300000123',
  purchasingOrganization: '1010',
  plant: '1010',
  newPrice: 12.9,
  currency: 'EUR',
  priceUnit: 100,
  validFrom: '2026-12-01',
};

/**
 * 5000 PC RM-1000 from supplier 17300001 for plant 1010: scale line 1000 -> 11.50 EUR per 100 PC, order value
 * 575.00 EUR. At or above 500 EUR, so it always waits for a different person (four eyes).
 */
export const ORDER = {
  supplier: '17300001',
  purchasingOrganization: '1010',
  items: [{ material: 'RM-1000', plant: '1010', quantity: 5000, deliveryDate: '2026-11-20' }],
};

/**
 * 1000 PC of the same item: order value 115.00 EUR from a known supplier, so the Cedar policy
 * procurement-auto-approve-small-orders lets it run without a second person.
 */
export const SMALL_ORDER = {
  ...ORDER,
  items: [{ ...ORDER.items[0]!, quantity: 1000 }],
};
