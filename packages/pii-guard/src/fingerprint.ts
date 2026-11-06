import { sha256Hex } from '@necro/book-of-the-dead';
import { detect, type DetectorOptions } from './detectors.ts';

/**
 * Stateless variant for places without a session (e.g. the approval screen process writing corrections to the
 * Book of the Dead): every detector hit in any string becomes `[redacted <LABEL> sha256:<12 hex>]`, the same
 * fingerprint style the Book of the Dead uses for redacted parameters.
 */
export function fingerprintPii<T>(value: T, o: DetectorOptions = {}): T {
  const text = (s: string): string => {
    const spans = detect(s, o);
    if (!spans.length) return s;
    let out = '';
    let at = 0;
    for (const sp of spans) {
      out += s.slice(at, sp.start) + `[redacted ${sp.label} sha256:${sha256Hex(sp.value).slice(0, 12)}]`;
      at = sp.end;
    }
    return out + s.slice(at);
  };
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return text(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v)))
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}
