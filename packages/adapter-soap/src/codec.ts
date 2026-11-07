/**
 * XSD value <-> XML codec driven by Bridge IR types (document/literal, elements only).
 * Pure functions: the WSDL parser maps XSD to IR types, this module turns IR-typed values into XML text and back.
 * See .kiro/specs/wsdl-adapter/requirements.md (Requirement 2).
 */
import { XMLParser } from 'fast-xml-parser';
import type { Field, BridgeIR, TypeRef } from '@legacy-bridge/ir';

export type XmlNode = string | { [key: string]: XmlNode | XmlNode[] | undefined };

/** Parser settings shared by envelope parsing and the tests: keep every value a string, keep whitespace. */
export const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  processEntities: true,
  htmlEntities: true,
});

export interface CodecContext {
  /** Needed to resolve `ref` types. */
  types: BridgeIR['types'];
  /** Element prefix including the colon (`tns:`) when the schema is `elementFormDefault="qualified"`, else "". */
  prefix?: string;
  /** Decode absent lists as [] (responses: zero repeated elements means "no entries"). Default: only required lists. */
  emptyArrays?: boolean;
}

/** Characters XML 1.0 can carry. Everything else is refused with a clear message instead of a broken envelope. */
const XML_INVALID = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u;
const DATE = /^-?\d{4,}-\d{2}-\d{2}(Z|[+-]\d{2}:\d{2})?$/;
const DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;
const INTEGER = /^[+-]?\d+$/;
const DOUBLE = /^[+-]?(\d+(\.\d*)?|\.\d+)([Ee][+-]?\d+)?$/;
const MAX_DEPTH = 32;

export class XmlValueError extends Error {}

const fail = (path: string, msg: string): never => {
  throw new XmlValueError(`Field ${path || '(root)'}: ${msg}`);
};

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/\r/g, '&#13;');
}

function resolve(t: TypeRef, ctx: CodecContext, path: string): TypeRef {
  let cur = t;
  for (let i = 0; cur.kind === 'ref'; i++) {
    const next = ctx.types[cur.name];
    if (!next || i > MAX_DEPTH) fail(path, `unknown type "${cur.name}" in the IR; run bridge generate again.`);
    cur = next!;
  }
  return cur;
}

/** XSD lexical form of one scalar value; validates the value against the IR type first. */
export function encodeScalar(t: TypeRef, v: unknown, path: string): string {
  switch (t.kind) {
    case 'string': {
      if (typeof v !== 'string') return fail(path, `expected text, got ${typeof v}.`);
      if (XML_INVALID.test(v))
        fail(path, 'contains a control character that XML cannot carry. Remove it and try again.');
      if (t.maxLength !== undefined && [...v].length > t.maxLength)
        fail(path, `is longer than ${t.maxLength} characters. Shorten it and try again.`);
      if (t.format === 'date' && !DATE.test(v)) fail(path, `expected a date like 2026-12-01, got "${v}".`);
      if (t.format === 'datetime' && Number.isNaN(Date.parse(v)))
        fail(path, `expected a date and time like 2026-12-01T09:30:00Z, got "${v}".`);
      if (t.format === 'decimal' && !DECIMAL.test(v)) fail(path, `expected a decimal number like 12.50, got "${v}".`);
      return v;
    }
    case 'integer': {
      if (typeof v !== 'number' || !Number.isSafeInteger(v))
        return fail(path, `expected a whole number, got ${String(v)}.`);
      if (t.min !== undefined && v < t.min) fail(path, `must be at least ${t.min}, got ${v}.`);
      if (t.max !== undefined && v > t.max) fail(path, `must be at most ${t.max}, got ${v}.`);
      return String(v);
    }
    case 'number': {
      if (typeof v !== 'number') return fail(path, `expected a number, got ${typeof v}.`);
      if (Number.isNaN(v)) return 'NaN';
      if (v === Infinity) return 'INF';
      if (v === -Infinity) return '-INF';
      return Object.is(v, -0) ? '-0' : String(v);
    }
    case 'boolean':
      if (typeof v !== 'boolean') return fail(path, `expected true or false, got ${String(v)}.`);
      return v ? 'true' : 'false';
    default:
      return fail(path, `${t.kind} is not a simple value.`);
  }
}

function element(name: string, t: TypeRef, v: unknown, ctx: CodecContext, path: string, depth: number): string {
  if (depth > MAX_DEPTH) fail(path, 'is nested too deeply.');
  const r = resolve(t, ctx, path);
  const tag = `${ctx.prefix ?? ''}${name}`;
  if (r.kind === 'array') {
    if (!Array.isArray(v)) return fail(path, 'expected a list.');
    if (r.maxItems !== undefined && v.length > r.maxItems) fail(path, `allows at most ${r.maxItems} entries.`);
    return v.map((x, i) => element(name, r.items, x, ctx, `${path}[${i}]`, depth + 1)).join('');
  }
  if (r.kind === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return fail(path, 'expected an object.');
    return `<${tag}>${fieldsXml(r.fields, v as Record<string, unknown>, ctx, path, depth + 1)}</${tag}>`;
  }
  return `<${tag}>${escapeXml(encodeScalar(r, v, path))}</${tag}>`;
}

