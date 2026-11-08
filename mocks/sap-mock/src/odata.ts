import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Hono, type Context } from 'hono';
import {
  SapMockDb,
  ODataError,
  TABLES,
  type EntitySet,
  type Filter,
  type NewScaleLine,
  type ScaleLine,
  type Validity,
} from './db.ts';
import { renderInfoRecord, renderIndex } from './ui.ts';

export const SERVICE = 'API_INFORECORD_PROCESS_SRV';
export const SERVICE_PATH = `/sap/opu/odata/sap/${SERVICE}`;
const METADATA_FILE = join(dirname(fileURLToPath(import.meta.url)), '../../../legacy/inforecord.edmx');

const TYPE_NAME: Record<EntitySet, string> = {
  A_PurchasingInfoRecord: 'A_PurchasingInfoRecordType',
  A_PurgInfoRecdOrgPlantData: 'A_PurgInfoRecdOrgPlantDataType',
  A_PurInfoRecdPrcgCndnValidity: 'A_PurInfoRecdPrcgCndnValidityType',
  A_PurInfoRecdPrcgCndnScale: 'A_PurInfoRecdPrcgCndnScaleType',
};
const SCALE_NAV = 'to_PurInfoRecdPrcgCndnScale';
const MAX_SCALE_LINES = 10;
const DATE_FIELDS = new Set(['CreationDate', 'ConditionValidityEndDate', 'ConditionValidityStartDate']);
const BOOL_FIELDS = new Set(['IsDeleted']);
const DECIMAL_SCALE: Record<string, number> = {
  ConditionRateValue: 9,
  NetPriceAmount: 3,
  MaterialPriceUnitQty: 0,
  MinimumPurchaseOrderQuantity: 3,
  StandardPurchaseOrderQuantity: 3,
  MaterialPlannedDeliveryDurn: 0,
  ConditionQuantity: 0,
  ConditionScaleQuantity: 3,
};

export interface SapMockOptions {
  dbFile: string;
  apiKey?: string;
  /** Override "today" (YYYY-MM-DD) for deterministic tests. */
  today?: string;
  metadataFile?: string;
}

const toV2Date = (d: string) => `/Date(${Date.parse(`${d}T00:00:00Z`)})/`;

function fromV2Date(v: unknown, field: string): string {
  const s = String(v ?? '');
  const m = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/.exec(s);
  if (m) return new Date(Number(m[1])).toISOString().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  throw new ODataError(400, `Property ${field} has an invalid date value "${s}"`, 'SAP_MOCK/011');
}

function serialize(set: EntitySet, row: Record<string, unknown>, base: string): Record<string, unknown> {
  const keys = TABLES[set].keys;
  const keyStr = keys
    .map((k) => {
      const v = String(row[k]);
      return keys.length === 1 ? `'${v}'` : DATE_FIELDS.has(k) ? `${k}=datetime'${v}T00:00:00'` : `${k}='${v}'`;
    })
    .join(',');
  const out: Record<string, unknown> = {
    __metadata: {
      id: `${base}/${set}(${keyStr})`,
      uri: `${base}/${set}(${keyStr})`,
      type: `${SERVICE}.${TYPE_NAME[set]}`,
    },
  };
  for (const [k, v] of Object.entries(row)) {
    if (DATE_FIELDS.has(k)) out[k] = v ? toV2Date(String(v)) : null;
    else if (BOOL_FIELDS.has(k)) out[k] = Boolean(v);
    else if (k in DECIMAL_SCALE) out[k] = v === null || v === '' ? v : Number(v).toFixed(DECIMAL_SCALE[k]!);
    else out[k] = v;
  }
  return out;
}

/** Parses one OData literal: 'text', datetime'2026-11-20T00:00:00', 13.10M, 42, true. */
export function parseLiteral(raw: string): string | number {
  const s = raw.trim();
  let m = /^'((?:[^']|'')*)'$/.exec(s);
  if (m) return m[1]!.replace(/''/g, "'");
  m = /^datetime(?:offset)?'(\d{4}-\d{2}-\d{2})[^']*'$/i.exec(s);
  if (m) return m[1]!;
  m = /^(-?\d+(?:\.\d+)?)[mMdDfFlL]?$/.exec(s);
  if (m) return m[1]!.includes('.') ? m[1]! : Number(m[1]);
  if (s === 'true' || s === 'false') return s === 'true' ? 1 : 0;
  throw new ODataError(400, `Invalid literal ${s}`, 'SAP_MOCK/010');
}

