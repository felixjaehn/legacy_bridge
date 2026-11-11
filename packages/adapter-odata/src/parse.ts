/**
 * OData V2 / V4 $metadata → Bridge IR.
 * See .kiro/specs/odata-adapter/requirements.md.
 */
import { XMLParser } from 'fast-xml-parser';
import {
  guessSensitivity,
  inferField,
  BridgeIRSchema,
  sha256,
  type Field,
  type BridgeIR,
  type Operation,
  type TypeRef,
} from '@legacy-bridge/ir';

type Xml = Record<string, unknown>;

const ARRAYS = new Set([
  'Schema',
  'EntityType',
  'ComplexType',
  'Property',
  'NavigationProperty',
  'PropertyRef',
  'EntitySet',
  'FunctionImport',
  'ActionImport',
  'Parameter',
  'Action',
  'Function',
  'Annotation',
  'PropertyValue',
  'Association',
  'End',
  'EntityContainer',
]);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  isArray: (name) => ARRAYS.has(name),
  parseAttributeValue: false,
});

export interface ParseOptions {
  /** Short system id used as tool-name prefix, e.g. "inforecord". Derived from the service name if omitted. */
  systemId?: string;
  sourceFile?: string;
  /** Default page size for list operations. */
  pageSize?: number;
}

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : v === undefined ? [] : [v as T]);
const attr = (x: Xml | undefined, name: string): string | undefined => {
  const v = x?.[`@_${name}`];
  return v === undefined ? undefined : String(v);
};

