/**
 * Fixed-length record codec driven by the layout from the copybook parser.
 * DISPLAY text and zoned decimals go through the code page (EBCDIC cp037 or ASCII); COMP-3 and COMP are raw bytes.
 * Values: alphanumeric → string (trailing spaces trimmed), integers up to 15 digits → number, everything with
 * decimals or more digits → exact decimal string ("-1234.50"). Nothing is rounded or truncated silently.
 */
import { CodecError, decodeText, encodeText, type Encoding } from './charset.ts';

export type ItemKind = 'alphanumeric' | 'edited' | 'zoned' | 'packed' | 'binary';

/** One copybook entry with its byte position. Offsets are relative to the start of the enclosing occurrence. */
export interface LayoutItem {
  /** COBOL name ("FILLER" for unnamed fillers). */
  name: string;
  /** JSON field name; absent for FILLER. */
  field?: string;
  offset: number;
  /** Bytes of one occurrence. */
  size: number;
  occurs?: number;
  /** COBOL name of the sibling whose bytes this item shares. */
  redefines?: string;
  kind?: ItemKind;
  pic?: string;
  digits?: number;
  scale?: number;
  signed?: boolean;
  children?: LayoutItem[];
}

/** Integers up to 15 digits are exact JavaScript numbers; larger or scaled values travel as decimal strings. */
export const isIntegerItem = (it: Pick<LayoutItem, 'digits' | 'scale'>): boolean =>
  (it.scale ?? 0) === 0 && (it.digits ?? 0) <= 15;

const usageText = (it: LayoutItem) =>
  `PIC ${it.pic}${it.kind === 'packed' ? ' COMP-3' : it.kind === 'binary' ? ' COMP' : ''}`;
const label = (it: LayoutItem, path: string) => `${it.name} (${path})`;
const TEN = 10n;

/** Parses a JSON number or decimal string into the unscaled integer the field stores (value × 10^scale). */
export function toUnscaled(v: unknown, it: LayoutItem, path: string): bigint {
  const digits = it.digits!;
  const scale = it.scale ?? 0;
  let text: string;
  if (typeof v === 'number') {
    if (!Number.isFinite(v))
      throw new CodecError(`${label(it, path)}: ${v} is not a number that fits ${usageText(it)}.`);
    text = String(v);
    if (/e/i.test(text))
      throw new CodecError(`${label(it, path)}: ${v} cannot be written exactly. Pass it as a decimal string.`);
  } else if (typeof v === 'string') text = v.trim();
  else throw new CodecError(`${label(it, path)}: expected a number or decimal string, got ${typeof v}.`);
  const m = /^([+-])?(\d*)(?:\.(\d*))?$/.exec(text);
  if (!m || (!m[2] && !m[3]))
    throw new CodecError(`${label(it, path)}: "${text}" is not a number. Use digits with an optional sign and point.`);
  const neg = m[1] === '-';
  const intPart = (m[2] ?? '').replace(/^0+/, '');
  let frac = m[3] ?? '';
  if (frac.length > scale) {
    if (/[^0]/.test(frac.slice(scale)))
      throw new CodecError(
        `${label(it, path)}: ${text} has ${frac.length} decimal places, but ${usageText(it)} allows ${scale}. Round the value first.`,
      );
    frac = frac.slice(0, scale);
  }
  if (intPart.length > digits - scale)
    throw new CodecError(
      `${label(it, path)}: ${text} does not fit ${usageText(it)} (at most ${digits - scale} digits before the decimal point).`,
    );
  const u = BigInt(`${intPart || '0'}${frac.padEnd(scale, '0')}`);
  if (neg && u !== 0n && !it.signed)
    throw new CodecError(`${label(it, path)}: ${text} is negative, but ${usageText(it)} has no sign (S).`);
  return neg ? -u : u;
}

