/**
 * WSDL 1.1 (SOAP 1.1, document/literal) with embedded XSD → Bridge IR.
 * See .kiro/specs/wsdl-adapter/requirements.md (Requirement 1).
 */
import { XMLParser } from 'fast-xml-parser';
import {
  inferredSemantics,
  BridgeIRSchema,
  sha256,
  type Classification,
  type Field,
  type BridgeIR,
  type Operation,
  type Sensitivity,
  type TypeRef,
  SENSITIVITIES,
} from '@legacy-bridge/ir';

export const XSD_NS = 'http://www.w3.org/2001/XMLSchema';
export const WSDL_NS = 'http://schemas.xmlsoap.org/wsdl/';
export const SOAP11_BINDING_NS = 'http://schemas.xmlsoap.org/wsdl/soap/';
export const SOAP12_BINDING_NS = 'http://schemas.xmlsoap.org/wsdl/soap12/';

/** Normalised XML node: element keys are local names (SOAP binding elements keep a `soap:`/`soap12:` prefix). */
interface Node {
  [key: string]: unknown;
  '#ns': Record<string, string>;
}

const ARRAYS = new Set([
  'schema',
  'element',
  'complexType',
  'simpleType',
  'enumeration',
  'message',
  'part',
  'portType',
  'operation',
  'binding',
  'service',
  'port',
  'fault',
  'import',
  'attribute',
  'sequence',
  'all',
  'choice',
  'pattern',
]);

const rawParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: false,
  parseTagValue: false,
  parseAttributeValue: false,
  isArray: (name) => ARRAYS.has(name.split(':').pop()!),
});

const FORBIDDEN_NAMES = new Set(['__proto__', 'constructor', 'prototype']);

/** Resolves namespace prefixes while walking down, so every QName attribute can be resolved later. */
function normalise(raw: unknown, inherited: Record<string, string>): unknown {
  if (Array.isArray(raw)) return raw.map((x) => normalise(x, inherited));
  if (!raw || typeof raw !== 'object') return raw;
  const r = raw as Record<string, unknown>;
  const ns = { ...inherited };
  for (const [k, v] of Object.entries(r)) {
    if (k === '@_xmlns') ns[''] = String(v);
    else if (k.startsWith('@_xmlns:')) ns[k.slice(8)] = String(v);
  }
  const out: Node = Object.create(null) as Node;
  Object.defineProperty(out, '#ns', { value: ns, enumerable: false });
  for (const [k, v] of Object.entries(r)) {
    if (k.startsWith('@_')) {
      if (!k.startsWith('@_xmlns')) out[`@_${k.slice(2).split(':').pop()}`] = v;
      continue;
    }
    if (k === '#text') {
      out[k] = v;
      continue;
    }
    const [prefix, local] = k.includes(':') ? [k.split(':')[0]!, k.split(':')[1]!] : ['', k];
    const uri = ns[prefix];
    const key = uri === SOAP11_BINDING_NS ? `soap:${local}` : uri === SOAP12_BINDING_NS ? `soap12:${local}` : local;
    out[key] = normalise(v, ns);
  }
  return out;
}

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : v === undefined || v === '' ? [] : [v as T]);
const attr = (n: Node | undefined, name: string): string | undefined => {
  const v = n?.[`@_${name}`];
  return v === undefined ? undefined : String(v);
};
const nsOf = (n: Node | undefined): Record<string, string> => n?.['#ns'] ?? {};
const text = (v: unknown): string => {
  const first = Array.isArray(v) ? v[0] : v;
  if (typeof first === 'string') return first;
  if (first && typeof first === 'object' && typeof (first as Node)['#text'] === 'string')
    return (first as Node)['#text'] as string;
  return '';
};
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

interface QName {
  ns: string;
  local: string;
}

function qname(value: string, scope: Node): QName {
  const [prefix, local] = value.includes(':') ? [value.split(':')[0]!, value.split(':')[1]!] : ['', value];
  const ns = nsOf(scope)[prefix];
  if (ns === undefined && prefix)
    throw new Error(
      `The WSDL uses the prefix "${prefix}" in "${value}" without declaring it (xmlns:${prefix}). Fix the description and run bridge generate again.`,
    );
  return { ns: ns ?? '', local };
}

