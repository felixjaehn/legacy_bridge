/**
 * Ghost SAP over RFC: an in-memory stand-in for an SAP system's purchasing BAPIs. Invented data, invented behaviour
 * modelled on SE37 signatures (BAPI_INFORECORD_GETLIST, BAPI_PO_GETDETAIL1, BAPI_PO_CREATE1 with TESTRUN and a
 * BAPIRET2 RETURN table). Writes are buffered per RFC session and only become visible after
 * BAPI_TRANSACTION_COMMIT in the same session; closing the session or BAPI_TRANSACTION_ROLLBACK discards them.
 *
 * The transport shape matches `RfcTransport` in @necro/adapter-rfc structurally, so this mock needs no dependency
 * on the adapter. Not affiliated with SAP SE.
 */

export type RfcParams = Record<string, unknown>;

export interface GhostRfcConnection {
  call(functionModule: string, params: RfcParams): Promise<RfcParams>;
  close(): Promise<void>;
}

export interface GhostRfcTransport {
  open(): Promise<GhostRfcConnection>;
}

export interface GhostInfoRecord {
  INFO_REC: string;
  VENDOR: string;
  MATERIAL: string;
  MAT_GRP: string;
  SHORT_TEXT: string;
  VEND_MAT: string;
  CREATED_AT: string;
  PURCH_ORG: string;
  PLANT: string;
  PUR_GROUP: string;
  NET_PRICE: string;
  CURRENCY: string;
  PRICE_UNIT: string;
  ORDERPR_UN: string;
  PLND_DELRY: string;
}

export interface GhostPurchaseOrder {
  header: Record<string, unknown>;
  items: Array<Record<string, unknown>>;
}

/** One logged call, for tests that check what reached the system (e.g. no commit without approval). */
export interface GhostRfcCall {
  session: number;
  functionModule: string;
  testRun: boolean;
}

export interface GhostRfc {
  transport: GhostRfcTransport;
  infoRecords: GhostInfoRecord[];
  /** Committed purchase orders by number. */
  purchaseOrders: Map<string, GhostPurchaseOrder>;
  calls: GhostRfcCall[];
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
  ID: 'ZGHOST',
  NUMBER: number,
  MESSAGE: message,
  PARAMETER: parameter,
  ROW: row,
  FIELD: field,
});

const str = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());

function seedInfoRecords(): GhostInfoRecord[] {
  const rows: Array<[string, string, string, string, string, string, string, string, string]> = [
    // info record, supplier, material, group, text, supplier material, price, currency, price unit
    ['5300000123', '17300001', 'RM-1000', 'METAL', 'Steel bracket 40 mm', 'LP-BR-40', '12.40', 'EUR', '100'],
    ['5300000124', '17300001', 'RM-1001', 'METAL', 'Steel bracket 60 mm', 'LP-BR-60', '15.90', 'EUR', '100'],
    ['5300000125', '17300002', 'RM-2000', 'PLASTIC', 'Lantern housing, black', 'HG-LH-01', '3.75', 'EUR', '1'],
    ['5300000126', '17300003', 'RM-3000', 'ELEC', 'LED module warm white', 'WW-LED-3', '0.82', 'USD', '1'],
  ];
  return rows.map(([rec, sup, mat, grp, txt, smat, price, cur, unit]) => ({
    INFO_REC: rec,
    VENDOR: sup,
    MATERIAL: mat,
    MAT_GRP: grp,
    SHORT_TEXT: txt,
    VEND_MAT: smat,
    CREATED_AT: '20250602',
    PURCH_ORG: '1010',
    PLANT: '1010',
    PUR_GROUP: '001',
    NET_PRICE: price,
    CURRENCY: cur,
    PRICE_UNIT: unit,
    ORDERPR_UN: 'PC',
    PLND_DELRY: '10',
  }));
}

const general = (r: GhostInfoRecord) => ({
  INFO_REC: r.INFO_REC,
  VENDOR: r.VENDOR,
  MATERIAL: r.MATERIAL,
  MAT_GRP: r.MAT_GRP,
  SHORT_TEXT: r.SHORT_TEXT,
  VEND_MAT: r.VEND_MAT,
  CREATED_AT: r.CREATED_AT,
});
const purchOrg = (r: GhostInfoRecord) => ({
  INFO_REC: r.INFO_REC,
  PURCH_ORG: r.PURCH_ORG,
  PLANT: r.PLANT,
  PUR_GROUP: r.PUR_GROUP,
  NET_PRICE: r.NET_PRICE,
  CURRENCY: r.CURRENCY,
  PRICE_UNIT: r.PRICE_UNIT,
  ORDERPR_UN: r.ORDERPR_UN,
  PLND_DELRY: r.PLND_DELRY,
});

export interface GhostRfcOptions {
  /** Document date used when POHEADER.DOC_DATE is empty (YYYYMMDD). */
  today?: () => string;
}