/** Turns the stored unscaled integer back into the JSON value (number or exact decimal string). */
export function fromUnscaled(u: bigint, it: LayoutItem): number | string {
  if (isIntegerItem(it)) return Number(u);
  const scale = it.scale ?? 0;
  const abs = (u < 0n ? -u : u).toString().padStart(scale + 1, '0');
  const body = scale ? `${abs.slice(0, -scale)}.${abs.slice(-scale)}` : abs;
  return u < 0n ? `-${body}` : body;
}

const POSITIVE_OVERPUNCH = '{ABCDEFGHI';
const NEGATIVE_OVERPUNCH = '}JKLMNOPQR';
const ASCII_NEGATIVE = 'pqrstuvwxy'; // GnuCOBOL / Micro Focus ASCII convention, accepted when reading

function encodeElementary(it: LayoutItem, v: unknown, enc: Encoding, path: string): Uint8Array {
  switch (it.kind) {
    case 'alphanumeric':
    case 'edited': {
      const s = v === undefined || v === null ? '' : typeof v === 'string' ? v : String(v);
      if (s.length > it.size)
        throw new CodecError(
          `${label(it, path)}: "${s}" has ${s.length} characters, but PIC ${it.pic} holds ${it.size}.`,
        );
      return encodeText(s.padEnd(it.size, ' '), enc);
    }
    case 'zoned': {
      const u = v === undefined || v === null ? 0n : toUnscaled(v, it, path);
      const abs = (u < 0n ? -u : u).toString().padStart(it.digits!, '0');
      if (!it.signed) return encodeText(abs, enc);
      const last = Number(abs.at(-1));
      const punch = (u < 0n ? NEGATIVE_OVERPUNCH : POSITIVE_OVERPUNCH)[last]!;
      return encodeText(abs.slice(0, -1) + punch, enc);
    }
    case 'packed': {
      const u = v === undefined || v === null ? 0n : toUnscaled(v, it, path);
      const nibbles = (u < 0n ? -u : u).toString().padStart(it.size * 2 - 1, '0');
      const out = new Uint8Array(it.size);
      const sign = it.signed ? (u < 0n ? 0xd : 0xc) : 0xf;
      for (let i = 0; i < it.size; i++) {
        const hi = Number(nibbles[i * 2]);
        const lo = i === it.size - 1 ? sign : Number(nibbles[i * 2 + 1]);
        out[i] = (hi << 4) | lo;
      }
      return out;
    }
    case 'binary': {
      const u = v === undefined || v === null ? 0n : toUnscaled(v, it, path);
      const out = new Uint8Array(it.size);
      const dv = new DataView(out.buffer);
      // Up to 4/9/18 digits always fit the signed 16/32/64-bit range, so one setter serves signed and unsigned.
      if (it.size === 2) dv.setInt16(0, Number(u));
      else if (it.size === 4) dv.setInt32(0, Number(u));
      else dv.setBigInt64(0, u);
      return out;
    }
    default:
      throw new CodecError(`${label(it, path)}: unknown item kind ${String(it.kind)}.`);
  }
}

function checkDigits(u: bigint, it: LayoutItem, path: string): bigint {
  const abs = u < 0n ? -u : u;
  if (abs >= TEN ** BigInt(it.digits!))
    throw new CodecError(`${label(it, path)}: the stored value ${u} has more digits than ${usageText(it)} allows.`);
  if (u < 0n && !it.signed) throw new CodecError(`${label(it, path)}: negative value in unsigned ${usageText(it)}.`);
  return u;
}

