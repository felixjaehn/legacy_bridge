import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseODataMetadata } from '@legacy-bridge/adapter-odata';
import { describe, expect, it } from 'vitest';
import { createSapMock, SERVICE_PATH } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const edmx = readFileSync(join(here, '../../../legacy/inforecord.edmx'), 'utf8');

function sapMock(opts: { apiKey?: string; today?: string } = {}) {
  return createSapMock({
    dbFile: ':memory:',
    today: opts.today ?? '2026-11-12',
    ...(opts.apiKey ? { apiKey: opts.apiKey } : {}),
  });
}

const S = SERVICE_PATH;
type Json = { d: { results?: Array<Record<string, unknown>>; __count?: string } & Record<string, unknown> };

async function csrf(app: ReturnType<typeof sapMock>['app'], headers: Record<string, string> = {}) {
  const r = await app.request(`${S}/`, { headers: { 'x-csrf-token': 'Fetch', ...headers } });
  return { token: r.headers.get('x-csrf-token')!, cookie: r.headers.get('set-cookie')!.split(';')[0]! };
}

const newValidity = {
  PurchasingInfoRecord: '5300000123',
  PurchasingOrganization: '1010',
  Plant: '1010',
  PurchasingInfoRecordCategory: '0',
  ConditionType: 'PB00',
  ConditionValidityStartDate: '/Date(1795132800000)/', // 2026-11-20
  ConditionValidityEndDate: '/Date(253402214400000)/', // 9999-12-31
  ConditionRateValue: '13.10',
  ConditionRateValueUnit: 'EUR',
  ConditionQuantity: '100',
  ConditionQuantityUnit: 'PC',
};

describe('SAP mock – browser UI', () => {
  it('answers the browser favicon request without an error status', async () => {
    const { app } = sapMock();
    expect((await app.request('/favicon.ico')).status).toBe(204);
  });
});

describe('SAP mock – contract with the self-authored $metadata', () => {
  it('serves the same $metadata the generator reads', async () => {
    const { app } = sapMock();
    const r = await app.request(`${S}/$metadata`);
    expect(r.headers.get('content-type')).toMatch(/xml/);
    const ir = parseODataMetadata(await r.text(), { systemId: 'inforecord' });
    expect(ir.operations.length).toBe(parseODataMetadata(edmx, { systemId: 'inforecord' }).operations.length);
  });

  it('answers every entity set of the IR with V2 JSON', async () => {
    const { app } = sapMock();
    const ir = parseODataMetadata(edmx, { systemId: 'inforecord' });
    const sets = [...new Set(ir.operations.map((o) => o.binding.entitySet).filter(Boolean))] as string[];
    for (const set of sets) {
      const r = await app.request(`${S}/${set}?$format=json&$top=2&$inlinecount=allpages`);
      expect(r.status, set).toBe(200);
      const j = (await r.json()) as Json;
      expect(Array.isArray(j.d.results), set).toBe(true);
      expect(Number(j.d.__count)).toBeGreaterThan(0);
    }
  });
});

describe('SAP mock – reads', () => {
  it('filters with $filter eq/and and pages with $top/$skip', async () => {
    const { app } = sapMock();
    const all = (await (await app.request(`${S}/A_PurchasingInfoRecord?$format=json`)).json()) as Json;
    expect(all.d.results!.length).toBeGreaterThanOrEqual(3);
    const r = await app.request(
      `${S}/A_PurchasingInfoRecord?$format=json&$filter=${encodeURIComponent("Supplier eq '17300001' and Material eq 'RM-1000'")}`,
    );
    const j = (await r.json()) as Json;
    expect(j.d.results).toHaveLength(1);
    expect(j.d.results![0]).toMatchObject({ PurchasingInfoRecord: '5300000123', Supplier: '17300001' });
    expect((j.d.results![0]!.__metadata as { type: string }).type).toBe(
      'API_INFORECORD_PROCESS_SRV.A_PurchasingInfoRecordType',
    );
    const page = (await (await app.request(`${S}/A_PurchasingInfoRecord?$format=json&$top=1&$skip=1`)).json()) as Json;
    expect(page.d.results).toHaveLength(1);
    expect(page.d.results![0]!.PurchasingInfoRecord).toBe(all.d.results![1]!.PurchasingInfoRecord);
  });

  it('reads by composite key and returns 404 in SAP error format', async () => {
    const { app } = sapMock();
    const key =
      "PurchasingInfoRecord='5300000123',PurchasingInfoRecordCategory='0',PurchasingOrganization='1010',Plant='1010'";
    const r = await app.request(`${S}/A_PurgInfoRecdOrgPlantData(${key})?$format=json`);
    expect(r.status).toBe(200);
    expect(((await r.json()) as Json).d).toMatchObject({ NetPriceAmount: '12.400', Currency: 'EUR' });
    const miss = await app.request(`${S}/A_PurchasingInfoRecord('9999999999')?$format=json`);
    expect(miss.status).toBe(404);
    expect(await miss.json()).toMatchObject({
      error: { code: expect.any(String), message: { lang: 'en', value: expect.stringMatching(/not found/i) } },
    });
  });

  it('requires the API key when configured', async () => {
    const { app } = sapMock({ apiKey: 'k' });
    expect((await app.request(`${S}/A_PurchasingInfoRecord?$format=json`)).status).toBe(401);
    expect((await app.request(`${S}/A_PurchasingInfoRecord?$format=json`, { headers: { APIKey: 'k' } })).status).toBe(
      200,
    );
  });
});

