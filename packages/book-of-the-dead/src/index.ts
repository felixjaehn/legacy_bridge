export * from './book.ts';
export * from './anchor.ts';
export * from './vault.ts';
export * from './secrets.ts';
export { canonicalJson, sha256Hex } from './canonical.ts';
import { canonicalJson, sha256Hex } from './canonical.ts';

export type FieldSensitivity = 'public' | 'internal' | 'personal' | 'secret';

/**
 * Short reference for a value that must not enter the chain, e.g. `sha256:<12 hex>`. The runtime passes the PII
 * guard's keyed variant (`hmac-sha256:…`), so a fingerprint of a small value space cannot be inverted offline.
 */
export type Fingerprint = (value: unknown) => string;

/** Unkeyed fallback for callers without a PII guard (tests, local demos). */
export const sha256Fingerprint: Fingerprint = (v) => `sha256:${sha256Hex(canonicalJson(v ?? null)).slice(0, 12)}`;

/** Replaces personal/secret parameters with a short fingerprint before they enter the chain (Req 6.1). */
export function redact(
  params: Record<string, unknown>,
  sensitivity: Record<string, FieldSensitivity | undefined>,
  fingerprint: Fingerprint = sha256Fingerprint,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    const s = sensitivity[k];
    out[k] = s === 'personal' || s === 'secret' ? `[redacted ${fingerprint(v)}]` : v;
  }
  return out;
}
