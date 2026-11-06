/**
 * Registry of secret values this process has loaded (API keys, passwords). Anything that leaves the process
 * through the Book of the Dead, a tool result or a log line is scrubbed against it (security rule 6).
 * Values shorter than MIN_SECRET_LENGTH are not registered: replacing them would mangle ordinary text.
 */
export const MIN_SECRET_LENGTH = 8;
export const SECRET_PLACEHOLDER = '[secret removed]';

const known = new Set<string>();
let ordered: string[] = [];

/** Registers a secret value (and nothing else: names stay visible so errors can say which one is missing). */
export function rememberSecret(value: string): void {
  if (typeof value !== 'string' || value.length < MIN_SECRET_LENGTH || known.has(value)) return;
  known.add(value);
  // Longest first, so a secret that contains another one is removed as a whole.
  ordered = [...known].sort((a, b) => b.length - a.length);
}

/** For tests only. */
export function forgetSecrets(): void {
  known.clear();
  ordered = [];
}

export function scrubText(text: string): string {
  let out = text;
  for (const s of ordered) if (out.includes(s)) out = out.split(s).join(SECRET_PLACEHOLDER);
  return out;
}

/** Deep copy of `value` with every registered secret removed from strings and object keys. */
export function scrubSecrets<T>(value: T): T {
  if (!ordered.length) return value;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return scrubText(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype)
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [scrubText(k), walk(x)]));
    return v;
  };
  return walk(value) as T;
}
