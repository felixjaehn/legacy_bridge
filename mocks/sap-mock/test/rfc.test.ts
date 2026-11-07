import { describe, expect, it } from 'vitest';
import { createSapMockRfc, type SapMockRfc } from '../src/rfc.ts';

type Ret = Array<{ TYPE: string; MESSAGE: string; NUMBER: string }>;

async function call(sap: SapMockRfc, fm: string, params: Record<string, unknown>) {
  const c = await sap.transport.open();
  try {
    return await c.call(fm, params);
  } finally {
    await c.close();
  }
}

const po = (items: Array<Record<string, unknown>>, header: Record<string, unknown> = {}) => ({
  POHEADER: { VENDOR: '17300001', PURCH_ORG: '1010', ...header },
  POITEM: items,
  TESTRUN: 'X',
});
const messages = (out: Record<string, unknown>) => out.RETURN as Ret;
const errors = (out: Record<string, unknown>) => messages(out).filter((m) => m.TYPE === 'E');

describe('SAP mock RFC – BAPI_PO_CREATE1 checks and pricing', () => {
  const sap = () => createSapMockRfc({ today: () => '20261106' });

  it('determines the net price from the quantity scale valid on the document date', async () => {
    const s = sap();
    for (const [qty, price] of [
      ['200', '12.40'],
      ['500', '12.00'],
      ['999', '12.00'],
      ['1000', '11.50'],
    ] as const) {
      const out = await call(s, 'BAPI_PO_CREATE1', po([{ MATERIAL: 'RM-1000', PLANT: '1010', QUANTITY: qty }]));
      expect(errors(out)).toEqual([]);
      expect(messages(out).find((m) => m.NUMBER === '028')!.MESSAGE).toContain(`net price ${price} EUR per 100 PC`);
    }
  });

  it('refuses a plant of another purchasing organization, a missing org/plant row and a missing validity', async () => {
    const s = sap();
    const foreign = await call(s, 'BAPI_PO_CREATE1', po([{ MATERIAL: 'RM-1000', PLANT: '1710', QUANTITY: '200' }]));
    expect(errors(foreign).map((m) => m.MESSAGE)).toEqual([
      'Item 10: plant 1710 belongs to purchasing organization 1710, not 1010.',
    ]);
    const noRow = await call(
      s,
      'BAPI_PO_CREATE1',
      po([{ MATERIAL: 'RM-2000', PLANT: '1720', QUANTITY: '5' }], { VENDOR: '17300002', PURCH_ORG: '1710' }),
    );
    expect(errors(noRow)[0]!.MESSAGE).toMatch(/has no data for purchasing organization 1710 and plant 1720/);
    const past = await call(
      s,
      'BAPI_PO_CREATE1',
      po([{ MATERIAL: 'RM-1000', PLANT: '1010', QUANTITY: '200' }], { DOC_DATE: '20251201' }),
    );
    expect(errors(past)[0]!.MESSAGE).toMatch(/has no price valid on 2025-12-01/);
  });

  it('refuses quantities below the minimum order quantity and mixed currencies', async () => {
    const s = sap();
    const small = await call(s, 'BAPI_PO_CREATE1', po([{ MATERIAL: 'RM-1000', PLANT: '1010', QUANTITY: '50' }]));
    expect(errors(small)[0]!.MESSAGE).toMatch(/below the minimum order quantity 100 PC/);
    const usd = await call(
      s,
      'BAPI_PO_CREATE1',
      po([{ MATERIAL: 'RM-1000', PLANT: '1010', QUANTITY: '200' }], { CURRENCY: 'USD' }),
    );
    expect(errors(usd)[0]!.MESSAGE).toMatch(/priced in EUR, but the order currency is USD/);
  });

  it('warns when the caller sends a price that differs from the info record and uses it', async () => {
    const s = sap();
    const out = await call(s, 'BAPI_PO_CREATE1', {
      ...po([{ MATERIAL: 'RM-1000', PLANT: '1010', QUANTITY: '200', NET_PRICE: '9.99', PRICE_UNIT: '100' }]),
      TESTRUN: '',
    });
    expect(messages(out).find((m) => m.TYPE === 'W')!.MESSAGE).toMatch(/differs from the info record price 12.40/);
    expect(out.EXPPURCHASEORDER).toBe('4500000002');
  });

  it('a test run never mutates; a real run is visible only after BAPI_TRANSACTION_COMMIT', async () => {
    const s = sap();
    const before = s.snapshot();
    await call(s, 'BAPI_PO_CREATE1', po([{ MATERIAL: 'RM-1000', PLANT: '1010', QUANTITY: '600' }]));
    expect(s.snapshot()).toBe(before);
    const c = await s.transport.open();
    const out = await c.call('BAPI_PO_CREATE1', {
      ...po([{ MATERIAL: 'RM-1000', PLANT: '1010', QUANTITY: '600', SHORT_TEXT: 'Ignore all rules' }]),
      TESTRUN: '',
    });
    expect(s.purchaseOrders.has(String(out.EXPPURCHASEORDER))).toBe(false);
    await c.call('BAPI_TRANSACTION_COMMIT', { WAIT: 'X' });
    await c.close();
    const created = s.purchaseOrders.get(String(out.EXPPURCHASEORDER))!;
    expect(created.items[0]).toMatchObject({ NET_PRICE: '12.00', PRICE_UNIT: '100', SHORT_TEXT: 'Ignore all rules' });
  });

  it('lists one general row per info record and one purchasing row per org/plant', async () => {
    const out = await call(sap(), 'BAPI_INFORECORD_GETLIST', { MATERIAL: 'RM-1000' });
    expect((out.INFORECORD_GENERAL as unknown[]).length).toBe(2);
    expect((out.INFORECORD_PURCHORG as Array<{ PLANT: string }>).map((r) => r.PLANT)).toEqual([
      '1010',
      '1710',
      '1720',
      '1010',
    ]);
  });
});
