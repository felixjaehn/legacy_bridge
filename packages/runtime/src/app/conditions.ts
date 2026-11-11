/**
 * The small JSON expression language of app specs: `$` references, value expressions, conditions and text
 * interpolation. Everything here is pure and total: unknown references resolve to `undefined` and evaluation never
 * throws on data.
 *
 * References: `$input.x`, `$steps.prepared.params`, `$settings.limit`, `$today`, `$checks`, `$result.items[0].id`, ...
 * The root names available depend on where an expression is evaluated (see .kiro/specs/app-kit/design.md).
 */

export type Light = 'green' | 'amber' | 'red';

/** A condition over resolved operands (literals or `$` references). */
export type Condition =
  | boolean
  | { eq: [unknown, unknown] }
  | { ne: [unknown, unknown] }
  | { lt: [unknown, unknown] }
  | { lte: [unknown, unknown] }
  | { gt: [unknown, unknown] }
  | { gte: [unknown, unknown] }
  | { in: [unknown, unknown] }
  | { exists: unknown }
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { anyCheck: Light };

export const CONDITION_KEYS = [
  'eq',
  'ne',
  'lt',
  'lte',
  'gt',
  'gte',
  'in',
  'exists',
  'all',
  'any',
  'not',
  'anyCheck',
] as const;

/** Values a reference can see, by root name without the `$` (e.g. `{ input, steps, settings, today }`). */
export type Scope = Readonly<Record<string, unknown>>;

const REF_RE = /^\$([A-Za-z_][A-Za-z0-9_]*)((?:\.[A-Za-z0-9_-]+|\[\d+\])*)$/;
const SEGMENT_RE = /\.([A-Za-z0-9_-]+)|\[(\d+)\]/g;

/** True for a string that is a whole `$` reference such as `$input.items[0].material`. */
export function isReference(v: unknown): v is string {
  return typeof v === 'string' && REF_RE.test(v);
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Resolves one `$` reference against a scope. Missing roots, keys or indexes give `undefined`. */
export function resolveReference(ref: string, scope: Scope): unknown {
  const m = REF_RE.exec(ref);
  if (!m) return undefined;
  if (!Object.hasOwn(scope, m[1]!)) return undefined;
  let v: unknown = scope[m[1]!];
  for (const s of m[2]!.matchAll(SEGMENT_RE)) {
    if (s[1] !== undefined) {
      if (!isRecord(v) || !Object.hasOwn(v, s[1])) return undefined;
      v = v[s[1]];
    } else {
      const i = Number(s[2]);
      if (!Array.isArray(v) || i >= v.length) return undefined;
      v = v[i];
    }
  }
  return v;
}

/** Expression functions: an object with exactly one of these keys. */
const FUNCTIONS = ['$literal', '$number', '$string', '$join', '$if', '$count', '$concat', '$merge'] as const;

/**
 * Resolves a value expression: a `$` reference, a literal, an array or object of expressions (mapped), or one of the
 * functions `{ "$literal": x }`, `{ "$number": e }`, `{ "$string": e }`, `{ "$join": [e, ", "] }`,
 * `{ "$if": [condition, then, else] }`, `{ "$count": e }`, `{ "$concat": [e, ...] }` (one list: lists are spread,
 * missing values skipped) and `{ "$merge": [e, ...] }` (one object from the objects, later keys win, keys whose value
 * is missing are left out).
 */
export function resolveExpr(expr: unknown, scope: Scope): unknown {
  if (typeof expr === 'string') return isReference(expr) ? resolveReference(expr, scope) : expr;
  if (Array.isArray(expr)) return expr.map((e) => resolveExpr(e, scope));
  if (!isRecord(expr)) return expr;
  const keys = Object.keys(expr);
  if (keys.length === 1 && (FUNCTIONS as readonly string[]).includes(keys[0]!)) {
    const arg = expr[keys[0]!];
    switch (keys[0] as (typeof FUNCTIONS)[number]) {
      case '$literal':
        return arg;
      case '$number': {
        const n = Number(resolveExpr(arg, scope) ?? 0);
        return Number.isFinite(n) ? n : 0;
      }
      case '$string':
        return toText(resolveExpr(arg, scope));
      case '$join': {
        const [list, sep] = Array.isArray(arg) ? arg : [arg, ', '];
        const v = resolveExpr(list, scope);
        return Array.isArray(v) ? v.map(toText).join(typeof sep === 'string' ? sep : ', ') : toText(v);
      }
      case '$if': {
        const [c, a, b] = Array.isArray(arg) ? arg : [];
        return evaluate(c as Condition, scope) ? resolveExpr(a, scope) : resolveExpr(b, scope);
      }
      case '$count': {
        const v = resolveExpr(arg, scope);
        return Array.isArray(v) ? v.length : isRecord(v) ? Object.keys(v).length : 0;
      }
      case '$concat': {
        const out: unknown[] = [];
        for (const part of Array.isArray(arg) ? arg : [arg]) {
          const v = resolveExpr(part, scope);
          if (Array.isArray(v)) out.push(...v);
          else if (v !== undefined && v !== null) out.push(v);
        }
        return out;
      }
      case '$merge': {
        const out: Record<string, unknown> = {};
        for (const part of Array.isArray(arg) ? arg : [arg]) {
          const v = resolveExpr(part, scope);
          if (isRecord(v)) for (const [k, x] of Object.entries(v)) if (x !== undefined) out[k] = x;
        }
        return out;
      }
    }
  }
  return Object.fromEntries(Object.entries(expr).map(([k, e]) => [k, resolveExpr(e, scope)]));
}

/** Text form of a value for interpolation: nothing for undefined/null, lists joined with ", ", objects as JSON. */
export function toText(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (Array.isArray(v)) return v.map(toText).join(', ');
  if (typeof v === 'object') {
    try {
      return JSON.stringify(v);
    } catch {
      return '';
    }
  }
  return String(v);
}

const TOKEN_RE = /\{(\$[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_-]+|\[\d+\])*)\}/g;