/** Creates an isolated Ghost SAP RFC system with invented info records and one committed purchase order. */
export function createGhostRfc(opts: GhostRfcOptions = {}): GhostRfc {
  const today = opts.today ?? (() => new Date().toISOString().slice(0, 10).replace(/-/g, ''));
  const infoRecords = seedInfoRecords();
  const purchaseOrders = new Map<string, GhostPurchaseOrder>();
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
        NET_PRICE: '12.40',
        INFO_REC: '5300000123',
      },
    ],
  });
  const calls: GhostRfcCall[] = [];
  let nextPo = 4500000002;
  let sessions = 0;

  function getList(p: RfcParams): RfcParams {
    const f = { VENDOR: str(p.VENDOR), MATERIAL: str(p.MATERIAL), PURCH_ORG: str(p.PURCH_ORG), PLANT: str(p.PLANT) };
    const max = Number(p.MAX_ROWS ?? 0) || Infinity;
    const hits = infoRecords
      .filter((r) => (Object.keys(f) as Array<keyof typeof f>).every((k) => !f[k] || r[k] === f[k]))
      .slice(0, max);
    return {
      INFORECORD_GENERAL: hits.map(general),
      INFORECORD_PURCHORG: hits.map(purchOrg),
      RETURN: hits.length ? [] : [ret('I', '001', 'No info records match the selection.')],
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

  /** Checks a new order; returns errors (BAPIRET2 type E) and the completed items. */
  function check(p: RfcParams): {
    errors: Bapiret2[];
    header: Record<string, unknown>;
    items: Array<Record<string, unknown>>;
  } {
    const errors: Bapiret2[] = [];
    const h = (p.POHEADER ?? {}) as Record<string, unknown>;
    const vendor = str(h.VENDOR);
    const org = str(h.PURCH_ORG);
    if (str(h.PO_NUMBER))
      errors.push(ret('E', '010', 'Leave PO_NUMBER empty; the system assigns the number.', 'POHEADER', 0, 'PO_NUMBER'));
    if (!infoRecords.some((r) => r.VENDOR === vendor))
      errors.push(
        ret('E', '011', `Supplier ${vendor || '(empty)'} is not known in purchasing.`, 'POHEADER', 0, 'VENDOR'),
      );
    if (!org) errors.push(ret('E', '012', 'Purchasing organization is missing.', 'POHEADER', 0, 'PURCH_ORG'));
    const rows = Array.isArray(p.POITEM) ? (p.POITEM as Array<Record<string, unknown>>) : [];
    if (!rows.length) errors.push(ret('E', '013', 'The order has no items. Add at least one row to POITEM.', 'POITEM'));
    const items = rows.map((row, i) => {
      const n = i + 1;
      const material = str(row.MATERIAL);
      const plant = str(row.PLANT) || '1010';
      const rec = infoRecords.find(
        (r) => r.VENDOR === vendor && r.MATERIAL === material && (!org || r.PURCH_ORG === org),
      );
      if (!rec)
        errors.push(
          ret(
            'E',
            '014',
            `Item ${n}: no info record for material ${material || '(empty)'} and supplier ${vendor || '(empty)'}.`,
            'POITEM',
            n,
            'MATERIAL',
          ),
        );
      const qty = Number(str(row.QUANTITY) || '0');
      if (!(qty > 0))
        errors.push(ret('E', '015', `Item ${n}: quantity must be greater than zero.`, 'POITEM', n, 'QUANTITY'));
      const price = Number(str(row.NET_PRICE) || '0');
      return {
        PO_ITEM: str(row.PO_ITEM) && str(row.PO_ITEM) !== '00000' ? str(row.PO_ITEM) : String(n * 10).padStart(5, '0'),
        MATERIAL: material,
        PLANT: plant,
        QUANTITY: str(row.QUANTITY),
        PO_UNIT: str(row.PO_UNIT) || rec?.ORDERPR_UN || 'PC',
        NET_PRICE: price > 0 ? str(row.NET_PRICE) : (rec?.NET_PRICE ?? '0.00'),
        INFO_REC: rec?.INFO_REC ?? '',
      };
    });
    const header = {
      COMP_CODE: str(h.COMP_CODE) || '1010',
      DOC_TYPE: str(h.DOC_TYPE) || 'NB',
      VENDOR: vendor,
      PURCH_ORG: org,
      PUR_GROUP: str(h.PUR_GROUP) || '001',
      CURRENCY: str(h.CURRENCY) || infoRecords.find((r) => r.VENDOR === vendor)?.CURRENCY || 'EUR',
      DOC_DATE: str(h.DOC_DATE) && str(h.DOC_DATE) !== '00000000' ? str(h.DOC_DATE) : today(),
    };
    return { errors, header, items };
  }

  const transport: GhostRfcTransport = {
    async open() {
      const session = ++sessions;
      let buffered: Array<[string, GhostPurchaseOrder]> = [];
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
              const { errors, header, items } = check(params);
              if (errors.length) return { EXPPURCHASEORDER: '', RETURN: errors };
              if (testRun)
                return {
                  EXPPURCHASEORDER: '',
                  RETURN: [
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
                RETURN: [ret('S', '017', `Standard purchase order created under the number ${no}.`)],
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
              throw new Error(`Function module ${fm} is not available in Ghost SAP (FU_NOT_FOUND).`);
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
    infoRecords,
    purchaseOrders,
    calls,
    snapshot: () => JSON.stringify({ infoRecords, purchaseOrders: [...purchaseOrders.entries()].sort(), nextPo }),
  };
}

let shared: GhostRfc | undefined;

/**
 * Transport module entry point (necro.config.json → adapter.transportModule = "@necro/ghost-sap/rfc"). One Ghost SAP
 * per process, so `necro haunt` sees its own committed orders. Needs no credentials.
 */
export function createRfcTransport(): GhostRfcTransport {
  shared ??= createGhostRfc();
  return shared.transport;
}

/** In-memory Ghost SAP RFC for generated contract tests (see generated/<system>/tests). */
export function createContractMock(): { adapter: { transport: GhostRfcTransport } } {
  return { adapter: { transport: createGhostRfc({ today: () => '20261106' }).transport } };
}
