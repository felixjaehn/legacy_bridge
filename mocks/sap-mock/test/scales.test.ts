import { describe, expect, it } from 'vitest';
import { createSapMock, PLANT_ORG, SERVICE_PATH } from '../src/index.ts';

const S = SERVICE_PATH;
type Json = { d: { results?: Array<Record<string, unknown>> } & Record<string, unknown> };

const sapMock = () => createSapMock({ dbFile: ':memory:', today: '2026-11-06' });

async function csrf(app: ReturnType<typeof sapMock>['app']) {
  const r = await app.request(`${S}/`, { headers: { 'x-csrf-token': 'Fetch' } });
  return { token: r.headers.get('x-csrf-token')!, cookie: r.headers.get('set-cookie')!.split(';')[0]! };
}

const validity = (extra: Record<string, unknown> = {}) => ({
  PurchasingInfoRecord: '5300000123',
  PurchasingOrganization: '1710',
  Plant: '1710',
  PurchasingInfoRecordCategory: '0',
  ConditionType: 'PB00',
  ConditionValidityStartDate: '/Date(1796083200000)/', // 2026-12-01
  ConditionValidityEndDate: '/Date(253402214400000)/',
  ConditionRateValue: '13.00',
  ConditionRateValueUnit: 'USD',
  ConditionQuantity: '100',
  ConditionQuantityUnit: 'PC',
  ...extra,
});

describe('SAP mock seed – purchasing organizations, plants and scales', () => {
  it('has two purchasing organizations, four plants and scale lines for several validities', () => {
    const { db } = sapMock();
    const rows = db.orgPlants();
    expect(new Set(rows.map((r) => r.PurchasingOrganization))).toEqual(new Set(['1010', '1710']));
    expect(new Set(rows.map((r) => r.Plant)).size).toBeGreaterThanOrEqual(3);
    for (const r of rows) expect(PLANT_ORG[r.Plant]).toBe(r.PurchasingOrganization);
    const withScales = db
      .infoRecords()
      .flatMap((r) => db.validities(r.PurchasingInfoRecord))
      .filter((v) => db.scales(v.ConditionRecord).length);
    expect(withScales.length).toBeGreaterThanOrEqual(2);
    // Different currency in the second organization, and one info record with prices in one org/plant only.
    expect(db.orgPlant('5300000123', '1710', '1710')!.Currency).toBe('USD');
    expect(db.orgPlants('5300000125')).toHaveLength(1);
  });

  it('serves the scale entity set with V2 decimals', async () => {
    const { app } = sapMock();
    const r = await app.request(
      `${S}/A_PurInfoRecdPrcgCndnScale?$format=json&$filter=${encodeURIComponent("ConditionRecord eq '0000100001'")}`,
    );
    const rows = ((await r.json()) as Json).d.results!;
    expect(rows.map((x) => [x.ConditionScaleQuantity, x.ConditionRateValue])).toEqual([
      ['1.000', '12.400000000'],
      ['500.000', '12.000000000'],
      ['1000.000', '11.500000000'],
    ]);
  });
});

describe('SAP mock – validity with scale lines in one write (deep insert)', () => {
  it('creates the validity and its scales together and delimits the old validity of that org/plant only', async () => {
    const { app, db } = sapMock();
    const { token, cookie } = await csrf(app);
    const r = await app.request(`${S}/A_PurInfoRecdPrcgCndnValidity`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': token, cookie },
      body: JSON.stringify(
        validity({
          to_PurInfoRecdPrcgCndnScale: [
            { ConditionScaleQuantity: '1', ConditionRateValue: '13.00' },
            { ConditionScaleQuantity: '1000', ConditionRateValue: '12.20' },
          ],
        }),
      ),
    });
    expect(r.status, await r.clone().text()).toBe(201);
    const d = ((await r.json()) as Json).d;
    const record = d.ConditionRecord as string;
    expect((d.to_PurInfoRecdPrcgCndnScale as { results: unknown[] }).results).toHaveLength(2);
    expect(db.scales(record).map((l) => [l.ConditionScaleLine, l.ConditionScaleQuantity])).toEqual([
      ['0001', '1.000'],
      ['0002', '1000.000'],
    ]);
    const vs = db.validities('5300000123');
    const old1710 = vs.find(
      (v) => v.PurchasingOrganization === '1710' && v.Plant === '1710' && v.ConditionRecord !== record,
    )!;
    expect(old1710.ConditionValidityEndDate).toBe('2026-11-30');
    const other = vs.find((v) => v.PurchasingOrganization === '1010')!;
    expect(other.ConditionValidityEndDate).toBe('9999-12-31');
  });

  it('rejects descending scale quantities or a foreign currency and writes nothing', async () => {
    const { app, db } = sapMock();
    const { token, cookie } = await csrf(app);
    const before = db.countValidities();
    for (const lines of [
      [
        { ConditionScaleQuantity: '500', ConditionRateValue: '12' },
        { ConditionScaleQuantity: '100', ConditionRateValue: '11' },
      ],
      [{ ConditionScaleQuantity: '1', ConditionRateValue: '12', ConditionRateValueUnit: 'EUR' }],
    ]) {
      const r = await app.request(`${S}/A_PurInfoRecdPrcgCndnValidity`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': token, cookie },
        body: JSON.stringify(validity({ to_PurInfoRecdPrcgCndnScale: lines })),
      });
      expect(r.status).toBe(400);
    }
    expect(db.countValidities()).toBe(before);
  });

  it('checks the given purchasing organization and plant in the dry-run function', async () => {
    const { app } = sapMock();
    const q = (org: string, plant: string, cur: string) =>
      `${S}/CheckPriceConditionValidity?$format=json&PurchasingInfoRecord='5300000123'&ConditionValidityStartDate=datetime'2026-12-01T00:00:00'&ConditionRateValue=13.00M&ConditionRateValueUnit='${cur}'&PurchasingOrganization='${org}'&Plant='${plant}'`;
    expect((await app.request(q('1710', '1710', 'USD'))).status).toBe(200);
    expect((await app.request(q('1710', '1710', 'EUR'))).status).toBe(400);
    expect((await app.request(q('1010', '1720', 'EUR'))).status).toBe(400);
  });
});
