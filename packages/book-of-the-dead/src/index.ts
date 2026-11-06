export * from './book.ts';
export * from './anchor.ts';
export * from './vault.ts';
export * from './secrets.ts';
export { canonicalJson, sha256Hex } from './canonical.ts';
import { canonicalJson, sha256Hex } from './canonical.ts';

export type FieldSensitivity = 'public' | 'internal' | 'personal' | 'secret';

/** Replaces personal/secret parameters with a short fingerprint before they enter the chain (Req 6.1). */
export function redact(
  params: Record<string, unknown>,
  sensitivity: Record<string, FieldSensitivity | undefined>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    const s = sensitivity[k];
    out[k] =
      s === 'personal' || s === 'secret' ? `[redacted sha256:${sha256Hex(canonicalJson(v ?? null)).slice(0, 12)}]` : v;
  }
  return out;
}
