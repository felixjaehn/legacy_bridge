import { sha256Fingerprint, type Fingerprint } from '@necro/book-of-the-dead';
import { detect, type DetectorOptions } from './detectors.ts';

export interface FingerprintOptions extends DetectorOptions {
  /** Keyed fingerprint of the PII guard (`PiiGuard.fingerprint`). Default: unkeyed SHA-256 (no guard at hand). */
  fingerprint?: Fingerprint;
}

/**
 * Stateless variant for places without a session (e.g. the approval screen process writing corrections to the
 * Book of the Dead): every detector hit in any string becomes `[redacted <LABEL> <fingerprint>]`, the same
 * fingerprint style the Book of the Dead uses for redacted parameters.
 */
export function fingerprintPii<T>(value: T, o: FingerprintOptions = {}): T {
  const fp = o.fingerprint ?? sha256Fingerprint;
  const text = (s: string): string => {
    const spans = detect(s, o);
    if (!spans.length) return s;
    let out = '';
    let at = 0;
    for (const sp of spans) {
      out += s.slice(at, sp.start) + `[redacted ${sp.label} ${fp(sp.value)}]`;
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
