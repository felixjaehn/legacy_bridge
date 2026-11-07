import { canonicalJson, type BookOfTheDead, type FieldSensitivity } from '@necro/book-of-the-dead';
import {
  PolicyEngine,
  type Approval,
  type ApprovalStore,
  type Decision,
  type KillSwitch,
  type RateLimiter,
} from '@necro/gatekeeper';
import {
  findPlaceholders,
  labelFor,
  maskForDisplay,
  parsePlaceholder,
  wholeValueLabel,
  type MappingLookup,
  type PiiGuard,
} from '@necro/pii-guard';
import type { DemoUser } from './users.ts';

/**
 * Sensitive values on the approval screen: masked display of placeholders (resolved server-side through the PII
 * guard), the audited reveal of one value behind the Cedar action `revealSensitive`, and corrections of sensitive
 * fields that are stored as placeholders, so neither the approval file nor the Book of the Dead holds clear values.
 */

export const isSensitiveLevel = (s: FieldSensitivity | undefined) => s === 'personal' || s === 'secret';

/** A string that is exactly one placeholder, e.g. "[[IBAN_20c2]]". */
export const isPlaceholder = (v: unknown): v is string => typeof v === 'string' && !!parsePlaceholder(v);

/** Declared personal/secret, or carrying placeholders (the PII guard found personal data in the agent's value). */
export function isSensitiveParam(a: Pick<Approval, 'params' | 'sensitivity'>, field: string): boolean {
  const v = a.params[field];
  return isSensitiveLevel(a.sensitivity[field]) || (typeof v === 'string' && findPlaceholders(v).length > 0);
}

/** Reference of a sensitive value the agent sent in clear (not as a placeholder). */
export const paramRef = (field: string) => `param:${field}`;
const PARAM_REF_RE = /^param:([A-Za-z_][A-Za-z0-9_.-]{0,99})$/;

/** A sensitive value as the screen shows it. Never contains the clear value. */
export interface MaskedValue {
  /** What the reveal action sends: the placeholder, or `param:<name>` for a value the agent sent in clear. */
  ref: string;
  /** Category label, e.g. IBAN, EMAIL, PERSON. */
  label: string;
  /** e.g. `DE89 **** **** **** 3000`. */
  masked: string;
  /** ok: masked real value; unknown: the PII guard does not know the placeholder; shredded: subject erased. */
  state: 'ok' | 'unknown' | 'shredded';
}

/** Looks a placeholder of this approval up (the session that minted it). */
export type PlaceholderLookup = (placeholder: string) => MappingLookup;

export const noLookup: PlaceholderLookup = () => ({ status: 'unknown' });

export function approvalLookup(guard: Pick<PiiGuard, 'lookup'>, a: Pick<Approval, 'piiSession'>): PlaceholderLookup {
  return (placeholder) => (a.piiSession ? guard.lookup(a.piiSession, placeholder) : { status: 'unknown' });
}

const clearLabel = (value: unknown, sensitivity: FieldSensitivity | undefined) =>
  (typeof value === 'string' ? wholeValueLabel(value) : undefined) ?? labelFor(undefined, sensitivity ?? 'personal');

/** Masks the placeholders of one approval, each looked up once per request. */
export class Masker {
  private readonly cache = new Map<string, MaskedValue>();

  constructor(private readonly lookup: PlaceholderLookup) {}

  placeholder(ph: string): MaskedValue {
    const hit = this.cache.get(ph);
    if (hit) return hit;
    const label = parsePlaceholder(ph)?.label ?? 'PII';
    let r: MappingLookup;
    try {
      r = this.lookup(ph);
    } catch {
      r = { status: 'unknown' };
    }
    const m: MaskedValue =
      r.status === 'ok'
        ? { ref: ph, label, masked: maskForDisplay(r.record.value, label), state: 'ok' }
        : { ref: ph, label, masked: ph, state: r.status };
    this.cache.set(ph, m);
    return m;
  }

  /** A sensitive parameter value the agent sent in clear. */
  clear(field: string, value: unknown, sensitivity: FieldSensitivity | undefined): MaskedValue {
    const label = clearLabel(value, sensitivity);
    return { ref: paramRef(field), label, masked: maskForDisplay(value, label), state: 'ok' };
  }

  /** Every placeholder inside the strings of a value replaced by its masked form (for dry runs, evidence, text). */
  text<T>(value: T): T {
    const walk = (v: unknown): unknown => {
      if (typeof v === 'string') {
        const found = findPlaceholders(v);
        if (!found.length) return v;
        let out = '';
        let at = 0;
        for (const f of found) {
          const m = this.placeholder(f.placeholder);
          out += v.slice(at, f.start) + (m.state === 'ok' ? m.masked : f.placeholder);
          at = f.end;
        }
        return out + v.slice(at);
      }
      if (Array.isArray(v)) return v.map(walk);
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
      return v;
    };
    return walk(value) as T;
  }
}

/** Where a revealable value sits in an approval, and its clear value when the agent sent it in clear. */
interface RefInfo {
  path: string;
  label: string;
  clear?: { value: unknown };
}

