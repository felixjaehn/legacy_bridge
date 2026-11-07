/**
 * ABAP data types of RFC parameters and the codec between Bridge IR values (what agents see) and RFC values
 * (what the transport sends). Dates travel as YYYYMMDD, times as HHMMSS, flags as 'X' / '', packed numbers as
 * decimal strings with exactly `decimals` places.
 */
import type { TypeRef } from '@legacy-bridge/ir';

export const ELEMENTARY = [
  'CHAR',
  'NUMC',
  'CUKY',
  'UNIT',
  'LANG',
  'STRING',
  'DATS',
  'TIMS',
  'DEC',
  'CURR',
  'QUAN',
  'INT1',
  'INT2',
  'INT4',
  'INT8',
  'FLTP',
  'FLAG',
] as const;
export type Elementary = (typeof ELEMENTARY)[number];

export type AbapType =
  | { kind: 'CHAR' | 'NUMC' | 'CUKY' | 'UNIT' | 'LANG'; length: number }
  | { kind: 'STRING' | 'DATS' | 'TIMS' | 'FLTP' | 'FLAG' | 'INT1' | 'INT2' | 'INT4' | 'INT8' }
  | { kind: 'DEC' | 'CURR' | 'QUAN'; length: number; decimals: number }
  | { kind: 'STRUCT'; name: string; fields: Array<{ name: string; type: AbapType }> }
  | { kind: 'TABLE'; row: AbapType & { kind: 'STRUCT' } };

/** Fixed lengths of the types whose length is implied (SE11 domains). */
export const IMPLIED_LENGTH: Partial<Record<Elementary, number>> = { CUKY: 5, UNIT: 3, LANG: 1 };

export const INT_RANGE: Record<'INT1' | 'INT2' | 'INT4' | 'INT8', [number, number]> = {
  INT1: [0, 255],
  INT2: [-32768, 32767],
  INT4: [-2147483648, 2147483647],
  INT8: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
};

/** A value that does not fit its ABAP type. The message tells the caller what to change. */
export class AbapValueError extends Error {
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(`${path}: ${message}`);
    this.name = 'AbapValueError';
  }
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{2}):(\d{2}):(\d{2})$/;
const DECIMAL_RE = /^([+-]?)(\d+)(?:\.(\d+))?$/;

function validDate(y: number, m: number, d: number): boolean {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Canonical decimal string with exactly `decimals` places; throws if it has more places or digits than allowed. */
export function canonicalDecimal(value: unknown, length: number, decimals: number, path: string): string {
  const s = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  const m = DECIMAL_RE.exec(s);
  if (!m)
    throw new AbapValueError(path, `"${String(value)}" is not a decimal number. Use digits and a dot, e.g. 12.50.`);
  const sign = m[1] === '-' ? '-' : '';
  const intPart = m[2]!.replace(/^0+(?=\d)/, '');
  const frac = m[3] ?? '';
  if (frac.replace(/0+$/, '').length > decimals)
    throw new AbapValueError(path, `${s} has more than ${decimals} decimal places. Round it to ${decimals}.`);
  const intDigits = intPart === '0' ? 0 : intPart.length;
  if (intDigits > length - decimals)
    throw new AbapValueError(
      path,
      `${s} is too large: at most ${length - decimals} digits before the decimal point fit (DEC ${length},${decimals}).`,
    );
  const fixed = decimals ? `${intPart}.${frac.padEnd(decimals, '0').slice(0, decimals)}` : intPart;
  return /^0(\.0*)?$/.test(fixed) ? fixed : `${sign}${fixed}`;
}

function text(value: unknown, path: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  throw new AbapValueError(path, `expected text, got ${value === null ? 'null' : typeof value}.`);
}

/** Initial value of a type (what SAP sends for an empty field). */
export function initial(t: AbapType): unknown {
  switch (t.kind) {
    case 'NUMC':
      return '0'.repeat(t.length);
    case 'DATS':
      return '00000000';
    case 'TIMS':
      return '000000';
    case 'DEC':
    case 'CURR':
    case 'QUAN':
      return t.decimals ? `0.${'0'.repeat(t.decimals)}` : '0';
    case 'INT1':
    case 'INT2':
    case 'INT4':
    case 'INT8':
    case 'FLTP':
      return 0;
    case 'STRUCT':
      return Object.fromEntries(t.fields.map((f) => [f.name, initial(f.type)]));
    case 'TABLE':
      return [];
    default:
      return '';
  }
}

/** IR value → RFC value. Missing structure fields get their initial value, like an RFC structure always has. */
export function toAbap(t: AbapType, value: unknown, path: string): unknown {
  if (value === undefined || value === null) return initial(t);
  switch (t.kind) {
    case 'CHAR':
    case 'CUKY':
    case 'UNIT':
    case 'LANG': {
      const s = text(value, path);
      if (s.length > t.length)
        throw new AbapValueError(path, `"${s}" is longer than ${t.length} characters. Shorten it.`);
      return s;
    }
    case 'STRING':
      return text(value, path);
    case 'NUMC': {
      const s = text(value, path).trim();
      if (!/^\d*$/.test(s)) throw new AbapValueError(path, `"${s}" must contain digits only (NUMC ${t.length}).`);
      if (s.length > t.length) throw new AbapValueError(path, `"${s}" has more than ${t.length} digits.`);
      return s.padStart(t.length, '0');
    }
    case 'DATS': {
      const s = text(value, path);
      const m = DATE_RE.exec(s);
      if (!m || !validDate(Number(m[1]), Number(m[2]), Number(m[3])))
        throw new AbapValueError(path, `"${s}" is not a valid date. Use YYYY-MM-DD, e.g. 2026-11-06.`);
      return `${m[1]}${m[2]}${m[3]}`;
    }
    case 'TIMS': {
      const s = text(value, path);
      const m = TIME_RE.exec(s);
      if (!m || Number(m[1]) > 23 || Number(m[2]) > 59 || Number(m[3]) > 59)
        throw new AbapValueError(path, `"${s}" is not a valid time. Use HH:MM:SS, e.g. 13:05:00.`);
      return `${m[1]}${m[2]}${m[3]}`;
    }
    case 'DEC':
    case 'CURR':
    case 'QUAN':
      return canonicalDecimal(value, t.length, t.decimals, path);
    case 'INT1':
    case 'INT2':
    case 'INT4':
    case 'INT8': {
      const n = typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value) : value;
      const [min, max] = INT_RANGE[t.kind];
      if (typeof n !== 'number' || !Number.isInteger(n))
        throw new AbapValueError(path, `"${String(value)}" is not a whole number.`);
      if (n < min || n > max) throw new AbapValueError(path, `${n} is outside ${min}..${max} (${t.kind}).`);
      return n;
    }
    case 'FLTP': {
      const n = typeof value === 'string' ? Number(value) : value;
      if (typeof n !== 'number' || !Number.isFinite(n))
        throw new AbapValueError(path, `"${String(value)}" is not a number.`);
      return n;
    }
    case 'FLAG':
      if (typeof value !== 'boolean') throw new AbapValueError(path, 'expected true or false.');
      return value ? 'X' : '';
    case 'STRUCT': {
      if (typeof value !== 'object' || Array.isArray(value))
        throw new AbapValueError(path, `expected an object with the fields of ${t.name}.`);
      const v = value as Record<string, unknown>;
      const known = new Set(t.fields.map((f) => f.name));
      const unknown = Object.keys(v).filter((k) => !known.has(k));
      if (unknown.length)
        throw new AbapValueError(
          path,
          `${t.name} has no field ${unknown.join(', ')}. Known fields: ${[...known].join(', ')}.`,
        );
      return Object.fromEntries(t.fields.map((f) => [f.name, toAbap(f.type, v[f.name], `${path}.${f.name}`)]));
    }
    case 'TABLE':
      if (!Array.isArray(value)) throw new AbapValueError(path, `expected a list of ${t.row.name} rows.`);
      return value.map((row, i) => toAbap(t.row, row, `${path}[${i}]`));
  }
}

