import Database from 'better-sqlite3';

export interface InfoRecord {
  PurchasingInfoRecord: string;
  Supplier: string;
  Material: string;
  MaterialGroup: string;
  PurchasingInfoRecordDesc: string;
  SupplierMaterialNumber: string;
  CreationDate: string; // YYYY-MM-DD
  IsDeleted: number;
}

export interface OrgPlant {
  PurchasingInfoRecord: string;
  PurchasingInfoRecordCategory: string;
  PurchasingOrganization: string;
  Plant: string;
  PurchasingGroup: string;
  Currency: string;
  NetPriceAmount: string;
  MaterialPriceUnitQty: string;
  PurchaseOrderPriceUnit: string;
  MinimumPurchaseOrderQuantity: string;
  StandardPurchaseOrderQuantity: string;
  MaterialPlannedDeliveryDurn: string;
}

export interface Validity {
  ConditionRecord: string;
  ConditionValidityEndDate: string; // YYYY-MM-DD
  ConditionValidityStartDate: string;
  PurchasingInfoRecord: string;
  PurchasingOrganization: string;
  Plant: string;
  PurchasingInfoRecordCategory: string;
  ConditionType: string;
  ConditionRateValue: string;
  ConditionRateValueUnit: string;
  ConditionQuantity: string;
  ConditionQuantityUnit: string;
  CreatedByUser: string;
}

/** One quantity scale line of a condition record (like KONM): from this quantity on, this rate applies. */
export interface ScaleLine {
  ConditionRecord: string;
  ConditionScaleLine: string; // 0001, 0002, ...
  ConditionScaleQuantity: string;
  ConditionScaleQuantityUnit: string;
  ConditionRateValue: string;
  ConditionRateValueUnit: string;
}

export type NewScaleLine = Pick<
  ScaleLine,
  'ConditionScaleQuantity' | 'ConditionScaleQuantityUnit' | 'ConditionRateValue' | 'ConditionRateValueUnit'
>;

export const TABLES = {
  A_PurchasingInfoRecord: { table: 'info_record', keys: ['PurchasingInfoRecord'] },
  A_PurgInfoRecdOrgPlantData: {
    table: 'org_plant',
    keys: ['PurchasingInfoRecord', 'PurchasingInfoRecordCategory', 'PurchasingOrganization', 'Plant'],
  },
  A_PurInfoRecdPrcgCndnValidity: { table: 'validity', keys: ['ConditionRecord', 'ConditionValidityEndDate'] },
  A_PurInfoRecdPrcgCndnScale: { table: 'scale', keys: ['ConditionRecord', 'ConditionScaleLine'] },
} as const;
export type EntitySet = keyof typeof TABLES;

