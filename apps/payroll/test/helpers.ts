import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { EMPLOYEES, buildPayrollMaster, readPayChanges, type Employee } from '@legacy-bridge/cobol-batch';
import { createPayeeCheck } from '@legacy-bridge/payee-check';
import type { Identity } from '@legacy-bridge/runtime';
import { createApprovalApp } from '@legacy-bridge/web';
import { createApp } from '../src/index.ts';

export const TODAY = '2026-11-06';
export const BASE = 'http://localhost:4748';
export const alice: Identity = { principal: { id: 'alice', groups: ['payroll-clerks'] } };
export const dave: Identity = { principal: { id: 'dave', groups: ['payroll-clerks'] } };

/**
 * A fresh state directory with its own copy of the payroll master (invented employees, or the ones given) and an
 * empty batch-input file location; the Payee Check mock runs in process.
 */
export async function setup(o: { employees?: readonly Employee[]; onPayeeCheck?: (master: string) => void } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'payroll-'));
  const master = join(home, 'PAYMAST.DAT');
  const batch = join(home, 'PAYCHG.DAT');
  writeFileSync(master, buildPayrollMaster('ascii', o.employees ?? EMPLOYEES));
  const payee = createPayeeCheck();
  const app = await createApp({
    home,
    approvalBaseUrl: BASE,
    adapters: {
      payroll: { dataFile: master, batchInput: { file: batch } },
      'payee-check': {
        baseUrl: 'http://payee-check.test',
        fetch: ((u: RequestInfo | URL, i?: RequestInit) => {
          o.onPayeeCheck?.(master);
          return payee.app.fetch(new Request(u, i));
        }) as typeof fetch,
      },
    },
    today: () => TODAY,
  });
  const web = createApprovalApp({ env: app.env, devLogin: true });
  return { home, master, batch, payee, app, web };
}

export type Setup = Awaited<ReturnType<typeof setup>>;

export async function connect(s: Setup, closers: Array<() => Promise<void>>, identity: Identity = alice) {
  const handler = createMcpHandler(() => s.app.factory(identity));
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

/** Everything the agent can see of a tool result. */
export const visible = (r: unknown) => `${text(r)}\n${JSON.stringify(structured(r) ?? {})}`;

export async function call(client: Client, name: string, args: Record<string, unknown>) {
  return client.callTool({ name, arguments: args });
}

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

export function reveal(app: Setup['web'], who: { cookie: string; csrf: string }, id: string, ref: string) {
  return app.request(`${BASE}/api/approvals/${id}/reveal`, {
    method: 'POST',
    headers: {
      cookie: who.cookie,
      origin: BASE,
      'x-csrf-token': who.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ ref }),
  });
}

/** The change records in the batch-input file, decoded with the change copybook (none if it does not exist). */
export const batchRecords = (s: Setup) => (existsSync(s.batch) ? readPayChanges(readFileSync(s.batch), 'ascii') : []);

export const chain = (s: Setup) => readFileSync(s.app.env.book.file, 'utf8');

export const entries = (s: Setup) =>
  chain(s)
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown> & { kind: string; tool?: string; data?: { type?: string } });

/** IBAN with the non-existent country code XX and valid mod-97 check digits (like the mock data). */
export function xxIban(bban: string): string {
  const digits = [...`${bban}XX00`].map((c) => (/\d/.test(c) ? c : String(c.charCodeAt(0) - 55))).join('');
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return `XX${String(98 - rest).padStart(2, '0')}${bban}`;
}
