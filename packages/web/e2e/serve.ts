/**
 * Test server for the Playwright + axe specs (not part of the product). Serves the approval app on 127.0.0.1:4799
 * with a temporary BRIDGE_HOME and two extra routes that only exist here:
 *   POST /__e2e/seed    {"newPrice":"14.5","second":true}  -> {"id": "<approval id>"}  (price-condition shaped request)
 *   POST /__e2e/tamper  -> changes one line of the audit log file, so the chain light must turn red
 * Run by playwright.config.ts (`webServer`); start it by hand with `node --import tsx packages/web/e2e/serve.ts`.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { BridgeEnvironment } from '@legacy-bridge/runtime';
import { Hono } from 'hono';
import { createApprovalApp } from '../src/index.ts';

export const E2E_PORT = Number(process.env.E2E_PORT ?? 4799);

const POLICIES = `
@id("clerks-write") permit (principal in Group::"clerks", action == Action::"write", resource in System::"demo-system");
@id("approvers-reveal") permit (principal in Group::"approver", action == Action::"revealSensitive", resource in System::"demo-system");
`;

/** Invented IBAN with a valid checksum (no real account). */
export const E2E_IBAN = 'DE89370400440532013000';

const sentence = (price: string) => `The new price is ${price} EUR per 100 pieces.`;

export function createE2eServer(home = mkdtempSync(join(tmpdir(), 'bridge-e2e-'))) {
  const env = BridgeEnvironment.open({ home, policies: [POLICIES], approvalBaseUrl: `http://localhost:${E2E_PORT}` });
  const approvals = createApprovalApp({ env, devLogin: true });
  let doc = 4100000000;
  const target = {
    invoke: async () => ({ data: { ok: true }, documentNumber: String(++doc) }),
    dryRun: async () => ({ ok: true, check: 'CheckPriceConditionValidity' }),
  };
  const app = new Hono();

  app.post('/__e2e/seed', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { newPrice?: string; second?: boolean };
    const price = body.newPrice ?? '13.10';
    const r = await env.gatekeeper.execute(
      {
        principal: { id: 'alice', groups: ['clerks'] },
        system: 'demo-system',
        tool: 'inforecord_create_pur_info_recd_prcg_cndn_validity',
        classification: 'write',
        intent: 'Supplier announced a new price.',
        requiresSecondApproval: body.second ?? false,
        params: {
          PurchasingInfoRecord: '5300000123',
          Plant: '1000',
          ConditionValidityStartDate: '2026-12-01',
          ConditionRateValue: String(Number(price)),
          ConditionRateValueUnit: 'EUR',
          ConditionQuantity: '100',
          ConditionQuantityUnit: 'PC',
        },
        evidence: {
          checks: [{ id: 'spf', label: 'SPF', status: 'green', reason: 'sender allowed' }],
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
          mail: { id: 'mail-00000000000000e2', subject: 'Price update' },
          quotes: [
            { field: 'newPrice', value: price, quote: sentence(price) },
            { field: 'currency', value: 'EUR', quote: sentence(price) },
          ],
        },
      },
      target,
    );
    if (r.status !== 'pending') return c.json({ error: r }, 500);
    return c.json({ id: r.approvalId, correlationId: r.correlationId });
  });

  /** A request whose IBAN the agent only knows as a placeholder (it read the supplier record before). */
  app.post('/__e2e/seed-sensitive', async (c) => {
    const iban = env.piiGuard
      .session('alice')
      .pseudonymise({ Iban: E2E_IBAN }, { sensitivity: { Iban: 'personal' }, categories: { Iban: 'bank-account' } })
      .data.Iban;
    const r = await env.gatekeeper.execute(
      {
        principal: { id: 'alice', groups: ['clerks'] },
        system: 'demo-system',
        tool: 'supplier_change_bank_account',
        classification: 'write',
        intent: 'Supplier asked to change the bank account.',
        params: { Supplier: '17300001', Iban: iban },
        sensitivity: { Iban: 'personal' },
      },
      target,
    );
    if (r.status !== 'pending') return c.json({ error: r }, 500);
    return c.json({ id: r.approvalId, correlationId: r.correlationId });
  });

  app.post('/__e2e/apply/:id', async (c) => {
    const r = await env.gatekeeper.execute(
      {
        principal: { id: 'alice', groups: ['clerks'] },
        system: 'demo-system',
        tool: 'inforecord_create_pur_info_recd_prcg_cndn_validity',
        classification: 'write',
        params: {},
        approvalId: c.req.param('id'),
      },
      target,
    );
    return c.json(r);
  });

  app.post('/__e2e/tamper', (c) => {
    const lines = readFileSync(env.book.file, 'utf8').split('\n');
    const i = Math.min(1, lines.length - 2);
    lines[i] = lines[i]!.replace('"alice"', '"mallory"');
    writeFileSync(env.book.file, lines.join('\n'));
    return c.json({ tamperedLine: i + 1 });
  });

  app.route('/', approvals);
  return { app, env, home };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { app, home } = createE2eServer();
  serve({ fetch: app.fetch, port: E2E_PORT, hostname: '127.0.0.1' });
  console.error(`e2e approval app on http://localhost:${E2E_PORT} (state in ${home})`);
}
