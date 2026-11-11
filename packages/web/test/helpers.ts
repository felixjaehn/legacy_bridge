import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FieldSensitivity } from '@legacy-bridge/audit-log';
import type { GateTarget } from '@legacy-bridge/gatekeeper';
import { BridgeEnvironment } from '@legacy-bridge/runtime';
import { createApprovalApp, type ApprovalAppOptions } from '../src/index.ts';

export const BASE = 'http://localhost:4747';

const POLICIES = `
@id("clerks-write") permit (principal in Group::"clerks", action == Action::"write", resource in System::"echo");
`;

export const alice = { id: 'alice', groups: ['clerks'] };

export function setup(
  o: Partial<Omit<ApprovalAppOptions, 'env'>> = {},
  envOptions: { rateLimit?: false; policies?: string[]; home?: string } = {},
) {
  const { policies = [], home = mkdtempSync(join(tmpdir(), 'web-')), ...rest } = envOptions;
  const env = BridgeEnvironment.open({ home, policies: [POLICIES, ...policies], approvalBaseUrl: BASE, ...rest });
  const app = createApprovalApp({ env, devLogin: true, ...o });
  return { home, env, app };
}

/** App policy that lets approvers reveal masked values of the echo system on the approval screen. */
export const REVEAL_POLICY = `
@id("approvers-reveal") permit (principal in Group::"approver", action == Action::"revealSensitive", resource in System::"echo");
`;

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
  env: BridgeEnvironment,
  target: GateTarget,
  params: Record<string, unknown>,
  extra: {
    intent?: string;
    sensitivity?: Record<string, FieldSensitivity>;
    requiresSecondApproval?: boolean;
    evidence?: Record<string, unknown>;
  } = {},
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

export const getPage = async (app: App, who: { cookie: string }, path: string) => {
  const res = await app.request(`${BASE}${path}`, { headers: { cookie: who.cookie } });
  return { status: res.status, html: await res.text(), res };
};

/** Parameters and evidence shaped like a purchasing price-condition write (invented data). */
export const PRICE_PARAMS = {
  PurchasingInfoRecord: '5300000123',
  PurchasingOrganization: '1010',
  Plant: '1000',
  ConditionType: 'PB00',
  ConditionValidityStartDate: '2026-12-01',
  ConditionValidityEndDate: '9999-12-31',
  ConditionRateValue: '13.1',
  ConditionRateValueUnit: 'EUR',
  ConditionQuantity: '100',
  ConditionQuantityUnit: 'PC',
};

export const PRICE_SENTENCE = 'The new price is 13.10 EUR per 100 pieces.';

export function priceEvidence(o: { newPrice?: string; status?: 'green' | 'amber' | 'red' } = {}) {
  const status = o.status ?? 'green';
  const sentence = PRICE_SENTENCE.replace('13.10', o.newPrice ?? '13.10');
  return {
    checks: [
      { id: 'spf', label: 'SPF', status: 'green', reason: 'the sending server is allowed for bonewright.example' },
      { id: 'deviation', label: 'Price deviation', status, reason: 'compared with the current price' },
    ],
    summary: {
      position: [
        { label: 'Supplier', value: '17300001 Bonewright Metals' },
        { label: 'Material', value: 'RM-1000' },
        { label: 'Plant', value: '1000' },
        { label: 'Info record', value: '5300000123' },
      ],
      oldValue: '12.50 EUR / 100 PC',
      fields: [
        {
          field: 'ConditionRateValue',
          label: 'new price',
          unit: '{ConditionRateValueUnit} / {ConditionQuantity} {ConditionQuantityUnit}',
          correctable: true,
          kind: 'number',
        },
        { field: 'ConditionValidityStartDate', label: 'valid from', correctable: true, kind: 'date' },
      ],
      comparison: {
        label: 'Deviation',
        field: 'ConditionRateValue',
        per: 'ConditionQuantity',
        reference: 0.125,
        threshold: 0.1,
      },
    },
    mail: { id: 'mail-0123456789abcdef', subject: 'Price update' },
    quotes: [
      { field: 'newPrice', value: o.newPrice ?? '13.10', quote: sentence },
      { field: 'currency', value: 'EUR', quote: sentence },
      { field: 'priceUnit', value: '100', quote: sentence },
      { field: 'validFrom', value: '1 December 2026', quote: 'The new price is valid from 1 December 2026.' },
    ],
  };
}