function decodeElementary(it: LayoutItem, bytes: Uint8Array, enc: Encoding, path: string): unknown {
  switch (it.kind) {
    case 'alphanumeric':
    case 'edited':
      return decodeText(bytes, enc).replace(/ +$/, '');
    case 'zoned': {
      const text = decodeText(bytes, enc);
      const body = text.slice(0, -1);
      const last = text.at(-1)!;
      if (!/^\d*$/.test(body))
        throw new CodecError(`${label(it, path)}: "${text}" is not a zoned decimal (${usageText(it)}).`);
      let digit: number;
      let neg = false;
      if (/\d/.test(last)) digit = Number(last);
      else if (POSITIVE_OVERPUNCH.includes(last)) digit = POSITIVE_OVERPUNCH.indexOf(last);
      else if (NEGATIVE_OVERPUNCH.includes(last)) [digit, neg] = [NEGATIVE_OVERPUNCH.indexOf(last), true];
      else if (enc === 'ascii' && ASCII_NEGATIVE.includes(last)) [digit, neg] = [ASCII_NEGATIVE.indexOf(last), true];
      else throw new CodecError(`${label(it, path)}: "${text}" is not a zoned decimal (${usageText(it)}).`);
      const u = BigInt(`${body}${digit}`);
      return fromUnscaled(checkDigits(neg ? -u : u, it, path), it);
    }
    case 'packed': {
      let digits = '';
      for (let i = 0; i < bytes.length; i++) {
        const hi = bytes[i]! >> 4;
        const lo = bytes[i]! & 0xf;
        if (hi > 9 || (i < bytes.length - 1 && lo > 9))
          throw new CodecError(
            `${label(it, path)}: bytes ${Buffer.from(bytes).toString('hex').toUpperCase()} are not valid packed decimal (${usageText(it)}).`,
          );
        digits += i < bytes.length - 1 ? `${hi}${lo}` : `${hi}`;
      }
      const sign = bytes[bytes.length - 1]! & 0xf;
      if (sign < 0xa)
        throw new CodecError(
          `${label(it, path)}: bytes ${Buffer.from(bytes).toString('hex').toUpperCase()} have no packed-decimal sign nibble.`,
        );
      const u = BigInt(digits);
      return fromUnscaled(checkDigits(sign === 0xd || sign === 0xb ? -u : u, it, path), it);
    }
    case 'binary': {
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      let u: bigint;
      if (it.size === 2) u = BigInt(it.signed ? dv.getInt16(0) : dv.getUint16(0));
      else if (it.size === 4) u = BigInt(it.signed ? dv.getInt32(0) : dv.getUint32(0));
      else u = it.signed ? dv.getBigInt64(0) : dv.getBigUint64(0);
      return fromUnscaled(checkDigits(u, it, path), it);
    }
    default:
      throw new CodecError(`${label(it, path)}: unknown item kind ${String(it.kind)}.`);
  }
}

/** COBOL name of the bytes an item shares with its siblings (REDEFINES), if any. */
function redefineBase(it: LayoutItem, siblings: LayoutItem[]): string | undefined {
  if (it.redefines) return it.redefines;
  return siblings.some((s) => s.redefines === it.name) ? it.name : undefined;
}

const childPath = (path: string, it: LayoutItem) => (path ? `${path}.${it.field ?? it.name}` : (it.field ?? it.name));

function decodeOne(it: LayoutItem, buf: Uint8Array, at: number, enc: Encoding, path: string): unknown {
  if (it.children) return decodeGroup(it.children, buf, at, enc, path);
  return decodeElementary(it, buf.subarray(at, at + it.size), enc, path);
}

function decodeItem(it: LayoutItem, buf: Uint8Array, at: number, enc: Encoding, path: string): unknown {
  if (it.occurs === undefined) return decodeOne(it, buf, at + it.offset, enc, path);
  return Array.from({ length: it.occurs }, (_, i) =>
    decodeOne(it, buf, at + it.offset + i * it.size, enc, `${path}[${i}]`),
  );
}

function decodeGroup(
  children: LayoutItem[],
  buf: Uint8Array,
  at: number,
  enc: Encoding,
  path: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const c of children) {
    if (!c.field) continue; // FILLER carries no data
    const p = childPath(path, c);
    if (redefineBase(c, children)) {
      // Alternative views of the same bytes: keep every view that decodes, drop the ones that do not fit.
      try {
        out[c.field] = decodeItem(c, buf, at, enc, p);
      } catch (e) {
        if (!(e instanceof CodecError)) throw e;
      }
    } else out[c.field] = decodeItem(c, buf, at, enc, p);
  }
  return out;
}