/** Replaces every `{$ref}` in a text with the text form of the referenced value. */
export function interpolate(text: string, scope: Scope): string {
  return text.replace(TOKEN_RE, (_m, ref: string) => toText(resolveReference(ref, scope)));
}

/** Structural equality of JSON-like values (key order does not matter). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => deepEqual(x, b[i]));
  }
  if (isRecord(a) && isRecord(b)) {
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    return ka.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k]));
  }
  return false;
}

/** Orders two numbers or two strings; anything else is not comparable. */
function compare(a: unknown, b: unknown): number | undefined {
  if (typeof a === 'number' && typeof b === 'number' && !Number.isNaN(a) && !Number.isNaN(b))
    return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  return undefined;
}

const pair = (v: unknown, scope: Scope): [unknown, unknown] | undefined =>
  Array.isArray(v) && v.length === 2 ? [resolveExpr(v[0], scope), resolveExpr(v[1], scope)] : undefined;

/**
 * Evaluates a condition. Total: a malformed condition is false, incomparable operands make lt/lte/gt/gte false,
 * and nothing throws. `anyCheck` looks at the `checks` list of the scope (`$checks`).
 */
export function evaluate(c: Condition, scope: Scope): boolean {
  try {
    return evaluateUnsafe(c, scope);
  } catch {
    return false;
  }
}

function evaluateUnsafe(c: unknown, scope: Scope): boolean {
  if (typeof c === 'boolean') return c;
  if (!isRecord(c)) return false;
  const keys = Object.keys(c);
  if (keys.length !== 1) return false;
  const key = keys[0]!;
  const arg = c[key];
  switch (key) {
    case 'eq':
    case 'ne': {
      const p = pair(arg, scope);
      if (!p) return false;
      return key === 'eq' ? deepEqual(p[0], p[1]) : !deepEqual(p[0], p[1]);
    }
    case 'lt':
    case 'lte':
    case 'gt':
    case 'gte': {
      const p = pair(arg, scope);
      const r = p ? compare(p[0], p[1]) : undefined;
      if (r === undefined) return false;
      return key === 'lt' ? r < 0 : key === 'lte' ? r <= 0 : key === 'gt' ? r > 0 : r >= 0;
    }
    case 'in': {
      const p = pair(arg, scope);
      return !!p && Array.isArray(p[1]) && p[1].some((x) => deepEqual(p[0], x));
    }
    case 'exists': {
      const v = resolveExpr(arg, scope);
      return v !== undefined && v !== null;
    }
    case 'all':
      return Array.isArray(arg) && arg.every((x) => evaluateUnsafe(x, scope));
    case 'any':
      return Array.isArray(arg) && arg.some((x) => evaluateUnsafe(x, scope));
    case 'not':
      return !evaluateUnsafe(arg, scope);
    case 'anyCheck': {
      const checks = scope.checks;
      return Array.isArray(checks) && checks.some((x) => isRecord(x) && x.status === arg);
    }
    default:
      return false;
  }
}

/** True for an object that is shaped like a condition (exactly one condition operator key), or a boolean. */
export function isCondition(v: unknown): v is Condition {
  if (typeof v === 'boolean') return true;
  if (!isRecord(v)) return false;
  const keys = Object.keys(v);
  return keys.length === 1 && (CONDITION_KEYS as readonly string[]).includes(keys[0]!);
}

/** A condition, or else a value expression read as a boolean (for fields such as requiresSecondApproval). */
export function truthy(v: unknown, scope: Scope): boolean {
  return isCondition(v) ? evaluate(v, scope) : Boolean(resolveExpr(v, scope));
}