/** Every revealable value of an approval: placeholders anywhere, sensitive parameters sent in clear. */
export function approvalRefs(a: Approval): Map<string, RefInfo> {
  const refs = new Map<string, RefInfo>();
  const add = (ref: string, info: RefInfo) => {
    if (!refs.has(ref)) refs.set(ref, info);
  };
  const scan = (v: unknown, path: string): void => {
    if (typeof v === 'string')
      for (const f of findPlaceholders(v))
        add(f.placeholder, { path, label: parsePlaceholder(f.placeholder)?.label ?? 'PII' });
    else if (Array.isArray(v)) v.forEach((x, i) => scan(x, `${path}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) scan(x, `${path}.${k}`);
  };
  for (const [k, v] of Object.entries(a.params)) {
    if (!isPlaceholder(v) && isSensitiveLevel(a.sensitivity[k]) && v !== null && v !== undefined && v !== '')
      add(paramRef(k), { path: `params.${k}`, label: clearLabel(v, a.sensitivity[k]), clear: { value: v } });
    else scan(v, `params.${k}`);
  }
  scan(a.approvedParams ?? {}, 'approvedParams');
  a.corrections.forEach((c, i) => scan({ proposed: c.proposed, approved: c.approved }, `corrections[${i}]`));
  if (a.dryRun !== undefined) scan(a.dryRun, 'dryRun');
  if (a.evidence) scan(a.evidence, 'evidence');
  if (a.intent) scan(a.intent, 'intent');
  return refs;
}

// ---------------------------------------------------------------------------------------------------------------
// Reveal

export interface RevealDeps {
  book: BookOfTheDead;
  engine: PolicyEngine;
  piiGuard: Pick<PiiGuard, 'lookup' | 'fingerprint'>;
  killSwitch: Pick<KillSwitch, 'state'>;
  approvals: Pick<ApprovalStore, 'isExpired'>;
  limiter?: RateLimiter;
}

/**
 * A request is open while a decision or its execution is still ahead: pending, or approved but not yet executed.
 * Reveals exist to support that decision, so closed requests (rejected, executed, expired) refuse them.
 */
export function closedReason(deps: Pick<RevealDeps, 'approvals'>, a: Approval): string | undefined {
  if (a.status === 'rejected' || a.status === 'consumed')
    return `approval ${a.id} is already ${a.status}, so its values can no longer be revealed. Reveals only support open decisions.`;
  if (deps.approvals.isExpired(a))
    return `approval ${a.id} expired at ${a.expiresAt}, so its values can no longer be revealed. Reveals only support open decisions.`;
  return undefined;
}

export type RevealResult =
  | { ok: true; ref: string; label: string; field: string; value: string; notice: string }
  | { ok: false; status: 400 | 403 | 404 | 410 | 429 | 503; message: string };

/** The Cedar principal of a person on the approval screen: their roles are their groups. */
export const screenPrincipal = (user: DemoUser) => ({ id: user.id, groups: [...user.roles] });

/** May this person reveal values of this request? Asks Cedar only (nothing is recorded, nothing is revealed). */
export function mayReveal(deps: Pick<RevealDeps, 'engine' | 'killSwitch'>, user: DemoUser, a: Approval): Decision {
  const kill = deps.killSwitch.state();
  return deps.engine.decide({
    principal: screenPrincipal(user),
    action: 'revealSensitive',
    system: a.system,
    tool: a.tool,
    context: { ...PolicyEngine.emptyContext(), toolKilled: kill.tools.includes(a.tool) },
  });
}

const asText = (v: unknown) => (typeof v === 'string' ? v : canonicalJson(v ?? null));

/**
 * Reveals one sensitive value of an approval to a signed-in person. Cedar (`revealSensitive`, default deny) decides;
 * every attempt that names a well-formed reference is recorded in the Book of the Dead (who, when, which approval
 * and field, category, placeholder or fingerprint, policy), never the value. No entry, no reveal (fail-closed).
 */
export function revealValue(deps: RevealDeps, user: DemoUser, a: Approval, ref: unknown): RevealResult {
  if (typeof ref !== 'string' || !(parsePlaceholder(ref) || PARAM_REF_RE.test(ref)))
    return {
      ok: false,
      status: 400,
      message: 'Send the reference of one masked value, e.g. {"ref":"[[IBAN_20c2]]"} or {"ref":"param:IBAN"}.',
    };
  const info = approvalRefs(a).get(ref);
  const label = info?.label ?? parsePlaceholder(ref)?.label ?? 'PII';
  const field = info?.path ?? '(not part of this approval)';
  const reference = info?.clear
    ? { fingerprint: deps.piiGuard.fingerprint(info.clear.value ?? null) }
    : { placeholder: ref };

  const record = (decision: Decision, message: string) =>
    deps.book.append({
      kind: 'event',
      correlationId: a.correlationId,
      principal: user.id,
      tool: a.tool,
      system: a.system,
      decision,
      data: {
        type: decision.effect === 'allow' ? 'pii-revealed' : 'pii-reveal-denied',
        approvalId: a.id,
        field,
        category: label,
        ...reference,
        by: user.id,
        message,
      },
    });

  const deny = (status: 403 | 404 | 410 | 429, policies: string[], reason: string): RevealResult => {
    try {
      record({ effect: 'deny', policies, reason }, `reveal of ${label} at ${field} refused for ${user.id}: ${reason}`);
    } catch (e) {
      return {
        ok: false,
        status: 503,
        message: `Not revealed. The refused attempt could not be recorded in the Book of the Dead (${(e as Error).message}). Try again later.`,
      };
    }
    return { ok: false, status, message: `Not revealed: ${reason}` };
  };

  // Every attempt costs a token, also probing with references of other requests.
  const limit = deps.limiter?.take(user.id, 'reveal-sensitive');
  if (limit && !limit.ok) return deny(429, ['rate-limit'], `${limit.message}.`);
  if (!info)
    return deny(404, [], `${ref} is not part of approval ${a.id}. Only values shown on this approval can be revealed.`);
  const closed = closedReason(deps, a);
  if (closed) return deny(410, ['approval-closed'], closed);
  const decision = mayReveal(deps, user, a);
  if (decision.effect !== 'allow')
    return deny(
      403,
      decision.policies,
      `${user.id} may not reveal sensitive values of ${a.tool} (${decision.reason ?? 'denied'}). Ask an administrator for a Cedar permit on the action revealSensitive, or decide on the masked value.`,
    );

  let value: unknown;
  if (info.clear) value = info.clear.value;
  else {
    let r: MappingLookup;
    try {
      r = deps.piiGuard.lookup(a.piiSession ?? '', ref);
    } catch {
      r = { status: 'unknown' };
    }
    if (r.status === 'shredded')
      return deny(
        410,
        [...decision.policies, 'pii-guard'],
        `${ref} belongs to a data subject whose personal data was erased (crypto-shredded). Reject the request if the value is needed.`,
      );
    if (r.status !== 'ok')
      return deny(
        404,
        [...decision.policies, 'pii-guard'],
        `the PII guard does not know ${ref} for this request, so its value cannot be shown. Reject the request and ask for a new one.`,
      );
    value = r.record.value;
  }

  try {
    record(decision, `${user.id} revealed the ${label} value at ${field} of approval ${a.id}`);
  } catch (e) {
    return {
      ok: false,
      status: 503,
      message: `Not revealed: the reveal could not be recorded in the Book of the Dead (${(e as Error).message}). No entry, no reveal. Try again later.`,
    };
  }
  return {
    ok: true,
    ref,
    label,
    field,
    value: asText(value),
    notice: `Revealed ${label} at ${field}. This reveal is recorded in the Book of the Dead with your name; the value itself is not recorded.`,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Corrections of sensitive fields

export type ProtectResult = { ok: true; corrections: Record<string, unknown> } | { ok: false; message: string };

/**
 * Turns the approver's corrections of sensitive fields into placeholders of the request's PII session (same data
 * subject as the agent's value when known), so the approval file and the chain record "agent proposed [[IBAN_a]],
 * human set [[IBAN_b]]". Non-sensitive corrections pass unchanged.
 */
export function protectCorrections(
  guard: Pick<PiiGuard, 'lookup' | 'pseudonymiseFor'>,
  a: Approval,
  input: Record<string, unknown>,
): ProtectResult {
  const out: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(input)) {
    if (!Object.hasOwn(a.params, field) || !isSensitiveParam(a, field)) {
      out[field] = value;
      continue;
    }
    if (value === null || value === undefined || value === '')
      return { ok: false, message: `Enter a value for ${field}, or leave it out to keep the agent's value.` };
    if (!a.piiSession)
      return {
        ok: false,
        message: `${field} is sensitive, but this request has no PII session to store a corrected value. Reject it and ask for a new request.`,
      };
    if (isPlaceholder(value)) {
      if (guard.lookup(a.piiSession, value).status !== 'ok')
        return {
          ok: false,
          message: `${field}: ${value} was not issued for this request. Enter the value itself, it is stored as a placeholder.`,
        };
      out[field] = value;
      continue;
    }
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean')
      return { ok: false, message: `${field} needs a single value (text or number).` };
    const proposed = a.params[field];
    let proposedLabel: string | undefined;
    let subject: string | undefined;
    if (isPlaceholder(proposed)) {
      proposedLabel = parsePlaceholder(proposed)?.label;
      const r = guard.lookup(a.piiSession, proposed);
      if (r.status === 'ok') subject = r.record.subject;
    }
    const label =
      (typeof value === 'string' ? wholeValueLabel(value) : undefined) ??
      proposedLabel ??
      labelFor(undefined, a.sensitivity[field] ?? 'personal');
    try {
      out[field] = guard.pseudonymiseFor(a.piiSession, value, label, subject);
    } catch (e) {
      return {
        ok: false,
        message: `${field} could not be stored safely (${(e as Error).message}). Nothing was decided; try again.`,
      };
    }
  }
  return { ok: true, corrections: out };
}