describe('SAP mock – writes', () => {
  it('rejects writes without a valid CSRF token (403 Required)', async () => {
    const { app } = sapMock();
    const r = await app.request(`${S}/A_PurInfoRecdPrcgCndnValidity`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(newValidity),
    });
    expect(r.status).toBe(403);
    expect(r.headers.get('x-csrf-token')).toBe('Required');
  });

  it('creates a new validity, delimits the old one and keeps the price history', async () => {
    const { app } = sapMock();
    const { token, cookie } = await csrf(app);
    const r = await app.request(`${S}/A_PurInfoRecdPrcgCndnValidity`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'x-csrf-token': token, cookie },
      body: JSON.stringify(newValidity),
    });
    expect(r.status).toBe(201);
    const created = ((await r.json()) as Json).d;
    expect(created.ConditionRecord).toMatch(/^\d{10}$/);
    expect(created.ConditionRateValue).toBe('13.100000000');

    const hist = (await (
      await app.request(
        `${S}/A_PurInfoRecdPrcgCndnValidity?$format=json&$filter=${encodeURIComponent("PurchasingInfoRecord eq '5300000123'")}`,
      )
    ).json()) as Json;
    const rows = hist.d.results!.map((x) => [
      x.ConditionRateValue,
      x.ConditionValidityStartDate,
      x.ConditionValidityEndDate,
    ]);
    expect(rows).toContainEqual(['12.400000000', '/Date(1767225600000)/', '/Date(1795046400000)/']); // old: until 2026-11-19
    expect(rows).toContainEqual(['13.100000000', '/Date(1795132800000)/', '/Date(253402214400000)/']);
  });

  it('cannot change the validity end of an existing record (no update/MERGE)', async () => {
    const { app } = sapMock();
    const { token, cookie } = await csrf(app);
    for (const method of ['PATCH', 'PUT', 'MERGE', 'DELETE']) {
      const r = await app.request(
        `${S}/A_PurInfoRecdPrcgCndnValidity(ConditionRecord='0000100001',ConditionValidityEndDate=datetime'9999-12-31T00:00:00')`,
        {
          method,
          headers: { 'content-type': 'application/json', 'x-csrf-token': token, cookie },
          body: JSON.stringify({ ConditionValidityEndDate: '/Date(0)/' }),
        },
      );
      expect(r.status, method).toBe(405);
    }
  });

  it('validates through the Check… function (dry run) without writing', async () => {
    const { app, db } = sapMock();
    const before = db.countValidities();
    const ok = await app.request(
      `${S}/CheckPriceConditionValidity?$format=json&PurchasingInfoRecord='5300000123'&ConditionValidityStartDate=datetime'2026-11-20T00:00:00'&ConditionRateValue=13.10M&ConditionRateValueUnit='EUR'`,
    );
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as Json).d).toMatchObject({ ConditionRateValue: '13.100000000', ConditionRecord: '' });
    const past = await app.request(
      `${S}/CheckPriceConditionValidity?$format=json&PurchasingInfoRecord='5300000123'&ConditionValidityStartDate=datetime'2026-01-01T00:00:00'&ConditionRateValue=13.10M&ConditionRateValueUnit='EUR'`,
    );
    expect(past.status).toBe(400);
    expect(JSON.stringify(await past.json())).toMatch(/in the past/);
    const usd = await app.request(
      `${S}/CheckPriceConditionValidity?$format=json&PurchasingInfoRecord='5300000123'&ConditionValidityStartDate=datetime'2026-11-20T00:00:00'&ConditionRateValue=13.10M&ConditionRateValueUnit='USD'`,
    );
    expect(usd.status).toBe(400);
    expect(db.countValidities()).toBe(before);
  });

  it('rejects creates that the check would reject', async () => {
    const { app } = sapMock();
    const { token, cookie } = await csrf(app);
    const r = await app.request(`${S}/A_PurInfoRecdPrcgCndnValidity`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': token, cookie },
      body: JSON.stringify({ ...newValidity, PurchasingInfoRecord: '0000000000' }),
    });
    expect(r.status).toBe(400);
  });
});

describe('SAP mock – retro UI', () => {
  it('shows an info record with price history', async () => {
    const { app } = sapMock();
    const html = await (await app.request('/ui/inforecord/5300000123')).text();
    expect(html).toMatch(/EINA/);
    expect(html).toMatch(/KONP/);
    expect(html).toMatch(/12\.40/);
    expect(html).not.toMatch(/<script/i);
  });
});
