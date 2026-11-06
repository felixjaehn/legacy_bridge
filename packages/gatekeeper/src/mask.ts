import type { FieldSensitivity } from '@necro/book-of-the-dead';

const SENSITIVE: readonly FieldSensitivity[] = ['personal', 'secret'];

export const isSensitive = (s: FieldSensitivity | undefined): boolean => !!s && SENSITIVE.includes(s);

/**
 * Masks result fields marked personal/secret, wherever they appear as keys (nested objects and arrays included).
 * The value is replaced completely: a hash of a birth date or IBAN could be brute-forced, so none is shown.
 */
export function maskResult(
  data: unknown,
  sensitivity: Record<string, FieldSensitivity | undefined>,
): { data: unknown; fields: string[] } {
  const hit = new Set<string>();
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype)
      return Object.fromEntries(
        Object.entries(v).map(([k, x]) => {
          const s = sensitivity[k];
          if (isSensitive(s) && x !== null && x !== undefined && x !== '') {
            hit.add(k);
            return [k, `[masked: ${s}]`];
          }
          return [k, walk(x)];
        }),
      );
    return v;
  };
  const out = walk(data);
  return { data: out, fields: [...hit].sort() };
}
