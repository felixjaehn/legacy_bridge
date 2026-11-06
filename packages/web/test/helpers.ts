import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FieldSensitivity } from '@necro/book-of-the-dead';
import type { GateTarget } from '@necro/gatekeeper';
import { NecroEnvironment } from '@necro/runtime';
import { createApprovalApp, type ApprovalAppOptions } from '../src/index.ts';

export const BASE = 'http://localhost:4747';

const POLICIES = `
@id("clerks-write") permit (principal in Group::"clerks", action == Action::"write", resource in System::"echo");
`;

export const alice = { id: 'alice', groups: ['clerks'] };

export function setup(o: Partial<Omit<ApprovalAppOptions, 'env'>> = {}) {
  const home = mkdtempSync(join(tmpdir(), 'web-'));
  const env = NecroEnvironment.open({ home, policies: [POLICIES], approvalBaseUrl: BASE });
  const app = createApprovalApp({ env, devLogin: true, ...o });
  return { home, env, app };
}

export type App = ReturnType<typeof setup>['app'];

/** A fake target that records every value the Gatekeeper hands to the legacy system. */
export function recordingTarget() {
  const invoked: Array<Record<string, unknown>> = [];
  const target: GateTarget = {
    invoke: async (params) => {
      invoked.push(params);
      return { data: { stored: params }, documentNumber: `REC-${invoked.length}` };
    },
    dryRun: async (params) => ({ wouldStore: params, valid: true }),
  };
  return { invoked, target };
}

export async function requestApproval(
  env: NecroEnvironment,
  target: GateTarget,
  params: Record<string, unknown>,
  extra: { intent?: string; sensitivity?: Record<string, FieldSensitivity>; requiresSecondApproval?: boolean } = {},
): Promise<string> {
  const r = await env.gatekeeper.execute(
    {
      principal: alice,
      system: 'echo',
      tool: 'echo_store_message',
      classification: 'write',
      params,
      ...extra,
    },
    target,
  );
  if (r.status !== 'pending') throw new Error(`expected pending, got ${JSON.stringify(r)}`);
  return r.approvalId;
}

export async function login(app: App, user: string): Promise<{ cookie: string; csrf: string }> {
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

export function decide(
  app: App,
  who: { cookie: string; csrf: string },
  id: string,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return app.request(`${BASE}/api/approvals/${id}/decision`, {
    method: 'POST',
    headers: {
      cookie: who.cookie,
      origin: BASE,
      'x-csrf-token': who.csrf,
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

export function postForm(app: App, who: { cookie: string; csrf: string }, id: string, fields: Record<string, string>) {
  return app.request(`${BASE}/approve/${id}`, {
    method: 'POST',
    headers: { cookie: who.cookie, origin: BASE, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrf: who.csrf, ...fields }),
  });
}