function fieldsXml(fields: Field[], value: Record<string, unknown>, ctx: CodecContext, path: string, depth: number) {
  const known = new Set(fields.map((f) => f.name));
  const extra = Object.keys(value).filter((k) => !known.has(k) && value[k] !== undefined);
  if (extra.length) fail(path, `unknown field(s) ${extra.join(', ')}. Allowed: ${[...known].join(', ') || 'none'}.`);
  let out = '';
  for (const f of fields) {
    const v = value[f.name];
    const p = path ? `${path}.${f.name}` : f.name;
    if (v === undefined || v === null) {
      if (f.required && resolve(f.type, ctx, p).kind !== 'array')
        fail(p, 'is required. Provide a value and try again.');
      continue;
    }
    out += element(f.name, f.type, v, ctx, p, depth);
  }
  return out;
}

/** Child elements for `fields` in schema (sequence) order. */
export function encodeFields(fields: Field[], value: Record<string, unknown>, ctx: CodecContext, path = ''): string {
  return fieldsXml(fields, value, ctx, path, 0);
}

/** One element `<name>…</name>` for a value of type `t`. Arrays become repeated elements. */
export function encodeElement(name: string, t: TypeRef, value: unknown, ctx: CodecContext, path = name): string {
  return element(name, t, value, ctx, path, 0);
}

export function textOf(node: XmlNode | XmlNode[] | undefined): string {
  if (Array.isArray(node)) return textOf(node[0]);
  if (typeof node === 'string') return node;
  const t = node?.['#text'];
  return typeof t === 'string' ? t : '';
}

function decodeScalar(t: TypeRef, node: XmlNode, path: string): unknown {
  const raw = textOf(node);
  switch (t.kind) {
    case 'string':
      return t.format ? raw.trim() : raw;
    case 'integer': {
      const s = raw.trim();
      if (!INTEGER.test(s)) fail(path, `the system sent "${s}" where a whole number was expected.`);
      return Number(s);
    }
    case 'number': {
      const s = raw.trim();
      if (s === 'INF' || s === '+INF') return Infinity;
      if (s === '-INF') return -Infinity;
      if (s === 'NaN') return NaN;
      if (!DOUBLE.test(s)) fail(path, `the system sent "${s}" where a number was expected.`);
      return Number(s);
    }
    case 'boolean': {
      const s = raw.trim();
      if (s === 'true' || s === '1') return true;
      if (s === 'false' || s === '0') return false;
      return fail(path, `the system sent "${s}" where true or false was expected.`);
    }
    default:
      return raw;
  }
}

function decode(node: XmlNode | XmlNode[], t: TypeRef, ctx: CodecContext, path: string, depth: number): unknown {
  if (depth > MAX_DEPTH) fail(path, 'is nested too deeply.');
  const r = resolve(t, ctx, path);
  if (r.kind === 'array') {
    const items = Array.isArray(node) ? node : [node];
    return items.map((x, i) => decode(x, r.items, ctx, `${path}[${i}]`, depth + 1));
  }
  const one = Array.isArray(node) ? node[0]! : node;
  if (r.kind === 'object') return decodeObject(r.fields, one, ctx, path, depth + 1);
  return decodeScalar(r, one, path);
}

function decodeObject(fields: Field[], node: XmlNode | undefined, ctx: CodecContext, path: string, depth: number) {
  const obj = node && typeof node === 'object' ? node : {};
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const raw = obj[f.name];
    const p = path ? `${path}.${f.name}` : f.name;
    if (raw === undefined) {
      if ((f.required || ctx.emptyArrays) && resolve(f.type, ctx, p).kind === 'array') out[f.name] = [];
      continue;
    }
    const nil = (Array.isArray(raw) ? raw[0] : raw) as XmlNode;
    if (typeof nil === 'object' && nil['@_nil'] === 'true') continue;
    out[f.name] = decode(raw, f.type, ctx, p, depth);
  }
  return out;
}

/** Reads the children of a parsed element (fast-xml-parser node) back into a typed value. */
export function decodeFields(fields: Field[], node: XmlNode | undefined, ctx: CodecContext, path = '') {
  return decodeObject(fields, node, ctx, path, 0);
}

/** Reads one parsed element (or a list of repeated elements) as a value of type `t`. */
export function decodeValue(node: XmlNode | XmlNode[], t: TypeRef, ctx: CodecContext, path = ''): unknown {
  return decode(node, t, ctx, path, 0);
}
