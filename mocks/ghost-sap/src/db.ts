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

export const TABLES = {
  A_PurchasingInfoRecord: { table: 'info_record', keys: ['PurchasingInfoRecord'] },
  A_PurgInfoRecdOrgPlantData: {
    table: 'org_plant',
    keys: ['PurchasingInfoRecord', 'PurchasingInfoRecordCategory', 'PurchasingOrganization', 'Plant'],
  },
  A_PurInfoRecdPrcgCndnValidity: { table: 'validity', keys: ['ConditionRecord', 'ConditionValidityEndDate'] },
} as const;
export type EntitySet = keyof typeof TABLES;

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
CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER);
`;

/** Invented demo data only – no real suppliers, materials or prices. */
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
  const rows: Array<[string, string, string, string, string, string, string, string, string]> = [
    // info record, supplier, material, group, text, supplier material, price, currency, price unit
    ['5300000123', '17300001', 'RM-1000', 'METAL', 'Steel bracket 40 mm', 'LP-BR-40', '12.40', 'EUR', '100'],
    ['5300000124', '17300001', 'RM-1001', 'METAL', 'Steel bracket 60 mm', 'LP-BR-60', '15.90', 'EUR', '100'],
    ['5300000125', '17300002', 'RM-2000', 'PLASTIC', 'Lantern housing, black', 'HG-LH-01', '3.75', 'EUR', '1'],
    ['5300000126', '17300003', 'RM-3000', 'ELEC', 'LED module warm white', 'WW-LED-3', '0.82', 'USD', '1'],
  ];
  let cond = 100001;
  const tx = db.transaction(() => {
    for (const [rec, sup, mat, grp, txt, smat, price, cur, unit] of rows) {
      ir.run({
        PurchasingInfoRecord: rec,
        Supplier: sup,
        Material: mat,
        MaterialGroup: grp,
        PurchasingInfoRecordDesc: txt,
        SupplierMaterialNumber: smat,
        CreationDate: '2025-06-02',
      });
      op.run({
        PurchasingInfoRecord: rec,
        PurchasingInfoRecordCategory: '0',
        PurchasingOrganization: '1010',
        Plant: '1010',
        PurchasingGroup: '001',
        Currency: cur,
        NetPriceAmount: Number(price).toFixed(3),
        MaterialPriceUnitQty: unit,
        PurchaseOrderPriceUnit: 'PC',
        MinimumPurchaseOrderQuantity: '100.000',
        StandardPurchaseOrderQuantity: '1000.000',
        MaterialPlannedDeliveryDurn: '10',
      });
      va.run({
        ConditionRecord: String(cond++).padStart(10, '0'),
        ConditionValidityEndDate: '9999-12-31',
        ConditionValidityStartDate: '2026-01-01',
        PurchasingInfoRecord: rec,
        PurchasingOrganization: '1010',
        Plant: '1010',
        PurchasingInfoRecordCategory: '0',
        ConditionType: 'PB00',
        ConditionRateValue: Number(price).toFixed(9),
        ConditionRateValueUnit: cur,
        ConditionQuantity: unit,
        ConditionQuantityUnit: 'PC',
        CreatedByUser: 'SEED',
      });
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

  countValidities(): number {
    return (this.db.prepare('SELECT COUNT(*) AS c FROM validity').get() as { c: number }).c;
  }

  /**
   * Creates a new price validity. Overlapping open validities are delimited by the *system* (end = start - 1 day),
   * mirroring condition maintenance – the API itself cannot change an existing validity end.
   */
  createValidity(
    v: Omit<Validity, 'ConditionRecord' | 'CreatedByUser'>,
    user: string,
    today = new Date().toISOString().slice(0, 10),
  ): Validity {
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
      // keep the org/plant net price in sync for the "current" price, like the info record display does
      if (v.ConditionValidityStartDate <= today) {
        this.db
          .prepare(
            'UPDATE org_plant SET NetPriceAmount = ? WHERE PurchasingInfoRecord = ? AND PurchasingOrganization = ? AND Plant = ?',
          )
          .run(Number(v.ConditionRateValue).toFixed(3), v.PurchasingInfoRecord, v.PurchasingOrganization, v.Plant);
      }
      return row;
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