export interface ParseOptions {
  /** Short system id (directory name and tool-name prefix), e.g. "parcel-tracking". Derived from the WSDL name if omitted. */
  systemId?: string;
  sourceFile?: string;
}

export function snake(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

/** "ParcelTracking" → "parcel_tracking"; "TrackingService" → "tracking". */
export function deriveSystemId(name: string): string {
  const id = snake(name.replace(/(Service|Soap|Port|WS)$/i, '')) || 'soap_service';
  return (/^[a-z]/.test(id) ? id : `s_${id}`).slice(0, 40);
}

const READ_VERBS = new Set(
  'get list track find search read query lookup fetch show describe count check validate retrieve inquire browse'.split(
    ' ',
  ),
);
const WRITE_VERBS = new Set(
  'create update change set add request submit register book assign send post save modify reroute schedule'.split(' '),
);
const CRITICAL_VERBS = new Set('delete remove cancel purge reverse void terminate destroy'.split(' '));

/** Classification from the operation name only; anything not recognised is critical until a human classifies it. */
export function classify(opName: string): { classification: Classification; source: 'inferred' | 'unknown' } {
  const verb = snake(opName).split('_')[0] ?? '';
  if (READ_VERBS.has(verb)) return { classification: 'read', source: 'inferred' };
  if (WRITE_VERBS.has(verb)) return { classification: 'write', source: 'inferred' };
  if (CRITICAL_VERBS.has(verb)) return { classification: 'critical', source: 'inferred' };
  return { classification: 'critical', source: 'unknown' };
}

interface Constraint {
  enumeration?: string[];
  pattern?: string;
}

interface Resolved {
  type: TypeRef;
  notes: string[];
  constraint?: Constraint;
}

interface SchemaInfo {
  node: Node;
  tns: string;
  qualified: boolean;
}

class Xsd {
  readonly complex = new Map<string, { node: Node; schema: SchemaInfo }>();
  readonly simple = new Map<string, { node: Node; schema: SchemaInfo }>();
  readonly elements = new Map<string, { node: Node; schema: SchemaInfo }>();
  readonly types: Record<string, TypeRef> = {};
  private readonly building = new Set<string>();

  constructor(schemas: SchemaInfo[]) {
    const key = (ns: string, local: string) => `{${ns}}${local}`;
    for (const s of schemas) {
      for (const c of arr<Node>(s.node.complexType))
        this.complex.set(key(s.tns, attr(c, 'name')!), { node: c, schema: s });
      for (const c of arr<Node>(s.node.simpleType))
        this.simple.set(key(s.tns, attr(c, 'name')!), { node: c, schema: s });
      for (const e of arr<Node>(s.node.element))
        this.elements.set(key(s.tns, attr(e, 'name')!), { node: e, schema: s });
    }
  }

  element(q: QName): { node: Node; schema: SchemaInfo } {
    const e = this.elements.get(`{${q.ns}}${q.local}`);
    if (!e)
      throw new Error(
        `The WSDL refers to element ${q.local} (${q.ns}) but its schema does not define it. Embed the XSD in wsdl:types; external imports are not supported.`,
      );
    return e;
  }

  /** Named complex types become IR types (refs), so recursive schemas stay finite. */
  private named(q: QName): TypeRef | undefined {
    const c = this.complex.get(`{${q.ns}}${q.local}`);
    if (!c) return undefined;
    const name = q.local;
    if (!this.types[name] && !this.building.has(name)) {
      this.building.add(name);
      this.types[name] = { kind: 'object', fields: this.complexFields(c.node, c.schema) };
      this.building.delete(name);
    }
    return { kind: 'ref', name };
  }

  private builtin(local: string): Resolved {
    const s = (t: TypeRef, ...notes: string[]): Resolved => ({ type: t, notes });
    switch (local) {
      case 'boolean':
        return s({ kind: 'boolean' });
      case 'int':
        return s({ kind: 'integer', min: -2147483648, max: 2147483647 });
      case 'short':
        return s({ kind: 'integer', min: -32768, max: 32767 });
      case 'byte':
        return s({ kind: 'integer', min: -128, max: 127 });
      case 'unsignedInt':
        return s({ kind: 'integer', min: 0, max: 4294967295 });
      case 'unsignedShort':
        return s({ kind: 'integer', min: 0, max: 65535 });
      case 'unsignedByte':
        return s({ kind: 'integer', min: 0, max: 255 });
      case 'long':
      case 'integer':
      case 'nonNegativeInteger':
      case 'positiveInteger':
      case 'nonPositiveInteger':
      case 'negativeInteger':
      case 'unsignedLong':
        return s({ kind: 'string', format: 'decimal' }, `xs:${local} as string`);
      case 'decimal':
        return s({ kind: 'string', format: 'decimal' }, 'decimal as string');
      case 'float':
      case 'double':
        return s({ kind: 'number' });
      case 'date':
        return s({ kind: 'string', format: 'date' });
      case 'dateTime':
        return s({ kind: 'string', format: 'datetime' });
      case 'time':
        return s({ kind: 'string', format: 'time' });
      case 'string':
      case 'normalizedString':
      case 'token':
      case 'anyURI':
      case 'NMTOKEN':
      case 'Name':
      case 'NCName':
      case 'ID':
      case 'IDREF':
      case 'language':
        return s({ kind: 'string' });
      default:
        return s({ kind: 'string' }, `xs:${local} as string`);
    }
  }

  private simpleType(st: Node): Resolved {
    const restriction = arr<Node>(st.restriction)[0];
    if (!restriction) return { type: { kind: 'string' }, notes: ['list or union type as string'] };
    const base = attr(restriction, 'base');
    const inner = base
      ? this.typeByName(qname(base, restriction))
      : arr<Node>(restriction.simpleType)[0]
        ? this.simpleType(arr<Node>(restriction.simpleType)[0]!)
        : { type: { kind: 'string' } as TypeRef, notes: [] };
    const type = { ...inner.type } as TypeRef;
    const notes = [...inner.notes];
    const constraint: Constraint = { ...(inner.constraint ?? {}) };
    const facet = (name: string) => attr(arr<Node>(restriction[name])[0], 'value');
    const enumeration = arr<Node>(restriction.enumeration).map((e) => attr(e, 'value')!);
    if (enumeration.length) {
      constraint.enumeration = enumeration;
      notes.push(`one of: ${enumeration.join(', ')}`);
    }
    const pattern = facet('pattern');
    if (pattern) {
      constraint.pattern = pattern;
      notes.push(`pattern ${pattern}`);
    }
    if (type.kind === 'string') {
      const max = Number(facet('maxLength') ?? facet('length'));
      if (Number.isInteger(max) && max > 0) type.maxLength = max;
      const digits = [facet('totalDigits'), facet('fractionDigits')];
      if (digits[0] || digits[1])
        notes.push(
          `${digits[0] ? `${digits[0]} digits` : ''}${digits[0] && digits[1] ? ', ' : ''}${digits[1] ? `${digits[1]} after the point` : ''}`,
        );
    }
    if (type.kind === 'integer') {
      const min =
        facet('minInclusive') ?? (facet('minExclusive') ? String(Number(facet('minExclusive')) + 1) : undefined);
      const max =
        facet('maxInclusive') ?? (facet('maxExclusive') ? String(Number(facet('maxExclusive')) - 1) : undefined);
      if (min !== undefined && Number.isFinite(Number(min))) type.min = Number(min);
      if (max !== undefined && Number.isFinite(Number(max))) type.max = Number(max);
    }
    return { type, notes, ...(Object.keys(constraint).length ? { constraint } : {}) };
  }

  typeByName(q: QName): Resolved {
    if (q.ns === XSD_NS) return this.builtin(q.local);
    const named = this.named(q);
    if (named) return { type: named, notes: [] };
    const st = this.simple.get(`{${q.ns}}${q.local}`);
    if (st) {
      const r = this.simpleType(st.node);
      const doc = oneLine(text((arr<Node>(st.node.annotation)[0] as Node | undefined)?.documentation));
      return doc ? { ...r, notes: [doc, ...r.notes] } : r;
    }
    return { type: { kind: 'string' }, notes: [`unsupported type ${q.local} as string`] };
  }

  /** Type of an element declaration (type attribute, inline type or ref). */
  elementType(e: Node, schema: SchemaInfo): Resolved {
    const t = attr(e, 'type');
    if (t) return this.typeByName(qname(t, e));
    const ct = arr<Node>(e.complexType)[0];
    if (ct) return { type: { kind: 'object', fields: this.complexFields(ct, schema) }, notes: [] };
    const st = arr<Node>(e.simpleType)[0];
    if (st) return this.simpleType(st);
    return { type: { kind: 'string' }, notes: ['untyped element (xs:anyType) as string'] };
  }

  /** Particles in document order (fast-xml-parser groups repeated tags, so interleaved groups keep tag order). */
  private particles(group: Node, schema: SchemaInfo, optional: boolean): Field[] {
    const out: Field[] = [];
    for (const key of Object.keys(group)) {
      if (key === 'element') for (const e of arr<Node>(group.element)) out.push(this.field(e, schema, optional));
      else if (key === 'sequence' || key === 'all' || key === 'choice')
        for (const g of arr<Node>(group[key])) out.push(...this.particles(g, schema, optional || key === 'choice'));
    }
    return out;
  }

  complexFields(ct: Node, schema: SchemaInfo): Field[] {
    const content = arr<Node>(ct.complexContent)[0];
    const ext = content ? (arr<Node>(content.extension)[0] ?? arr<Node>(content.restriction)[0]) : undefined;
    if (ext) {
      const base = attr(ext, 'base');
      let inherited: Field[] = [];
      if (base) {
        const b = this.typeByName(qname(base, ext)).type;
        const bt = b.kind === 'ref' ? this.types[b.name] : b;
        if (bt?.kind === 'object' && arr<Node>(content!.extension).length) inherited = bt.fields;
      }
      return [...inherited, ...this.particles(ext, schema, false)];
    }
    return this.particles(ct, schema, false);
  }

  field(e: Node, schema: SchemaInfo, optional: boolean): Field {
    const ref = attr(e, 'ref');
    const decl = ref ? this.element(qname(ref, e)) : { node: e, schema };
    const name = attr(decl.node, 'name');
    if (!name)
      throw new Error(
        'The schema contains an element without a name. Fix the description and run bridge generate again.',
      );
    if (FORBIDDEN_NAMES.has(name))
      throw new Error(`The element name "${name}" is not allowed. Rename it in the description.`);
    const r = this.elementType(decl.node, decl.schema);
    const annotation = arr<Node>(e.annotation)[0] ?? arr<Node>(decl.node.annotation)[0];
    const doc = oneLine(text(annotation?.documentation));
    const appinfo = annotation?.appinfo as Node | undefined;
    const declared = oneLine(text(appinfo?.sensitivity)) as Sensitivity;
    const inferred = inferredSemantics(name, doc, r.type);
    // xs:appinfo/sensitivity is declared by the description author and wins over the inference.
    const semantics = (SENSITIVITIES as readonly string[]).includes(declared)
      ? { ...inferred, sensitivity: declared, sensitivitySource: 'declared' as const }
      : inferred;
    const maxOccurs = attr(e, 'maxOccurs') ?? '1';
    const minOccurs = Number(attr(e, 'minOccurs') ?? '1');
    const many = maxOccurs === 'unbounded' || Number(maxOccurs) > 1;
    const type: TypeRef = many
      ? { kind: 'array', items: r.type, ...(maxOccurs !== 'unbounded' ? { maxItems: Number(maxOccurs) } : {}) }
      : r.type;
    const description = [doc, ...r.notes].filter(Boolean).join('; ');
    const f: Field & { constraint?: Constraint } = {
      name,
      ...(description ? { description } : {}),
      type,
      required: !optional && minOccurs >= 1,
      key: false,
      ...semantics,
    };
    if (r.constraint) Object.defineProperty(f, 'constraint', { value: r.constraint, enumerable: false });
    return f;
  }
}

const title = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());