export function snake(name: string): string {
  return name
    .replace(/^A_/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

/** "API_INFORECORD_PROCESS_SRV" → "inforecord_process"; "com.example.complaints" → "complaints". */
export function deriveSystemId(serviceName: string): string {
  const last = serviceName.split('.').pop() ?? serviceName;
  const id = snake(
    last
      .replace(/^API_/, '')
      .replace(/_SRV$/, '')
      .replace(/_\d{4}$/, ''),
  );
  return (/^[a-z]/.test(id) ? id : `s_${id}`).slice(0, 40);
}

// The heuristic is shared by every adapter, so it lives in @legacy-bridge/ir; re-exported for existing imports.
export { guessSensitivity };

interface Ctx {
  version: '2' | '4';
  complex: Map<string, Xml>;
  entities: Map<string, Xml>;
  /** Property node → the properties of its entity/complex type (to resolve sap:unit links). */
  siblings: WeakMap<Xml, Xml[]>;
}

const local = (qualified: string) =>
  qualified
    .replace(/^Collection\((.*)\)$/, '$1')
    .split('.')
    .pop()!;

function edmType(p: Xml, ctx: Ctx): { type: TypeRef; note?: string } {
  const t = attr(p, 'Type') ?? 'Edm.String';
  const collection = /^Collection\(/.test(t);
  const inner = t.replace(/^Collection\((.*)\)$/, '$1');
  const maxLength = Number(attr(p, 'MaxLength'));
  let r: { type: TypeRef; note?: string };
  switch (inner) {
    case 'Edm.String':
      r = { type: Number.isFinite(maxLength) && maxLength > 0 ? { kind: 'string', maxLength } : { kind: 'string' } };
      break;
    case 'Edm.Boolean':
      r = { type: { kind: 'boolean' } };
      break;
    case 'Edm.Byte':
      r = { type: { kind: 'integer', min: 0, max: 255 } };
      break;
    case 'Edm.SByte':
    case 'Edm.Int16':
    case 'Edm.Int32':
      r = { type: { kind: 'integer' } };
      break;
    case 'Edm.Int64':
      r = { type: { kind: 'string', format: 'decimal' }, note: '64-bit integer as string' };
      break;
    case 'Edm.Decimal': {
      const precision = attr(p, 'Precision');
      const scale = attr(p, 'Scale');
      r = {
        type: { kind: 'string', format: 'decimal' },
        note: `decimal as string${precision ? `, precision ${precision}` : ''}${scale ? `, scale ${scale}` : ''}`,
      };
      break;
    }
    case 'Edm.Single':
    case 'Edm.Double':
      r = { type: { kind: 'number' } };
      break;
    case 'Edm.Date':
      r = { type: { kind: 'string', format: 'date' } };
      break;
    case 'Edm.DateTime':
      r =
        attr(p, 'display-format') === 'Date'
          ? { type: { kind: 'string', format: 'date' } }
          : { type: { kind: 'string', format: 'datetime' } };
      break;
    case 'Edm.DateTimeOffset':
      r = { type: { kind: 'string', format: 'datetime' } };
      break;
    case 'Edm.Time':
    case 'Edm.TimeOfDay':
    case 'Edm.Duration':
      r = { type: { kind: 'string', format: 'time' } };
      break;
    case 'Edm.Guid':
      r = { type: { kind: 'string', format: 'guid' } };
      break;
    default: {
      const name = local(inner);
      if (ctx.complex.has(name) || ctx.entities.has(name)) r = { type: { kind: 'ref', name } };
      else r = { type: { kind: 'string' }, note: `unsupported type ${inner}` };
    }
  }
  return collection ? { type: { kind: 'array', items: r.type }, ...(r.note ? { note: r.note } : {}) } : r;
}

/** V4 `Org.OData.Measures.V1.ISOCurrency|Unit` annotation with a Path, inline on the property. */
function v4Measure(p: Xml): { term: 'currency' | 'unit'; path: string } | undefined {
  for (const a of arr<Xml>(p.Annotation)) {
    const term = attr(a, 'Term') ?? '';
    const path = attr(a, 'Path');
    if (!path) continue;
    if (term.endsWith('Measures.V1.ISOCurrency')) return { term: 'currency', path };
    if (term.endsWith('Measures.V1.Unit')) return { term: 'unit', path };
  }
  return undefined;
}

/** sap:unit (V2) or Measures (V4): which sibling holds the currency or unit of this value. */
function unitLink(p: Xml, ctx: Ctx): { currencyField?: string; unitField?: string } {
  const measure = v4Measure(p);
  if (measure) return measure.term === 'currency' ? { currencyField: measure.path } : { unitField: measure.path };
  const target = attr(p, 'unit');
  if (!target) return {};
  const t = (ctx.siblings.get(p) ?? []).find((x) => attr(x, 'Name') === target);
  const sem = t ? attr(t, 'semantics') : undefined;
  const category = inferField(
    target,
    t ? attr(t, 'label') : undefined,
    undefined,
    sem ? { sapSemantics: sem } : {},
  ).category;
  return category === 'currency' ? { currencyField: target } : { unitField: target };
}

const STRONG = new Set(['compensation', 'bank-account', 'credential', 'payment-card']);

function toField(p: Xml, ctx: Ctx, opts: { required?: boolean; key?: boolean } = {}): Field {
  const name = attr(p, 'Name')!;
  const label = attr(p, 'label');
  const sapSemantics = attr(p, 'semantics');
  const { type, note } = edmType(p, ctx);
  const inf = inferField(name, label, type, {
    ...(sapSemantics ? { sapSemantics } : {}),
    ...(opts.key ? { key: true } : {}),
  });
  const link = unitLink(p, ctx);
  let category = inf.category;
  let confidence = inf.confidence;
  // A value with a currency is an amount, with a unit a quantity – unless a stronger meaning was found (compensation).
  if ((link.currencyField || link.unitField) && !STRONG.has(category) && inf.sensitivity === 'internal') {
    category = link.currencyField ? 'amount' : 'quantity';
    confidence = Math.max(confidence, 0.9);
  }
  const semantics = { ...link, ...(sapSemantics ? { sapSemantics } : {}) };
  return {
    name,
    ...(label ? { title: label } : {}),
    ...(note ? { description: note } : {}),
    type,
    required: opts.required ?? false,
    key: opts.key ?? false,
    sensitivity: inf.sensitivity,
    category,
    ...(Object.keys(semantics).length ? { semantics } : {}),
    sensitivitySource: inf.source,
    confidence,
  };
}

function keysOf(et: Xml): string[] {
  return arr<Xml>((et.Key as Xml | undefined)?.PropertyRef).map((r) => attr(r, 'Name')!);
}

/** V4 capability annotations on an entity set, e.g. Capabilities.InsertRestrictions/Insertable=false. */
function v4Capability(set: Xml, term: string, prop: string): boolean {
  for (const a of arr<Xml>(set.Annotation)) {
    if (!attr(a, 'Term')?.endsWith(term)) continue;
    for (const pv of arr<Xml>((a.Record as Xml | undefined)?.PropertyValue)) {
      if (attr(pv, 'Property') === prop) return attr(pv, 'Bool') !== 'false';
    }
  }
  return true;
}

export function parseODataMetadata(xml: string, opts: ParseOptions = {}): BridgeIR {
  const doc = parser.parse(xml) as Xml;
  const edmx = doc.Edmx as Xml | undefined;
  const ds = edmx?.DataServices as Xml | undefined;
  if (!edmx || !ds) {
    throw new Error(
      'This is not an OData $metadata document (no edmx:Edmx / edmx:DataServices). Check the file or use the matching adapter.',
    );
  }
  const version: '2' | '4' = attr(edmx, 'Version') === '4.0' ? '4' : '2';
  const schemas = arr<Xml>(ds.Schema);
  const ctx: Ctx = { version, complex: new Map(), entities: new Map(), siblings: new WeakMap() };
  for (const s of schemas) {
    for (const c of arr<Xml>(s.ComplexType)) ctx.complex.set(attr(c, 'Name')!, c);
    for (const e of arr<Xml>(s.EntityType)) ctx.entities.set(attr(e, 'Name')!, e);
  }
  for (const t of [...ctx.complex.values(), ...ctx.entities.values()]) {
    const props = arr<Xml>(t.Property);
    for (const p of props) ctx.siblings.set(p, props);
  }
  const containerSchema = schemas.find((s) => arr(s.EntityContainer).length) ?? schemas[0];
  const container = arr<Xml>(containerSchema?.EntityContainer)[0] ?? {};
  const serviceName = attr(containerSchema, 'Namespace') ?? 'odata_service';
  const systemId = opts.systemId ?? deriveSystemId(serviceName);
  const pageSize = opts.pageSize ?? 50;

  const types: Record<string, TypeRef> = {};
  for (const [name, c] of ctx.complex)
    types[name] = { kind: 'object', fields: arr<Xml>(c.Property).map((p) => toField(p, ctx)) };
  for (const [name, e] of ctx.entities) {
    const keys = new Set(keysOf(e));
    types[name] = {
      kind: 'object',
      fields: arr<Xml>(e.Property).map((p) => toField(p, ctx, { key: keys.has(attr(p, 'Name')!) })),
    };
  }

  const ops: Operation[] = [];
  const used = new Set<string>();
  const toolName = (verb: string, object: string): string => {
    const base = `${systemId}_${verb}${object ? `_${snake(object)}` : ''}`.slice(0, 64).replace(/_+$/, '');
    let n = base;
    for (let i = 2; used.has(n); i++) n = `${base.slice(0, 60)}_${i}`;
    used.add(n);
    return n;
  };

  const functionImports = arr<Xml>(container.FunctionImport);
  const isPrimitive = (f: Field) => f.type.kind !== 'ref' && f.type.kind !== 'array' && f.type.kind !== 'object';

  for (const set of arr<Xml>(container.EntitySet)) {
    const setName = attr(set, 'Name')!;
    const typeName = local(attr(set, 'EntityType')!);
    const et = ctx.entities.get(typeName);
    if (!et) continue;
    const keys = keysOf(et);
    const props = arr<Xml>(et.Property);
    const label = attr(et, 'label') ?? setName;
    const fieldsAll = props.map((p) => toField(p, ctx, { key: keys.includes(attr(p, 'Name')!) }));
    const keyFields = keys.map((k) => ({ ...fieldsAll.find((f) => f.name === k)!, required: true, key: true }));

    const creatable =
      version === '2' ? attr(set, 'creatable') !== 'false' : v4Capability(set, 'InsertRestrictions', 'Insertable');
    const updatable =
      version === '2' ? attr(set, 'updatable') !== 'false' : v4Capability(set, 'UpdateRestrictions', 'Updatable');
    const deletable =
      version === '2' ? attr(set, 'deletable') !== 'false' : v4Capability(set, 'DeleteRestrictions', 'Deletable');
    const common = { protocol: 'odata', version, entitySet: setName, entityType: typeName, keys };

    ops.push({
      id: `${setName}.list`,
      toolName: toolName('list', setName),
      title: `List ${label}`,
      description: `Lists ${label} records from ${setName}. All filters are optional and combined with AND (equality).`,
      classification: 'read',
      classificationSource: 'inferred',
      input: fieldsAll
        .filter(isPrimitive)
        .slice(0, 20)
        .map((f) => ({ ...f, required: false, key: false })),
      output: { kind: 'array', items: { kind: 'ref', name: typeName } },
      paging: { style: 'offset', defaultPageSize: pageSize },
      supportsDryRun: false,
      binding: { ...common, kind: 'list', method: 'GET' },
    });
    ops.push({
      id: `${setName}.get`,
      toolName: toolName('get', setName),
      title: `Get ${label}`,
      description: `Reads one ${label} by its key (${keys.join(', ')}).`,
      classification: 'read',
      classificationSource: 'inferred',
      input: keyFields,
      output: { kind: 'ref', name: typeName },
      supportsDryRun: false,
      binding: { ...common, kind: 'get', method: 'GET' },
    });

    if (creatable) {
      const check = functionImports.find(
        (fi) =>
          attr(fi, 'HttpMethod') === 'GET' &&
          attr(fi, 'EntitySet') === setName &&
          /^Check/i.test(attr(fi, 'Name') ?? ''),
      );
      const nonCreatable = new Set(props.filter((p) => attr(p, 'creatable') === 'false').map((p) => attr(p, 'Name')!));
      ops.push({
        id: `${setName}.create`,
        toolName: toolName('create', setName),
        title: `Create ${label}`,
        description: `Creates a new ${label} in ${setName}.`,
        classification: 'write',
        classificationSource: 'inferred',
        input: props
          .filter((p) => !nonCreatable.has(attr(p, 'Name')!))
          .map((p) =>
            toField(p, ctx, { required: attr(p, 'Nullable') === 'false', key: keys.includes(attr(p, 'Name')!) }),
          ),
        output: { kind: 'ref', name: typeName },
        supportsDryRun: Boolean(check),
        binding: {
          ...common,
          kind: 'create',
          method: 'POST',
          ...(check ? { dryRunFunction: attr(check, 'Name') } : {}),
        },
      });
    }
    if (updatable) {
      const nonUpdatable = new Set(props.filter((p) => attr(p, 'updatable') === 'false').map((p) => attr(p, 'Name')!));
      ops.push({
        id: `${setName}.update`,
        toolName: toolName('update', setName),
        title: `Update ${label}`,
        description: `Changes fields of one ${label}. Only the fields you pass are changed.`,
        classification: 'write',
        classificationSource: 'inferred',
        input: [
          ...keyFields,
          ...props
            .filter((p) => !keys.includes(attr(p, 'Name')!) && !nonUpdatable.has(attr(p, 'Name')!))
            .map((p) => toField(p, ctx)),
        ],
        output: { kind: 'boolean' },
        supportsDryRun: false,
        binding: { ...common, kind: 'update', method: 'PATCH' },
      });
    }
    if (deletable) {
      ops.push({
        id: `${setName}.delete`,
        toolName: toolName('delete', setName),
        title: `Delete ${label}`,
        description: `Deletes one ${label}. Critical: cannot be undone in most systems.`,
        classification: 'critical',
        classificationSource: 'inferred',
        input: keyFields,
        output: { kind: 'boolean' },
        supportsDryRun: false,
        binding: { ...common, kind: 'delete', method: 'DELETE' },
      });
    }
  }

  // V2 function imports
  if (version === '2') {
    for (const fi of functionImports) {
      const name = attr(fi, 'Name')!;
      const method = (attr(fi, 'HttpMethod') ?? 'GET').toUpperCase();
      const ret = attr(fi, 'ReturnType');
      ops.push({
        id: `function.${name}`,
        toolName: toolName(snake(name), ''),
        title: attr(fi, 'label') ?? name,
        description: `Function import ${name} (HTTP ${method}).${method === 'GET' ? '' : ' Its effect is unknown until a human classifies it.'}`,
        classification: method === 'GET' ? 'read' : 'critical',
        classificationSource: method === 'GET' ? 'inferred' : 'unknown',
        input: arr<Xml>(fi.Parameter).map((p) => toField(p, ctx, { required: attr(p, 'Nullable') !== 'true' })),
        output: ret ? edmType({ '@_Type': ret }, ctx).type : { kind: 'boolean' },
        supportsDryRun: false,
        binding: { protocol: 'odata', version, kind: 'function', functionName: name, httpMethod: method },
      });
    }
  }

  // V4 actions and functions
  if (version === '4') {
    for (const s of schemas) {
      for (const [kindName, list] of [
        ['Action', arr<Xml>(s.Action)],
        ['Function', arr<Xml>(s.Function)],
      ] as const) {
        for (const a of list) {
          const name = attr(a, 'Name')!;
          const bound = attr(a, 'IsBound') === 'true';
          const params = arr<Xml>(a.Parameter);
          const input: Field[] = [];
          let boundSet: string | undefined;
          params.forEach((p, i) => {
            if (bound && i === 0) {
              const et = ctx.entities.get(local(attr(p, 'Type')!));
              if (et) {
                boundSet = arr<Xml>(container.EntitySet).find(
                  (es) => local(attr(es, 'EntityType')!) === local(attr(p, 'Type')!),
                )
                  ? attr(
                      arr<Xml>(container.EntitySet).find(
                        (es) => local(attr(es, 'EntityType')!) === local(attr(p, 'Type')!),
                      ),
                      'Name',
                    )
                  : undefined;
                const keys = keysOf(et);
                for (const k of keys) {
                  const kp = arr<Xml>(et.Property).find((x) => attr(x, 'Name') === k)!;
                  input.push(toField(kp, ctx, { required: true, key: true }));
                }
              }
              return;
            }
            input.push(toField(p, ctx, { required: attr(p, 'Nullable') === 'false' || kindName === 'Function' }));
          });
          const ret = (a.ReturnType as Xml | undefined) ?? undefined;
          const isFunction = kindName === 'Function';
          ops.push({
            id: `${kindName.toLowerCase()}.${name}`,
            toolName: toolName(snake(name), ''),
            title: name,
            description: `${kindName} ${name}${bound ? ` bound to ${boundSet ?? 'an entity'}` : ''}.${isFunction ? '' : ' Its effect is unknown until a human classifies it.'}`,
            classification: isFunction ? 'read' : 'critical',
            classificationSource: isFunction ? 'inferred' : 'unknown',
            input,
            output: ret ? edmType(ret, ctx).type : { kind: 'boolean' },
            supportsDryRun: false,
            binding: {
              protocol: 'odata',
              version,
              kind: isFunction ? 'function' : 'action',
              functionName: name,
              namespace: attr(s, 'Namespace'),
              bound,
              ...(boundSet ? { entitySet: boundSet } : {}),
              httpMethod: isFunction ? 'GET' : 'POST',
            },
          });
        }
      }
    }
  }

  return BridgeIRSchema.parse({
    irVersion: '1',
    system: {
      id: systemId,
      kind: 'odata',
      name: serviceName,
      description: `OData V${version} service ${serviceName}`,
      sourceHash: sha256(xml),
      ...(opts.sourceFile ? { sourceFile: opts.sourceFile } : {}),
    },
    types,
    operations: ops,
  });
}