function encodeOne(it: LayoutItem, v: unknown, buf: Uint8Array, at: number, enc: Encoding, path: string): void {
  if (it.children) {
    encodeGroup(it.children, v ?? {}, buf, at, enc, path);
    return;
  }
  buf.set(encodeElementary(it, v, enc, path), at);
}

function encodeItem(it: LayoutItem, v: unknown, buf: Uint8Array, at: number, enc: Encoding, path: string): void {
  if (it.occurs === undefined) {
    encodeOne(it, v, buf, at + it.offset, enc, path);
    return;
  }
  const items = v === undefined || v === null ? [] : v;
  if (!Array.isArray(items)) throw new CodecError(`${label(it, path)}: expected a list (OCCURS ${it.occurs}).`);
  if (items.length > it.occurs)
    throw new CodecError(
      `${label(it, path)}: ${items.length} entries given, but OCCURS ${it.occurs} holds ${it.occurs}.`,
    );
  for (let i = 0; i < it.occurs; i++) encodeOne(it, items[i], buf, at + it.offset + i * it.size, enc, `${path}[${i}]`);
}

function encodeGroup(
  children: LayoutItem[],
  value: unknown,
  buf: Uint8Array,
  at: number,
  enc: Encoding,
  path: string,
): void {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new CodecError(`${path || 'record'}: expected an object with the group's fields.`);
  const obj = value as Record<string, unknown>;
  const known = new Set(children.map((c) => c.field).filter(Boolean));
  for (const k of Object.keys(obj))
    if (!known.has(k))
      throw new CodecError(`${path || 'record'} has no field "${k}". Known fields: ${[...known].join(', ')}.`);
  const done = new Set<string>();
  for (const c of children) {
    const base = redefineBase(c, children);
    if (!base) {
      encodeItem(c, c.field ? obj[c.field] : undefined, buf, at, enc, childPath(path, c));
      continue;
    }
    if (done.has(base)) continue;
    done.add(base);
    const members = children.filter((m) => redefineBase(m, children) === base);
    const given = members.filter((m) => m.field && obj[m.field] !== undefined && obj[m.field] !== null);
    if (given.length > 1)
      throw new CodecError(
        `${given.map((m) => m.field).join(' and ')} share the same bytes (REDEFINES ${base}); give only one of them.`,
      );
    const primary = members.find((m) => m.name === base)!;
    encodeItem(primary, undefined, buf, at, enc, childPath(path, primary)); // defaults for all shared bytes
    const chosen = given[0];
    if (chosen) encodeItem(chosen, obj[chosen.field!], buf, at, enc, childPath(path, chosen));
  }
}

/** The 01-level record of a copybook. */
export type RecordLayout = LayoutItem;

const recordChildren = (r: RecordLayout): LayoutItem[] => r.children ?? [{ ...r, offset: 0 }];

/** Decodes one fixed-length record. Throws CodecError with the COBOL name and JSON path of the broken field. */
export function decodeRecord(layout: RecordLayout, bytes: Uint8Array, enc: Encoding): Record<string, unknown> {
  if (bytes.length !== layout.size)
    throw new CodecError(`A ${layout.name} record has ${layout.size} bytes, got ${bytes.length}.`);
  return decodeGroup(recordChildren(layout), bytes, 0, enc, '');
}

/** Encodes one record; missing fields get COBOL defaults (spaces / zero), FILLER is spaces. */
export function encodeRecord(layout: RecordLayout, value: Record<string, unknown>, enc: Encoding): Uint8Array {
  const buf = new Uint8Array(layout.size);
  encodeGroup(recordChildren(layout), value, buf, 0, enc, '');
  return buf;
}

/** Decodes only one top-level field of a record (used to find a record by key without decoding the rest). */
export function decodeTopField(layout: RecordLayout, bytes: Uint8Array, field: string, enc: Encoding): unknown {
  const it = recordChildren(layout).find((c) => c.field === field);
  if (!it) throw new CodecError(`${layout.name} has no top-level field "${field}".`);
  return decodeItem(it, bytes, 0, enc, field);
}