/** RFC value → IR value. CHAR is right-trimmed (SAP pads with blanks), initial dates and times become null. */
export function fromAbap(t: AbapType, value: unknown): unknown {
  switch (t.kind) {
    case 'CHAR':
    case 'CUKY':
    case 'UNIT':
    case 'LANG':
      return value === undefined || value === null ? '' : String(value).replace(/\s+$/, '');
    case 'STRING':
      return value === undefined || value === null ? '' : String(value);
    case 'NUMC':
      return value === undefined || value === null || value === '' ? initial(t) : String(value);
    case 'DATS': {
      const s = String(value ?? '');
      return /^\d{8}$/.test(s) && s !== '00000000' ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : null;
    }
    case 'TIMS': {
      const s = String(value ?? '');
      return /^\d{6}$/.test(s) ? `${s.slice(0, 2)}:${s.slice(2, 4)}:${s.slice(4)}` : null;
    }
    case 'DEC':
    case 'CURR':
    case 'QUAN':
      return value === undefined || value === null || value === ''
        ? initial(t)
        : canonicalDecimal(value, Math.max(t.length, String(value).length + t.decimals), t.decimals, 'result');
    case 'INT1':
    case 'INT2':
    case 'INT4':
    case 'INT8':
    case 'FLTP':
      return value === undefined || value === null || value === '' ? 0 : Number(value);
    case 'FLAG':
      return value === 'X' || value === true;
    case 'STRUCT': {
      const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
      return Object.fromEntries(t.fields.map((f) => [f.name, fromAbap(f.type, v[f.name])]));
    }
    case 'TABLE':
      return Array.isArray(value) ? value.map((row) => fromAbap(t.row, row)) : [];
  }
}

/** The IR type agents see for an ABAP type. Structures become named IR types (refs). */
export function toIrType(t: AbapType): TypeRef {
  switch (t.kind) {
    case 'CHAR':
    case 'NUMC':
    case 'CUKY':
    case 'UNIT':
    case 'LANG':
      return { kind: 'string', maxLength: t.length };
    case 'STRING':
      return { kind: 'string' };
    case 'DATS':
      return { kind: 'string', format: 'date' };
    case 'TIMS':
      return { kind: 'string', format: 'time' };
    case 'DEC':
    case 'CURR':
    case 'QUAN':
      return { kind: 'string', format: 'decimal' };
    case 'INT1':
    case 'INT2':
    case 'INT4':
    case 'INT8': {
      const [min, max] = INT_RANGE[t.kind];
      return { kind: 'integer', min, max };
    }
    case 'FLTP':
      return { kind: 'number' };
    case 'FLAG':
      return { kind: 'boolean' };
    case 'STRUCT':
      return { kind: 'ref', name: t.name };
    case 'TABLE':
      return { kind: 'array', items: { kind: 'ref', name: t.row.name } };
  }
}