/** Plant → purchasing organization responsible for it (like T024W). Invented codes. */
export const PLANT_ORG: Readonly<Record<string, string>> = {
  '1010': '1010',
  '1020': '1010',
  '1710': '1710',
  '1720': '1710',
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS info_record (
  PurchasingInfoRecord TEXT PRIMARY KEY, Supplier TEXT, Material TEXT, MaterialGroup TEXT,
  PurchasingInfoRecordDesc TEXT, SupplierMaterialNumber TEXT, CreationDate TEXT, IsDeleted INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS org_plant (
  PurchasingInfoRecord TEXT, PurchasingInfoRecordCategory TEXT, PurchasingOrganization TEXT, Plant TEXT,
  PurchasingGroup TEXT, Currency TEXT, NetPriceAmount TEXT, MaterialPriceUnitQty TEXT, PurchaseOrderPriceUnit TEXT,
  MinimumPurchaseOrderQuantity TEXT, StandardPurchaseOrderQuantity TEXT, MaterialPlannedDeliveryDurn TEXT,
  PRIMARY KEY (PurchasingInfoRecord, PurchasingInfoRecordCategory, PurchasingOrganization, Plant));
CREATE TABLE IF NOT EXISTS validity (
  ConditionRecord TEXT, ConditionValidityEndDate TEXT, ConditionValidityStartDate TEXT,
  PurchasingInfoRecord TEXT, PurchasingOrganization TEXT, Plant TEXT, PurchasingInfoRecordCategory TEXT,
  ConditionType TEXT, ConditionRateValue TEXT, ConditionRateValueUnit TEXT, ConditionQuantity TEXT,
  ConditionQuantityUnit TEXT, CreatedByUser TEXT,
  PRIMARY KEY (ConditionRecord, ConditionValidityEndDate));
CREATE TABLE IF NOT EXISTS scale (
  ConditionRecord TEXT, ConditionScaleLine TEXT, ConditionScaleQuantity TEXT, ConditionScaleQuantityUnit TEXT,
  ConditionRateValue TEXT, ConditionRateValueUnit TEXT,
  PRIMARY KEY (ConditionRecord, ConditionScaleLine));
CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER);
`;

interface SeedPrice {
  org: string;
  plant: string;
  price: string;
  currency: string;
  /** Price unit (the price refers to this many PC). */
  unit: string;
  minQty?: string;
  /** Quantity scale: [from quantity, rate per price unit]. */
  scales?: Array<[string, string]>;
  /** Validity window (default 2026-01-01 – 9999-12-31). */
  from?: string;
  to?: string;
}

interface SeedRecord {
  record: string;
  supplier: string;
  material: string;
  group: string;
  text: string;
  supplierMaterial: string;
  prices: SeedPrice[];
}

/**
 * Invented demo data only – no real suppliers, materials or prices. Two purchasing organizations (1010 with plants
 * 1010/1020, 1710 with plants 1710/1720), quantity scales on some validities, one info record with prices in a
 * single org/plant only, and one future validity (price history).
 */
const SEED: SeedRecord[] = [
  {
    record: '5300000123',
    supplier: '17300001',
    material: 'RM-1000',
    group: 'METAL',
    text: 'Steel bracket 40 mm',
    supplierMaterial: 'LP-BR-40',
    prices: [
      {
        org: '1010',
        plant: '1010',
        price: '12.40',
        currency: 'EUR',
        unit: '100',
        minQty: '100.000',
        scales: [
          ['1', '12.40'],
          ['500', '12.00'],
          ['1000', '11.50'],
        ],
      },
      {
        org: '1710',
        plant: '1710',
        price: '13.20',
        currency: 'USD',
        unit: '100',
        minQty: '100.000',
        scales: [
          ['1', '13.20'],
          ['1000', '12.60'],
        ],
      },
      { org: '1710', plant: '1720', price: '13.50', currency: 'USD', unit: '100', minQty: '100.000' },
    ],
  },
  {
    record: '5300000124',
    supplier: '17300001',
    material: 'RM-1001',
    group: 'METAL',
    text: 'Steel bracket 60 mm',
    supplierMaterial: 'LP-BR-60',
    prices: [
      { org: '1010', plant: '1010', price: '15.90', currency: 'EUR', unit: '100', to: '2026-12-31' },
      { org: '1010', plant: '1020', price: '15.60', currency: 'EUR', unit: '100' },
    ],
  },
  {
    record: '5300000125',
    supplier: '17300002',
    material: 'RM-2000',
    group: 'PLASTIC',
    text: 'Lantern housing, black',
    supplierMaterial: 'HG-LH-01',
    prices: [
      {
        org: '1010',
        plant: '1010',
        price: '3.75',
        currency: 'EUR',
        unit: '1',
        scales: [
          ['1', '3.75'],
          ['200', '3.60'],
        ],
      },
    ],
  },
  {
    record: '5300000126',
    supplier: '17300003',
    material: 'RM-3000',
    group: 'ELEC',
    text: 'LED module warm white',
    supplierMaterial: 'WW-LED-3',
    prices: [
      { org: '1010', plant: '1010', price: '0.82', currency: 'USD', unit: '1' },
      { org: '1710', plant: '1710', price: '0.79', currency: 'USD', unit: '1' },
    ],
  },
  {
    record: '5300000127',
    supplier: '17300004',
    material: 'RM-1000',
    group: 'METAL',
    text: 'Steel bracket 40 mm, second source',
    supplierMaterial: 'CF-40',
    prices: [{ org: '1010', plant: '1010', price: '12.60', currency: 'EUR', unit: '100', minQty: '100.000' }],
  },
];

/** Later validities in the seed (start after the first one): record, org, plant, from, price. */
const SEED_LATER: Array<{ record: string; org: string; plant: string; from: string; price: string }> = [
  { record: '5300000124', org: '1010', plant: '1010', from: '2027-01-01', price: '16.40' },
];

function seed(db: Database.Database): void {
  const n = (db.prepare('SELECT COUNT(*) AS c FROM info_record').get() as { c: number }).c;
  if (n > 0) return;
  const ir = db.prepare(
    'INSERT INTO info_record VALUES (@PurchasingInfoRecord,@Supplier,@Material,@MaterialGroup,@PurchasingInfoRecordDesc,@SupplierMaterialNumber,@CreationDate,0)',
  );
  const op = db.prepare(
    'INSERT INTO org_plant VALUES (@PurchasingInfoRecord,@PurchasingInfoRecordCategory,@PurchasingOrganization,@Plant,@PurchasingGroup,@Currency,@NetPriceAmount,@MaterialPriceUnitQty,@PurchaseOrderPriceUnit,@MinimumPurchaseOrderQuantity,@StandardPurchaseOrderQuantity,@MaterialPlannedDeliveryDurn)',
  );
  const va = db.prepare(
    'INSERT INTO validity VALUES (@ConditionRecord,@ConditionValidityEndDate,@ConditionValidityStartDate,@PurchasingInfoRecord,@PurchasingOrganization,@Plant,@PurchasingInfoRecordCategory,@ConditionType,@ConditionRateValue,@ConditionRateValueUnit,@ConditionQuantity,@ConditionQuantityUnit,@CreatedByUser)',
  );
  const sc = db.prepare(
    'INSERT INTO scale VALUES (@ConditionRecord,@ConditionScaleLine,@ConditionScaleQuantity,@ConditionScaleQuantityUnit,@ConditionRateValue,@ConditionRateValueUnit)',
  );
  let cond = 100001;
  const validity = (
    r: SeedRecord,
    p: SeedPrice,
    from: string,
    to: string,
    price: string,
    scales: SeedPrice['scales'],
  ) => {
    const record = String(cond++).padStart(10, '0');
    va.run({
      ConditionRecord: record,
      ConditionValidityEndDate: to,
      ConditionValidityStartDate: from,
      PurchasingInfoRecord: r.record,
      PurchasingOrganization: p.org,
      Plant: p.plant,
      PurchasingInfoRecordCategory: '0',
      ConditionType: 'PB00',
      ConditionRateValue: Number(price).toFixed(9),
      ConditionRateValueUnit: p.currency,
      ConditionQuantity: p.unit,
      ConditionQuantityUnit: 'PC',
      CreatedByUser: 'SEED',
    });
    (scales ?? []).forEach(([qty, rate], i) =>
      sc.run({
        ConditionRecord: record,
        ConditionScaleLine: String(i + 1).padStart(4, '0'),
        ConditionScaleQuantity: Number(qty).toFixed(3),
        ConditionScaleQuantityUnit: 'PC',
        ConditionRateValue: Number(rate).toFixed(9),
        ConditionRateValueUnit: p.currency,
      }),
    );
  };
  const tx = db.transaction(() => {
    for (const r of SEED) {
      ir.run({
        PurchasingInfoRecord: r.record,
        Supplier: r.supplier,
        Material: r.material,
        MaterialGroup: r.group,
        PurchasingInfoRecordDesc: r.text,
        SupplierMaterialNumber: r.supplierMaterial,
        CreationDate: '2025-06-02',
      });
      for (const p of r.prices)
        op.run({
          PurchasingInfoRecord: r.record,
          PurchasingInfoRecordCategory: '0',
          PurchasingOrganization: p.org,
          Plant: p.plant,
          PurchasingGroup: p.org === '1010' ? '001' : '002',
          Currency: p.currency,
          NetPriceAmount: Number(p.price).toFixed(3),
          MaterialPriceUnitQty: p.unit,
          PurchaseOrderPriceUnit: 'PC',
          MinimumPurchaseOrderQuantity: p.minQty ?? '1.000',
          StandardPurchaseOrderQuantity: '1000.000',
          MaterialPlannedDeliveryDurn: '10',
        });
    }
    // The first validity of every 1010/1010 row keeps its historic condition number (0000100001 ff.).
    const ordered = [
      ...SEED.flatMap((r) => r.prices.filter((p) => p.org === '1010' && p.plant === '1010').map((p) => ({ r, p }))),
      ...SEED.flatMap((r) => r.prices.filter((p) => !(p.org === '1010' && p.plant === '1010')).map((p) => ({ r, p }))),
    ];
    for (const { r, p } of ordered) validity(r, p, p.from ?? '2026-01-01', p.to ?? '9999-12-31', p.price, p.scales);
    for (const l of SEED_LATER) {
      const r = SEED.find((x) => x.record === l.record)!;
      const p = r.prices.find((x) => x.org === l.org && x.plant === l.plant)!;
      validity(r, p, l.from, '9999-12-31', l.price, undefined);
    }
    db.prepare("INSERT INTO counters VALUES ('condition', ?)").run(cond);
  });
  tx();
}

export interface Filter {
  field: string;
  value: string | number;
}

export class GhostDb {
  readonly db: Database.Database;

  constructor(file: string) {
    this.db = new Database(file);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(SCHEMA);
    seed(this.db);
  }

  private columns(table: string): Set<string> {
    return new Set(
      (this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name),
    );
  }

  query(
    set: EntitySet,
    filters: Filter[],
    top?: number,
    skip = 0,
    orderBy?: string,
  ): { rows: Record<string, unknown>[]; count: number } {
    const { table, keys } = TABLES[set];
    const cols = this.columns(table);
    for (const f of filters)
      if (!cols.has(f.field)) throw new ODataError(400, `Property ${f.field} not found in ${set}`);
    const where = filters.length ? `WHERE ${filters.map((f) => `${f.field} = ?`).join(' AND ')}` : '';
    const params = filters.map((f) => f.value);
    const order =
      orderBy && cols.has(orderBy.split(' ')[0]!) ? orderBy.replace(/\s+(asc|desc)$/i, ' $1') : keys.join(', ');
    const count = (this.db.prepare(`SELECT COUNT(*) AS c FROM ${table} ${where}`).get(...params) as { c: number }).c;
    const limit =
      top !== undefined
        ? `LIMIT ${Math.max(0, Math.floor(top))} OFFSET ${Math.max(0, Math.floor(skip))}`
        : skip
          ? `LIMIT -1 OFFSET ${skip}`
          : '';
    const rows = this.db.prepare(`SELECT * FROM ${table} ${where} ORDER BY ${order} ${limit}`).all(...params) as Record<
      string,
      unknown
    >[];
    return { rows, count };
  }

  get(set: EntitySet, key: Record<string, string>): Record<string, unknown> | undefined {
    const { table, keys } = TABLES[set];
    if (keys.some((k) => key[k] === undefined) || Object.keys(key).length !== keys.length) {
      throw new ODataError(400, `Key of ${set} must be (${keys.join(', ')})`);
    }
    return this.db
      .prepare(`SELECT * FROM ${table} WHERE ${keys.map((k) => `${k} = ?`).join(' AND ')}`)
      .get(...keys.map((k) => key[k])) as Record<string, unknown> | undefined;
  }

  infoRecords(): InfoRecord[] {
    return this.db.prepare('SELECT * FROM info_record ORDER BY PurchasingInfoRecord').all() as InfoRecord[];
  }

  orgPlants(infoRecord?: string): OrgPlant[] {
    return (
      infoRecord
        ? this.db
            .prepare('SELECT * FROM org_plant WHERE PurchasingInfoRecord = ? ORDER BY PurchasingOrganization, Plant')
            .all(infoRecord)
        : this.db.prepare('SELECT * FROM org_plant ORDER BY PurchasingInfoRecord, PurchasingOrganization, Plant').all()
    ) as OrgPlant[];
  }

  orgPlant(infoRecord: string, purgOrg: string, plant: string): OrgPlant | undefined {
    return this.db
      .prepare('SELECT * FROM org_plant WHERE PurchasingInfoRecord = ? AND PurchasingOrganization = ? AND Plant = ?')
      .get(infoRecord, purgOrg, plant) as OrgPlant | undefined;
  }

  validities(infoRecord: string): Validity[] {
    return this.db
      .prepare('SELECT * FROM validity WHERE PurchasingInfoRecord = ? ORDER BY ConditionValidityStartDate')
      .all(infoRecord) as Validity[];
  }

  scales(conditionRecord: string): ScaleLine[] {
    return this.db
      .prepare('SELECT * FROM scale WHERE ConditionRecord = ? ORDER BY ConditionScaleLine')
      .all(conditionRecord) as ScaleLine[];
  }

  countValidities(): number {
    return (this.db.prepare('SELECT COUNT(*) AS c FROM validity').get() as { c: number }).c;
  }

  /**
   * Creates a new price validity (and its scale lines, deep insert). Overlapping open validities are delimited by the
   * *system* (end = start - 1 day), mirroring condition maintenance – the API itself cannot change an existing
   * validity end.
   */
  createValidity(
    v: Omit<Validity, 'ConditionRecord' | 'CreatedByUser'>,
    user: string,
    today = new Date().toISOString().slice(0, 10),
    scales: NewScaleLine[] = [],
  ): { validity: Validity; scales: ScaleLine[] } {
    const tx = this.db.transaction(() => {
      const counter = this.db.prepare("SELECT value FROM counters WHERE name = 'condition'").get() as { value: number };
      const record = String(counter.value).padStart(10, '0');
      this.db.prepare("UPDATE counters SET value = value + 1 WHERE name = 'condition'").run();
      const dayBefore = new Date(Date.parse(`${v.ConditionValidityStartDate}T00:00:00Z`) - 86_400_000)
        .toISOString()
        .slice(0, 10);
      const overlapping = this.db
        .prepare(
          `SELECT * FROM validity WHERE PurchasingInfoRecord = ? AND PurchasingOrganization = ? AND Plant = ? AND ConditionType = ?
           AND ConditionValidityStartDate < ? AND ConditionValidityEndDate >= ?`,
        )
        .all(
          v.PurchasingInfoRecord,
          v.PurchasingOrganization,
          v.Plant,
          v.ConditionType,
          v.ConditionValidityStartDate,
          v.ConditionValidityStartDate,
        ) as Validity[];
      for (const old of overlapping) {
        this.db
          .prepare(
            'UPDATE validity SET ConditionValidityEndDate = ? WHERE ConditionRecord = ? AND ConditionValidityEndDate = ?',
          )
          .run(dayBefore, old.ConditionRecord, old.ConditionValidityEndDate);
      }
      const row: Validity = { ...v, ConditionRecord: record, CreatedByUser: user };
      this.db
        .prepare(
          'INSERT INTO validity VALUES (@ConditionRecord,@ConditionValidityEndDate,@ConditionValidityStartDate,@PurchasingInfoRecord,@PurchasingOrganization,@Plant,@PurchasingInfoRecordCategory,@ConditionType,@ConditionRateValue,@ConditionRateValueUnit,@ConditionQuantity,@ConditionQuantityUnit,@CreatedByUser)',
        )
        .run(row);
      const lines: ScaleLine[] = scales.map((s, i) => ({
        ...s,
        ConditionRecord: record,
        ConditionScaleLine: String(i + 1).padStart(4, '0'),
      }));
      const ins = this.db.prepare(
        'INSERT INTO scale VALUES (@ConditionRecord,@ConditionScaleLine,@ConditionScaleQuantity,@ConditionScaleQuantityUnit,@ConditionRateValue,@ConditionRateValueUnit)',
      );
      for (const l of lines) ins.run(l);
      // keep the org/plant net price in sync for the "current" price, like the info record display does
      if (v.ConditionValidityStartDate <= today) {
        this.db
          .prepare(
            'UPDATE org_plant SET NetPriceAmount = ? WHERE PurchasingInfoRecord = ? AND PurchasingOrganization = ? AND Plant = ?',
          )
          .run(Number(v.ConditionRateValue).toFixed(3), v.PurchasingInfoRecord, v.PurchasingOrganization, v.Plant);
      }
      return { validity: row, scales: lines };
    });
    return tx();
  }

  close(): void {
    this.db.close();
  }
}

export class ODataError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code = 'GHOST_SAP/000',
  ) {
    super(message);
  }
}
