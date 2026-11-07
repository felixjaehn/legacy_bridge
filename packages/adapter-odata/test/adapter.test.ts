import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSapMock, SERVICE_PATH } from '@legacy-bridge/sap-mock';
import type { BridgeIR } from '@legacy-bridge/ir';
import { describe, expect, it } from 'vitest';
import { ODataAdapter, parseODataMetadata } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const ir: BridgeIR = parseODataMetadata(readFileSync(join(here, '../../../legacy/inforecord.edmx'), 'utf8'), {
  systemId: 'inforecord',
});
const op = (name: string) => ir.operations.find((o) => o.toolName === name)!;
const ctx = { principal: 'alice' };

function setup(apiKey?: string) {
  const sapMock = createSapMock({ dbFile: ':memory:', today: '2026-11-12', ...(apiKey ? { apiKey } : {}) });
  const calls: string[] = [];
  const fetchImpl = async (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    calls.push(`${req.method} ${new URL(req.url).pathname.replace(SERVICE_PATH, '')}${new URL(req.url).search}`);
    return sapMock.app.fetch(req);
  };
  if (apiKey) process.env.TEST_MOCK_KEY = apiKey;
  const adapter = new ODataAdapter(ir, {
    baseUrl: 'http://sap-mock.local',
    servicePath: SERVICE_PATH,
    ...(apiKey ? { apiKeyEnv: 'TEST_MOCK_KEY' } : {}),
    fetch: fetchImpl as typeof fetch,
  });
  return { adapter, calls, sapMock };
}

describe('ODataAdapter.invoke – reads', () => {
  it('lists with equality filters and returns plain objects with ISO dates', async () => {
    const { adapter, calls } = setup();
    const r = await adapter.invoke(op('inforecord_list_purchasing_info_record'), { Supplier: '17300001' }, ctx);
    const rows = r.data as Array<Record<string, unknown>>;
    expect(rows.map((x) => x.PurchasingInfoRecord)).toEqual(['5300000123', '5300000124']);
    expect(rows[0]).not.toHaveProperty('__metadata');
    expect(rows[0]!.CreationDate).toBe('2025-06-02');
    expect(calls[0]).toMatch(/\$filter=Supplier(\+|%20)eq(\+|%20)%2717300001%27/);
  });

  it('pages with an opaque cursor', async () => {
    const { adapter } = setup();
    const list = op('inforecord_list_purchasing_info_record');
    const p1 = await adapter.invoke(list, { pageSize: 3 }, ctx);
    expect((p1.data as unknown[]).length).toBe(3);
    expect(p1.nextCursor).toBeTruthy();
    const p2 = await adapter.invoke(list, { pageSize: 3, cursor: p1.nextCursor }, ctx);
    expect((p2.data as unknown[]).length).toBe(2); // five seeded info records
    expect(p2.nextCursor).toBeUndefined();
  });

  it('reads by composite key', async () => {
    const { adapter } = setup();
    const r = await adapter.invoke(
      op('inforecord_get_purg_info_recd_org_plant_data'),
      {
        PurchasingInfoRecord: '5300000123',
        PurchasingInfoRecordCategory: '0',
        PurchasingOrganization: '1010',
        Plant: '1010',
      },
      ctx,
    );
    expect(r.data).toMatchObject({ NetPriceAmount: '12.400', Currency: 'EUR' });
  });

  it('turns SAP errors into plain-English errors', async () => {
    const { adapter } = setup();
    await expect(
      adapter.invoke(op('inforecord_get_purchasing_info_record'), { PurchasingInfoRecord: '9999999999' }, ctx),
    ).rejects.toThrow(/SAP returned 404 .*not found/);
  });

  it('sends the API key from the environment, never from config values', async () => {
    const { adapter } = setup('s3cret-key');
    const r = await adapter.invoke(op('inforecord_list_purchasing_info_record'), {}, ctx);
    expect((r.data as unknown[]).length).toBe(5);
  });
});

describe('ODataAdapter – writes', () => {
  const input = {
    PurchasingInfoRecord: '5300000123',
    PurchasingOrganization: '1010',
    Plant: '1010',
    PurchasingInfoRecordCategory: '0',
    ConditionType: 'PB00',
    ConditionValidityStartDate: '2026-11-20',
    ConditionValidityEndDate: '9999-12-31',
    ConditionRateValue: '13.10',
    ConditionRateValueUnit: 'EUR',
    ConditionQuantity: '100',
    ConditionQuantityUnit: 'PC',
  };

  it('fetches a CSRF token, creates and returns the document number', async () => {
    const { adapter, calls } = setup();
    const r = await adapter.invoke(op('inforecord_create_pur_info_recd_prcg_cndn_validity'), input, ctx);
    expect(r.documentNumber).toMatch(/^\d{10}$/);
    expect(r.data).toMatchObject({ ConditionRateValue: '13.100000000', ConditionValidityStartDate: '2026-11-20' });
    expect(calls.filter((c) => c.startsWith('GET')).length).toBeGreaterThanOrEqual(1);
    expect(calls.at(-1)).toMatch(/^POST \/A_PurInfoRecdPrcgCndnValidity/);
  });

  it('runs the Check… function as dry run without writing', async () => {
    const { adapter, sapMock } = setup();
    const before = sapMock.db.countValidities();
    const ok = await adapter.dryRun!(op('inforecord_create_pur_info_recd_prcg_cndn_validity'), input, ctx);
    expect(ok).toMatchObject({ ok: true });
    const bad = await adapter.dryRun!(
      op('inforecord_create_pur_info_recd_prcg_cndn_validity'),
      { ...input, ConditionRateValueUnit: 'USD' },
      ctx,
    );
    expect(bad).toMatchObject({ ok: false, message: expect.stringMatching(/Currency USD differs/) });
    expect(sapMock.db.countValidities()).toBe(before);
  });
});