/** Supports `A eq 'x' and B eq 2` – enough for generated list tools. */
export function parseFilter(expr: string | undefined): Filter[] {
  if (!expr?.trim()) return [];
  return expr.split(/\s+and\s+/i).map((part) => {
    const m = /^\(?\s*([A-Za-z_][A-Za-z0-9_]*)\s+eq\s+(.+?)\s*\)?$/.exec(part.trim());
    if (!m) throw new ODataError(400, `Unsupported $filter "${part}". Use: Field eq 'value' [and …]`, 'SAP_MOCK/012');
    return { field: m[1]!, value: parseLiteral(m[2]!) };
  });
}

function parseKey(set: EntitySet, raw: string): Record<string, string> {
  const keys = TABLES[set].keys as readonly string[];
  if (!raw.includes('=')) return { [keys[0]!]: String(parseLiteral(raw)) };
  const out: Record<string, string> = {};
  for (const part of raw.match(/[A-Za-z_]+=(?:datetime)?'(?:[^']|'')*'|[A-Za-z_]+=[^,]+/g) ?? []) {
    const i = part.indexOf('=');
    out[part.slice(0, i)] = String(parseLiteral(part.slice(i + 1)));
  }
  return out;
}

export function createSapMock(o: SapMockOptions) {
  const db = new SapMockDb(o.dbFile);
  const metadata = readFileSync(o.metadataFile ?? METADATA_FILE, 'utf8');
  const sessions = new Map<string, string>(); // session id → csrf token
  const today = () => o.today ?? new Date().toISOString().slice(0, 10);
  const app = new Hono();

  const error = (c: Context, e: unknown) => {
    const err = e instanceof ODataError ? e : new ODataError(500, (e as Error).message, 'SAP_MOCK/500');
    return c.json({ error: { code: err.code, message: { lang: 'en', value: err.message } } }, err.status as 400);
  };

  /** Business checks shared by the dry-run function and the real create. */
  const check = (v: Omit<Validity, 'ConditionRecord' | 'CreatedByUser'>) => {
    const op = db.orgPlant(v.PurchasingInfoRecord, v.PurchasingOrganization, v.Plant);
    if (!op)
      throw new ODataError(
        400,
        `Info record ${v.PurchasingInfoRecord} does not exist for purchasing organization ${v.PurchasingOrganization} / plant ${v.Plant}`,
        'SAP_MOCK/101',
      );
    if (v.ConditionType !== 'PB00')
      throw new ODataError(
        400,
        `Condition type ${v.ConditionType} is not allowed; use PB00 (gross price)`,
        'SAP_MOCK/102',
      );
    if (v.ConditionValidityStartDate < today())
      throw new ODataError(400, `Valid-from date ${v.ConditionValidityStartDate} is in the past`, 'SAP_MOCK/103');
    if (v.ConditionValidityEndDate <= v.ConditionValidityStartDate)
      throw new ODataError(400, 'Valid-to date must be after valid-from date', 'SAP_MOCK/104');
    if (v.ConditionRateValueUnit !== op.Currency)
      throw new ODataError(
        400,
        `Currency ${v.ConditionRateValueUnit} differs from info record currency ${op.Currency}`,
        'SAP_MOCK/105',
      );
    if (!(Number(v.ConditionRateValue) > 0))
      throw new ODataError(400, 'Amount must be greater than zero', 'SAP_MOCK/106');
    return op;
  };

  const normalizeValidity = (body: Record<string, unknown>): Omit<Validity, 'ConditionRecord' | 'CreatedByUser'> => {
    const req = (f: string) => {
      const v = body[f];
      if (v === undefined || v === null || v === '')
        throw new ODataError(400, `Property ${f} is mandatory`, 'SAP_MOCK/020');
      return v;
    };
    return {
      PurchasingInfoRecord: String(req('PurchasingInfoRecord')),
      PurchasingOrganization: String(req('PurchasingOrganization')),
      Plant: String(req('Plant')),
      PurchasingInfoRecordCategory: String(body.PurchasingInfoRecordCategory ?? '0'),
      ConditionType: String(req('ConditionType')),
      ConditionValidityStartDate: fromV2Date(req('ConditionValidityStartDate'), 'ConditionValidityStartDate'),
      ConditionValidityEndDate: body.ConditionValidityEndDate
        ? fromV2Date(body.ConditionValidityEndDate, 'ConditionValidityEndDate')
        : '9999-12-31',
      ConditionRateValue: String(req('ConditionRateValue')),
      ConditionRateValueUnit: String(req('ConditionRateValueUnit')),
      ConditionQuantity: String(body.ConditionQuantity ?? '1'),
      ConditionQuantityUnit: String(body.ConditionQuantityUnit ?? 'PC'),
    };
  };

  /** Scale lines of a deep insert (`to_PurInfoRecdPrcgCndnScale` as array or `{ results: [...] }`), checked. */
  const normalizeScales = (
    body: Record<string, unknown>,
    v: Omit<Validity, 'ConditionRecord' | 'CreatedByUser'>,
  ): NewScaleLine[] => {
    const raw = body[SCALE_NAV];
    if (raw === undefined || raw === null) return [];
    const rows = Array.isArray(raw) ? raw : (raw as { results?: unknown }).results;
    if (!Array.isArray(rows)) throw new ODataError(400, `${SCALE_NAV} must be a list of scale lines`, 'SAP_MOCK/110');
    if (rows.length > MAX_SCALE_LINES)
      throw new ODataError(400, `At most ${MAX_SCALE_LINES} scale lines are allowed`, 'SAP_MOCK/111');
    let last = 0;
    return rows.map((r, i) => {
      const row = (r ?? {}) as Record<string, unknown>;
      const qty = Number(row.ConditionScaleQuantity);
      const rate = Number(row.ConditionRateValue);
      const unit = String(row.ConditionScaleQuantityUnit ?? v.ConditionQuantityUnit);
      const currency = String(row.ConditionRateValueUnit ?? v.ConditionRateValueUnit);
      if (!(qty > 0) || !(rate > 0))
        throw new ODataError(400, `Scale line ${i + 1}: quantity and amount must be greater than zero`, 'SAP_MOCK/112');
      if (qty <= last)
        throw new ODataError(400, `Scale line ${i + 1}: scale quantities must be ascending`, 'SAP_MOCK/113');
      if (unit !== v.ConditionQuantityUnit || currency !== v.ConditionRateValueUnit)
        throw new ODataError(
          400,
          `Scale line ${i + 1}: unit and currency must be ${v.ConditionQuantityUnit} and ${v.ConditionRateValueUnit} like the condition`,
          'SAP_MOCK/114',
        );
      last = qty;
      return {
        ConditionScaleQuantity: qty.toFixed(3),
        ConditionScaleQuantityUnit: unit,
        ConditionRateValue: rate.toFixed(9),
        ConditionRateValueUnit: currency,
      };
    });
  };

  // API key like the sandbox (only for the OData service, not for the retro UI)
  app.use(`${SERVICE_PATH}/*`, async (c, next) => {
    if (o.apiKey && c.req.header('apikey') !== o.apiKey) {
      return c.json(
        { error: { code: 'SAP_MOCK/401', message: { lang: 'en', value: 'Missing or invalid APIKey header' } } },
        401,
      );
    }
    await next();
  });

  // CSRF: "x-csrf-token: Fetch" on any GET issues a token bound to a session cookie
  app.use(`${SERVICE_PATH}/*`, async (c, next) => {
    if (c.req.method === 'GET' && c.req.header('x-csrf-token')?.toLowerCase() === 'fetch') {
      const sid = randomBytes(12).toString('hex');
      const token = randomBytes(18).toString('base64url');
      sessions.set(sid, token);
      c.header('x-csrf-token', token);
      c.header('set-cookie', `SAP_SESSIONID_MOCK=${sid}; Path=/; HttpOnly; SameSite=Strict`);
    }
    if (!['GET', 'HEAD'].includes(c.req.method)) {
      const sid = /SAP_SESSIONID_MOCK=([0-9a-f]+)/.exec(c.req.header('cookie') ?? '')?.[1];
      const token = c.req.header('x-csrf-token');
      if (!sid || !token || sessions.get(sid) !== token) {
        c.header('x-csrf-token', 'Required');
        return c.json(
          { error: { code: 'SAP_MOCK/403', message: { lang: 'en', value: 'CSRF token validation failed' } } },
          403,
        );
      }
    }
    await next();
  });

  app.get(SERVICE_PATH, (c) => c.json({ d: { EntitySets: Object.keys(TABLES) } }));
  app.get(`${SERVICE_PATH}/`, (c) => c.json({ d: { EntitySets: Object.keys(TABLES) } }));
  app.get(`${SERVICE_PATH}/$metadata`, (c) => c.body(metadata, 200, { 'content-type': 'application/xml' }));

  app.get(`${SERVICE_PATH}/CheckPriceConditionValidity`, (c) => {
    try {
      const q = (k: string) => {
        const v = c.req.query(k);
        if (v === undefined) throw new ODataError(400, `Parameter ${k} is mandatory`, 'SAP_MOCK/021');
        return String(parseLiteral(v));
      };
      const opt = (k: string) => {
        const v = c.req.query(k);
        return v === undefined || v === '' ? undefined : String(parseLiteral(v));
      };
      const infoRecord = q('PurchasingInfoRecord');
      // Without organization and plant the first org/plant row of the info record is checked (older callers).
      const first = db.orgPlants(infoRecord)[0];
      const v = {
        PurchasingInfoRecord: infoRecord,
        PurchasingOrganization: opt('PurchasingOrganization') ?? first?.PurchasingOrganization ?? '',
        Plant: opt('Plant') ?? first?.Plant ?? '',
        PurchasingInfoRecordCategory: '0',
        ConditionType: 'PB00',
        ConditionValidityStartDate: q('ConditionValidityStartDate'),
        ConditionValidityEndDate: '9999-12-31',
        ConditionRateValue: q('ConditionRateValue'),
        ConditionRateValueUnit: q('ConditionRateValueUnit'),
        ConditionQuantity: '1',
        ConditionQuantityUnit: 'PC',
      };
      check(v);
      return c.json({
        d: serialize(
          'A_PurInfoRecdPrcgCndnValidity',
          { ...v, ConditionRecord: '', CreatedByUser: '' },
          new URL(c.req.url).origin + SERVICE_PATH,
        ),
      });
    } catch (e) {
      return error(c, e);
    }
  });

  const isSet = (s: string): s is EntitySet => s in TABLES;

  app.get(`${SERVICE_PATH}/:path{.+}`, (c) => {
    try {
      const path = decodeURIComponent(c.req.param('path'));
      const m = /^([A-Za-z_]+)(?:\((.*)\))?$/.exec(path);
      if (!m || !isSet(m[1]!)) throw new ODataError(404, `Resource ${path} not found`, 'SAP_MOCK/404');
      const set = m[1] as EntitySet;
      const base = new URL(c.req.url).origin + SERVICE_PATH;
      if (m[2] !== undefined) {
        const row = db.get(set, parseKey(set, m[2]));
        if (!row) throw new ODataError(404, `Resource ${path} not found`, 'SAP_MOCK/404');
        return c.json({ d: serialize(set, row, base) });
      }
      const top = c.req.query('$top');
      const skip = c.req.query('$skip');
      const { rows, count } = db.query(
        set,
        parseFilter(c.req.query('$filter')),
        top ? Number(top) : undefined,
        skip ? Number(skip) : 0,
        c.req.query('$orderby'),
      );
      const d: Record<string, unknown> = { results: rows.map((r) => serialize(set, r, base)) };
      if (c.req.query('$inlinecount') === 'allpages') d.__count = String(count);
      return c.json({ d });
    } catch (e) {
      return error(c, e);
    }
  });

  app.post(`${SERVICE_PATH}/A_PurInfoRecdPrcgCndnValidity`, async (c) => {
    try {
      const body = (await c.req.json()) as Record<string, unknown>;
      const v = normalizeValidity(body);
      check(v);
      const scales = normalizeScales(body, v);
      const created = db.createValidity(v, c.req.header('x-mock-user') ?? 'BRIDGE_TECH', today(), scales);
      const base = new URL(c.req.url).origin + SERVICE_PATH;
      const entity = serialize(
        'A_PurInfoRecdPrcgCndnValidity',
        created.validity as unknown as Record<string, unknown>,
        base,
      );
      // Deep insert answer: the created scale lines inline under the navigation property.
      entity[SCALE_NAV] = {
        results: created.scales.map((l: ScaleLine) =>
          serialize('A_PurInfoRecdPrcgCndnScale', l as unknown as Record<string, unknown>, base),
        ),
      };
      c.header('location', (entity.__metadata as { uri: string }).uri);
      return c.json({ d: entity }, 201);
    } catch (e) {
      return error(c, e);
    }
  });

  // Everything else that writes is not offered by this API (validity end cannot be changed, nothing is deleted).
  app.on(['POST', 'PUT', 'PATCH', 'MERGE', 'DELETE'], `${SERVICE_PATH}/:path{.+}`, (c) =>
    c.json(
      {
        error: {
          code: 'SAP_MOCK/405',
          message: { lang: 'en', value: `${c.req.method} is not supported on this resource` },
        },
      },
      405,
    ),
  );

  app.get('/', (c) => c.redirect('/ui'));
  // Browsers ask for a favicon on every page; answer "no icon" instead of a 404 in the console.
  app.get('/favicon.ico', (c) => c.body(null, 204));
  app.get('/ui', (c) => c.html(renderIndex(db)));
  app.get('/ui/inforecord/:id', (c) => {
    const html = renderInfoRecord(db, c.req.param('id'));
    return html ? c.html(html) : c.html('<p>Info record not found</p>', 404);
  });

  return { app, db };
}