/** Parses a WSDL 1.1 document into Bridge IR. Throws a plain-English error for unsupported styles. */
export function parseWsdl(xml: string, opts: ParseOptions = {}): BridgeIR {
  let raw: Record<string, unknown>;
  try {
    raw = rawParser.parse(xml) as Record<string, unknown>;
  } catch (e) {
    throw new Error(
      `The WSDL is not well-formed XML (${(e as Error).message.split('\n')[0]}). Fix the file and try again.`,
      { cause: e },
    );
  }
  const rootKey = Object.keys(raw).find((k) => k.split(':').pop() === 'definitions');
  if (!rootKey)
    throw new Error(
      'This is not a WSDL 1.1 document (no wsdl:definitions). Check the file or use the matching adapter.',
    );
  const defs = normalise(raw[rootKey], {}) as Node;
  if (nsOf(defs)[rootKey.includes(':') ? rootKey.split(':')[0]! : ''] !== WSDL_NS)
    throw new Error('Only WSDL 1.1 is supported (namespace http://schemas.xmlsoap.org/wsdl/). WSDL 2.0 is not.');

  const schemas: SchemaInfo[] = arr<Node>(arr<Node>(defs.types)[0]?.schema).map((s) => ({
    node: s,
    tns: attr(s, 'targetNamespace') ?? '',
    qualified: attr(s, 'elementFormDefault') === 'qualified',
  }));
  const xsd = new Xsd(schemas);

  const byName = (list: unknown, q: QName) => arr<Node>(list).find((n) => attr(n, 'name') === q.local);
  const tns = attr(defs, 'targetNamespace') ?? '';
  const bindings = arr<Node>(defs.binding);
  const soapBindings = bindings.filter((b) => arr<Node>(b['soap:binding']).length || b['soap:binding']);
  if (!soapBindings.length) {
    if (bindings.some((b) => b['soap12:binding']))
      throw new Error(
        'This WSDL only offers SOAP 1.2 bindings. Legacy Bridge speaks SOAP 1.1; ask the system owners for the SOAP 1.1 port.',
      );
    throw new Error('This WSDL has no SOAP 1.1 binding (soap:binding). HTTP or MIME bindings are not supported.');
  }

  const serviceName = attr(arr<Node>(defs.service)[0], 'name');
  const name = attr(defs, 'name') ?? serviceName ?? 'SoapService';
  const systemId = opts.systemId ?? deriveSystemId(name);
  const prefix = systemId.replace(/-/g, '_');
  const used = new Set<string>();
  const toolName = (op: string) => {
    const base = `${prefix}_${snake(op)}`.slice(0, 64).replace(/_+$/, '');
    let n = base;
    for (let i = 2; used.has(n); i++) n = `${base.slice(0, 60)}_${i}`;
    used.add(n);
    return n;
  };

  const endpointOf = (bindingName: string): string | undefined => {
    for (const s of arr<Node>(defs.service))
      for (const p of arr<Node>(s.port)) {
        const b = attr(p, 'binding');
        if (b && qname(b, p).local === bindingName) return attr(arr<Node>(p['soap:address'])[0], 'location');
      }
    return undefined;
  };

  const ops: Operation[] = [];
  for (const binding of soapBindings) {
    const soapBinding = arr<Node>(binding['soap:binding'])[0];
    const bindingStyle = attr(soapBinding, 'style') ?? 'document';
    const portType = byName(defs.portType, qname(attr(binding, 'type') ?? '', binding));
    if (!portType) throw new Error(`Binding ${attr(binding, 'name')} refers to a portType the WSDL does not define.`);
    const endpoint = endpointOf(attr(binding, 'name') ?? '');

    for (const bop of arr<Node>(binding.operation)) {
      const opName = attr(bop, 'name')!;
      const soapOp = arr<Node>(bop['soap:operation'])[0];
      const style = attr(soapOp, 'style') ?? bindingStyle;
      const uses = ['input', 'output'].map((d) =>
        attr(arr<Node>((bop[d] as Node | undefined)?.['soap:body'])[0], 'use'),
      );
      if (style !== 'document' || uses.includes('encoded'))
        throw new Error(
          `Operation ${opName} uses ${style === 'document' ? 'SOAP encoding' : `${style} style`}. Legacy Bridge supports document/literal only; ask the system owners for a document/literal WSDL.`,
        );
      const pop = arr<Node>(portType.operation).find((o) => attr(o, 'name') === opName);
      if (!pop) throw new Error(`Operation ${opName} is in the binding but not in portType ${attr(portType, 'name')}.`);

      const messageElement = (dir: 'input' | 'output'): QName | undefined => {
        const io = pop[dir] as Node | undefined;
        if (!io) return undefined;
        const msg = byName(defs.message, qname(attr(io, 'message') ?? '', io));
        if (!msg) throw new Error(`Operation ${opName} refers to a ${dir} message the WSDL does not define.`);
        const parts = arr<Node>(msg.part);
        const el = parts[0] ? attr(parts[0], 'element') : undefined;
        if (parts.length !== 1 || !el)
          throw new Error(
            `Message ${attr(msg, 'name')} of ${opName} must have exactly one part with an element (document/literal wrapped). Parts with type= are RPC style, which is not supported.`,
          );
        return qname(el, parts[0]!);
      };
      const inQ = messageElement('input');
      if (!inQ) throw new Error(`Operation ${opName} has no input message; notification operations are not supported.`);
      const inEl = xsd.element(inQ);
      const inType = xsd.elementType(inEl.node, inEl.schema).type;
      const inObj = inType.kind === 'ref' ? xsd.types[inType.name] : inType;
      if (inObj?.kind !== 'object')
        throw new Error(`The request element ${inQ.local} of ${opName} must be a complex type with child elements.`);
      const input = inObj.fields;
      const constraints: Record<string, Constraint> = {};
      for (const f of input) {
        const c = (f as Field & { constraint?: Constraint }).constraint;
        if (c) constraints[f.name] = c;
      }

      const outQ = messageElement('output');
      const outEl = outQ ? xsd.element(outQ) : undefined;
      const output: TypeRef = outEl ? xsd.elementType(outEl.node, outEl.schema).type : { kind: 'object', fields: [] };
      const outFields =
        output.kind === 'ref'
          ? (xsd.types[output.name] as { fields?: Field[] }).fields
          : output.kind === 'object'
            ? output.fields
            : [];
      const documentField = (outFields ?? []).find(
        (f) => /(number|id)$/i.test(f.name) && (f.type.kind === 'string' || f.type.kind === 'integer'),
      )?.name;

      const { classification, source } = classify(opName);
      const doc = oneLine(text(pop.documentation));
      const note =
        source === 'unknown'
          ? ' Its effect is unknown until a human classifies it.'
          : classification === 'read'
            ? ''
            : ' Changes data in the legacy system.';
      ops.push({
        id: opName,
        toolName: toolName(opName),
        title: title(opName),
        description: `${doc || `SOAP operation ${opName}.`}${note}`,
        classification,
        classificationSource: source,
        input,
        output,
        supportsDryRun: false,
        binding: {
          protocol: 'soap',
          soapVersion: '1.1',
          kind: 'call',
          operation: opName,
          soapAction: attr(soapOp, 'soapAction') ?? '',
          ...(endpoint ? { endpoint } : {}),
          namespace: inQ.ns,
          requestElement: inQ.local,
          ...(outQ ? { responseElement: outQ.local } : {}),
          qualified: inEl.schema.qualified,
          ...(Object.keys(constraints).length ? { constraints } : {}),
          ...(documentField && classification !== 'read' ? { documentField } : {}),
        },
      });
    }
  }

  const documentation = oneLine(text(defs.documentation));
  return BridgeIRSchema.parse({
    irVersion: '1',
    system: {
      id: systemId,
      kind: 'soap',
      name,
      description: documentation || `SOAP 1.1 service ${name}${tns ? ` (${tns})` : ''}`,
      sourceHash: sha256(xml),
      ...(opts.sourceFile ? { sourceFile: opts.sourceFile } : {}),
    },
    types: xsd.types,
    operations: ops,
  });
}
