/**
 * The SAP mock over RFC: an in-memory stand-in for an SAP system's purchasing BAPIs. Invented data, invented behaviour
 * modelled on SE37 signatures (BAPI_INFORECORD_GETLIST, BAPI_PO_GETDETAIL1, BAPI_PO_CREATE1 with TESTRUN and a
 * BAPIRET2 RETURN table). Info records, price validities and quantity scales come from the same SAP mock database
 * as the OData service, so a price posted over OData is the price a purchase order gets. Purchase orders are kept
 * in memory. Writes are buffered per RFC session and only become visible after BAPI_TRANSACTION_COMMIT in the same
 * session; closing the session or BAPI_TRANSACTION_ROLLBACK discards them.
 *
 * The transport shape matches `RfcTransport` in @legacy-bridge/adapter-rfc structurally, so this mock needs no dependency
 * on the adapter. Not affiliated with SAP SE.
 */
import { SapMockDb, PLANT_ORG, type InfoRecord, type OrgPlant, type ScaleLine, type Validity } from './db.ts';

export type RfcParams = Record<string, unknown>;

export interface SapMockRfcConnection {
  call(functionModule: string, params: RfcParams): Promise<RfcParams>;
  close(): Promise<void>;
}

export interface SapMockRfcTransport {
  open(): Promise<SapMockRfcConnection>;
}

export interface MockPurchaseOrder {
  header: Record<string, unknown>;
  items: Array<Record<string, unknown>>;
}

/** One logged call, for tests that check what reached the system (e.g. no commit without approval). */
export interface SapMockRfcCall {
  session: number;
  functionModule: string;
  testRun: boolean;
}

export interface SapMockRfc {
  transport: SapMockRfcTransport;
  /** Info records, org/plant data, validities and scales (shared with the OData service when passed in). */
  db: SapMockDb;
  /** Committed purchase orders by number. */
  purchaseOrders: Map<string, MockPurchaseOrder>;
  calls: SapMockRfcCall[];
  /** Everything that a test run must never change, as one comparable value. */
  snapshot(): string;
}

type Bapiret2 = {
  TYPE: string;
  ID: string;
  NUMBER: string;
  MESSAGE: string;
  PARAMETER: string;
  ROW: number;
  FIELD: string;
};

const ret = (type: string, number: string, message: string, parameter = '', row = 0, field = ''): Bapiret2 => ({
  TYPE: type,
  ID: 'ZDEMO',
  NUMBER: number,
  MESSAGE: message,
  PARAMETER: parameter,
  ROW: row,
  FIELD: field,
});

const str = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());
/** Initial ABAP values ('', '00000000', '0.00') count as "not given". */
const given = (v: unknown) => {
  const s = str(v);
  return s !== '' && !/^0+$/.test(s) && !/^0*\.0*$/.test(s) ? s : '';
};
const dats = (iso: string) => iso.replace(/-/g, '');
const iso = (d: string) => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : d);
const money = (n: number) => n.toFixed(2);

const general = (r: InfoRecord) => ({
  INFO_REC: r.PurchasingInfoRecord,
  VENDOR: r.Supplier,
  MATERIAL: r.Material,
  MAT_GRP: r.MaterialGroup,
  SHORT_TEXT: r.PurchasingInfoRecordDesc,
  VEND_MAT: r.SupplierMaterialNumber,
  CREATED_AT: dats(r.CreationDate),
});
const purchOrg = (o: OrgPlant) => ({
  INFO_REC: o.PurchasingInfoRecord,
  PURCH_ORG: o.PurchasingOrganization,
  PLANT: o.Plant,
  PUR_GROUP: o.PurchasingGroup,
  NET_PRICE: money(Number(o.NetPriceAmount)),
  CURRENCY: o.Currency,
  PRICE_UNIT: o.MaterialPriceUnitQty,
  ORDERPR_UN: o.PurchaseOrderPriceUnit,
  PLND_DELRY: o.MaterialPlannedDeliveryDurn,
});

/** The PB00 validity in force on `date` (YYYY-MM-DD); the latest start wins. */
function validOn(vs: Validity[], date: string): Validity | undefined {
  return vs
    .filter(
      (v) => v.ConditionType === 'PB00' && v.ConditionValidityStartDate <= date && v.ConditionValidityEndDate >= date,
    )
    .sort((a, b) => b.ConditionValidityStartDate.localeCompare(a.ConditionValidityStartDate))[0];
}

/** Rate for an order quantity: the scale line with the largest quantity <= the order quantity, else the base rate. */
function scaleRate(base: number, lines: ScaleLine[], qty: number): { rate: number; from?: number } {
  let best: { rate: number; from?: number } = { rate: base };
  for (const l of lines) {
    const from = Number(l.ConditionScaleQuantity);
    if (from <= qty && (best.from === undefined || from > best.from))
      best = { rate: Number(l.ConditionRateValue), from };
  }
  return best;
}

export interface SapMockRfcOptions {
  /** Document date used when POHEADER.DOC_DATE is empty (YYYYMMDD). */
  today?: () => string;
  /** SAP mock database (shared with the OData service). Default: a fresh in-memory database with the seed. */
  db?: SapMockDb;
}

/** Creates an isolated SAP mock RFC system with invented info records and one committed purchase order. */
export function createSapMockRfc(opts: SapMockRfcOptions = {}): SapMockRfc {
  const today = opts.today ?? (() => new Date().toISOString().slice(0, 10).replace(/-/g, ''));
  const db = opts.db ?? new SapMockDb(':memory:');
  const purchaseOrders = new Map<string, MockPurchaseOrder>();
  purchaseOrders.set('4500000001', {
    header: {
      PO_NUMBER: '4500000001',
      COMP_CODE: '1010',
      DOC_TYPE: 'NB',
      VENDOR: '17300001',
      PURCH_ORG: '1010',
      PUR_GROUP: '001',
      CURRENCY: 'EUR',
      DOC_DATE: '20261030',
    },
    items: [
      {
        PO_ITEM: '00010',
        MATERIAL: 'RM-1000',
        PLANT: '1010',
        QUANTITY: '500.000',
        PO_UNIT: 'PC',
        NET_PRICE: '12.00',
        PRICE_UNIT: '100',
        SHORT_TEXT: 'Steel bracket 40 mm',
        DELIV_DATE: '20261113',
        INFO_REC: '5300000123',
      },
    ],
  });
  const calls: SapMockRfcCall[] = [];
  let nextPo = 4500000002;
  let sessions = 0;

  function getList(p: RfcParams): RfcParams {
    const f = { VENDOR: str(p.VENDOR), MATERIAL: str(p.MATERIAL), PURCH_ORG: str(p.PURCH_ORG), PLANT: str(p.PLANT) };
    const max = Number(p.MAX_ROWS ?? 0) || Infinity;
    const records = db
      .infoRecords()
      .filter((r) => (!f.VENDOR || r.Supplier === f.VENDOR) && (!f.MATERIAL || r.Material === f.MATERIAL))
      .map((r) => ({
        r,
        orgs: db
          .orgPlants(r.PurchasingInfoRecord)
          .filter(
            (o) => (!f.PURCH_ORG || o.PurchasingOrganization === f.PURCH_ORG) && (!f.PLANT || o.Plant === f.PLANT),
          ),
      }))
      .filter((x) => x.orgs.length)
      .slice(0, max);
    return {
      INFORECORD_GENERAL: records.map((x) => general(x.r)),
      INFORECORD_PURCHORG: records.flatMap((x) => x.orgs.map(purchOrg)),
      RETURN: records.length ? [] : [ret('I', '001', 'No info records match the selection.')],
    };
  }

  function getDetail(p: RfcParams): RfcParams {
    const no = str(p.PURCHASEORDER);
    const po = purchaseOrders.get(no);
    if (!po)
      return {
        POHEADER: {},
        POITEM: [],
        RETURN: [ret('E', '019', `Purchase order ${no || '(empty)'} does not exist.`, 'PURCHASEORDER')],
      };
    return { POHEADER: { ...po.header }, POITEM: po.items.map((i) => ({ ...i })), RETURN: [] };
  }

  /**
   * Checks a new order like ME21N would: supplier, purchasing organization, plant of each item assigned to that
   * organization, an info record with a price valid on the document date for supplier + material + org + plant,
   * minimum order quantity, one currency. Determines the net price from the quantity scale. Returns all messages
   * (E for problems, W/S otherwise) and the completed order.
   */
  function check(p: RfcParams): {
    messages: Bapiret2[];
    header: Record<string, unknown>;
    items: Array<Record<string, unknown>>;
  } {
    const messages: Bapiret2[] = [];
    const h = (p.POHEADER ?? {}) as Record<string, unknown>;
    const vendor = str(h.VENDOR);
    const org = str(h.PURCH_ORG);
    const docDate = given(h.DOC_DATE) || today();
    const date = iso(docDate);
    if (str(h.PO_NUMBER))
      messages.push(
        ret('E', '010', 'Leave PO_NUMBER empty; the system assigns the number.', 'POHEADER', 0, 'PO_NUMBER'),
      );
    const records = db.infoRecords().filter((r) => r.Supplier === vendor);
    if (!records.length)
      messages.push(
        ret('E', '011', `Supplier ${vendor || '(empty)'} is not known in purchasing.`, 'POHEADER', 0, 'VENDOR'),
      );
    if (!org) messages.push(ret('E', '012', 'Purchasing organization is missing.', 'POHEADER', 0, 'PURCH_ORG'));
    else if (!Object.values(PLANT_ORG).includes(org))
      messages.push(ret('E', '020', `Purchasing organization ${org} does not exist.`, 'POHEADER', 0, 'PURCH_ORG'));
    const rows = Array.isArray(p.POITEM) ? (p.POITEM as Array<Record<string, unknown>>) : [];
    if (!rows.length)
      messages.push(ret('E', '013', 'The order has no items. Add at least one row to POITEM.', 'POITEM'));
    const currencies = new Set<string>();
    const items = rows.map((row, i) => {
      const n = i + 1;
      const itemNo = given(row.PO_ITEM) || String(n * 10).padStart(5, '0');
      const label = `Item ${Number(itemNo)}`;
      const material = str(row.MATERIAL);
      const plant = str(row.PLANT);
      const qty = Number(str(row.QUANTITY) || '0');
      const e = (num: string, msg: string, field: string) => messages.push(ret('E', num, msg, 'POITEM', n, field));
      if (!plant) e('021', `${label}: the plant is missing.`, 'PLANT');
      else if (org && PLANT_ORG[plant] !== org)
        e(
          '022',
          PLANT_ORG[plant]
            ? `${label}: plant ${plant} belongs to purchasing organization ${PLANT_ORG[plant]}, not ${org}.`
            : `${label}: plant ${plant} does not exist.`,
          'PLANT',
        );
      if (!(qty > 0)) e('015', `${label}: quantity must be greater than zero.`, 'QUANTITY');
      const rec = records.find((r) => r.Material === material);
      const op = rec && plant ? db.orgPlant(rec.PurchasingInfoRecord, org, plant) : undefined;
      let validity: Validity | undefined;
      if (!rec)
        e(
          '014',
          `${label}: no info record for material ${material || '(empty)'} and supplier ${vendor || '(empty)'}.`,
          'MATERIAL',
        );
      else if (plant && org && !op && PLANT_ORG[plant] === org)
        e(
          '023',
          `${label}: info record ${rec.PurchasingInfoRecord} has no data for purchasing organization ${org} and plant ${plant}.`,
          'PLANT',
        );
      else if (op) {
        validity = validOn(
          db.validities(rec.PurchasingInfoRecord).filter((v) => v.PurchasingOrganization === org && v.Plant === plant),
          date,
        );
        if (!validity)
          e('024', `${label}: info record ${rec.PurchasingInfoRecord} has no price valid on ${date}.`, 'MATERIAL');
        if (qty > 0 && qty < Number(op.MinimumPurchaseOrderQuantity))
          e(
            '025',
            `${label}: quantity ${qty} is below the minimum order quantity ${Number(op.MinimumPurchaseOrderQuantity)} ${op.PurchaseOrderPriceUnit} of info record ${rec.PurchasingInfoRecord}.`,
            'QUANTITY',
          );
      }
      const delivery = given(row.DELIV_DATE);
      if (delivery && delivery < docDate)
        e('026', `${label}: the delivery date ${iso(delivery)} is before the document date ${date}.`, 'DELIV_DATE');

      let netPrice = Number(given(row.NET_PRICE) || '0');
      let priceUnit = Number(given(row.PRICE_UNIT) || '0');
      if (validity) {
        currencies.add(validity.ConditionRateValueUnit);
        const unit = Number(validity.ConditionQuantity) || 1;
        const s = scaleRate(Number(validity.ConditionRateValue), db.scales(validity.ConditionRecord), qty);
        const scaleText =
          s.from !== undefined ? ` from the scale (${s.from} ${validity.ConditionQuantityUnit} and more)` : '';
        if (
          netPrice > 0 &&
          (Math.abs(netPrice / (priceUnit || unit) - s.rate / unit) > 1e-9 || (priceUnit && priceUnit !== unit))
        )
          messages.push(
            ret(
              'W',
              '027',
              `${label}: the given net price ${money(netPrice)} ${validity.ConditionRateValueUnit} per ${priceUnit || unit} differs from the info record price ${money(s.rate)} per ${unit}${scaleText}; the given price is used.`,
              'POITEM',
              n,
              'NET_PRICE',
            ),
          );
        else {
          netPrice = s.rate;
          priceUnit = unit;
          messages.push(
            ret(
              'S',
              '028',
              `${label}: net price ${money(s.rate)} ${validity.ConditionRateValueUnit} per ${unit} ${validity.ConditionQuantityUnit}${scaleText}, condition record ${validity.ConditionRecord}.`,
              'POITEM',
              n,
              'NET_PRICE',
            ),
          );
        }
      }
      return {
        PO_ITEM: itemNo,
        MATERIAL: material,
        PLANT: plant,
        QUANTITY: str(row.QUANTITY),
        PO_UNIT: str(row.PO_UNIT) || op?.PurchaseOrderPriceUnit || 'PC',
        NET_PRICE: money(netPrice),
        PRICE_UNIT: String(priceUnit || 1),
        SHORT_TEXT: str(row.SHORT_TEXT) || rec?.PurchasingInfoRecordDesc || '',
        DELIV_DATE: delivery,
        INFO_REC: rec?.PurchasingInfoRecord ?? '',
      };
    });
    const currency = given(h.CURRENCY) || [...currencies][0] || 'EUR';
    if (currencies.size > 1 || (currencies.size === 1 && !currencies.has(currency)))
      messages.push(
        ret(
          'E',
          '029',
          `The items are priced in ${[...currencies].join(', ')}, but the order currency is ${currency}. One order has one currency.`,
          'POHEADER',
          0,
          'CURRENCY',
        ),
      );
    const header = {
      COMP_CODE: str(h.COMP_CODE) || org || '1010',
      DOC_TYPE: str(h.DOC_TYPE) || 'NB',
      VENDOR: vendor,
      PURCH_ORG: org,
      PUR_GROUP: str(h.PUR_GROUP) || (org === '1710' ? '002' : '001'),
      CURRENCY: currency,
      DOC_DATE: docDate,
    };
    return { messages, header, items };
  }

  const transport: SapMockRfcTransport = {
    async open() {
      const session = ++sessions;
      let buffered: Array<[string, MockPurchaseOrder]> = [];
      let closed = false;
      return {
        async call(fm, params) {
          if (closed) throw new Error('RFC connection is closed. Open a new one.');
          const testRun = str(params.TESTRUN) === 'X';
          calls.push({ session, functionModule: fm, testRun });
          switch (fm) {
            case 'BAPI_INFORECORD_GETLIST':
              return getList(params);
            case 'BAPI_PO_GETDETAIL1':
              return getDetail(params);
            case 'BAPI_PO_CREATE1': {
              const { messages, header, items } = check(params);
              if (messages.some((m) => m.TYPE === 'E')) return { EXPPURCHASEORDER: '', RETURN: messages };
              if (testRun)
                return {
                  EXPPURCHASEORDER: '',
                  RETURN: [
                    ...messages,
                    ret(
                      'S',
                      '016',
                      `Test run: the purchase order with ${items.length} item(s) would be created. Nothing was saved.`,
                    ),
                  ],
                };
              const no = String(nextPo++);
              buffered.push([no, { header: { PO_NUMBER: no, ...header }, items }]);
              return {
                EXPPURCHASEORDER: no,
                RETURN: [...messages, ret('S', '017', `Standard purchase order created under the number ${no}.`)],
              };
            }
            case 'BAPI_TRANSACTION_COMMIT':
              for (const [no, po] of buffered) purchaseOrders.set(no, po);
              buffered = [];
              return { RETURN: {} };
            case 'BAPI_TRANSACTION_ROLLBACK':
              buffered = [];
              return { RETURN: {} };
            default:
              throw new Error(`Function module ${fm} is not available in the SAP mock (FU_NOT_FOUND).`);
          }
        },
        async close() {
          // Like SAP: an open logical unit of work is rolled back when the session ends.
          buffered = [];
          closed = true;
        },
      };
    },
  };

  return {
    transport,
    db,
    purchaseOrders,
    calls,
    snapshot: () =>
      JSON.stringify({
        purchaseOrders: [...purchaseOrders.entries()].sort(),
        nextPo,
        validities: db.countValidities(),
      }),
  };
}

let shared: SapMockRfc | undefined;

/**
 * Transport module entry point (bridge.config.json → adapter.transportModule = "@legacy-bridge/sap-mock/rfc"). One SAP mock
 * per process, so `bridge serve` sees its own committed orders. `transportOptions.dbFile` points it at the database
 * of a running SAP mock OData service (same prices); default is an in-memory database. Needs no credentials.
 */
export function createRfcTransport(options: Record<string, unknown> = {}): SapMockRfcTransport {
  const dbFile = typeof options.dbFile === 'string' && options.dbFile ? options.dbFile : undefined;
  shared ??= createSapMockRfc(dbFile ? { db: new SapMockDb(dbFile) } : {});
  return shared.transport;
}

/** In-memory SAP mock RFC for generated contract tests (see generated/<system>/tests). */
export function createContractMock(): { adapter: { transport: SapMockRfcTransport } } {
  return { adapter: { transport: createSapMockRfc({ today: () => '20261106' }).transport } };
}
