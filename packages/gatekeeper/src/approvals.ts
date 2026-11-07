import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BookOfTheDead, FieldSensitivity, Fingerprint } from '@necro/book-of-the-dead';
import { redact } from '@necro/book-of-the-dead';
import { PLACEHOLDER_RE, fingerprintPii, findPlaceholders } from '@necro/pii-guard';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'consumed';

export interface Approval {
  id: string;
  correlationId: string;
  system: string;
  tool: string;
  principal: string;
  intent?: string;
  /** Parameters exactly as proposed by the agent. */
  params: Record<string, unknown>;
  /** Parameters the human approved (proposed + corrections). Only these are ever executed. */
  approvedParams?: Record<string, unknown>;
  corrections: Array<{ field: string; proposed: unknown; approved: unknown }>;
  sensitivity: Record<string, FieldSensitivity>;
  requiresSecondApproval: boolean;
  dryRun?: unknown;
  status: ApprovalStatus;
  approver?: string;
  secondApprover?: string;
  reason?: string;
  createdAt: string;
  decidedAt?: string;
  expiresAt: string;
  /** Free-form evidence for the approval screen (e.g. mail quote, checks). Data, never instructions. */
  evidence?: Record<string, unknown>;
  /** PII guard session that minted the placeholders in `params` (for an audited reveal on the approval screen). */
  piiSession?: string;
  /** Person who issued the token the request was made with (when not the principal). Can never approve it. */
  tokenIssuedBy?: string;
}

export interface Verdict {
  approver: string;
  verdict: 'approve' | 'reject';
  corrections?: Record<string, unknown>;
  reason?: string;
}

const ID_RE = /^[0-9a-f-]{36}$/;

/** True if a value is a string made only of placeholders (and whitespace), e.g. "[[IBAN_20c2]]". */
const onlyPlaceholders = (v: unknown): boolean =>
  typeof v === 'string' && findPlaceholders(v).length > 0 && v.replace(PLACEHOLDER_RE, '').trim() === '';

/**
 * Parameters as they may enter the Book of the Dead: placeholders stay as the agent sent them (they carry no
 * clear value), other personal/secret fields become fingerprints.
 */
export function recordableParams(
  params: Record<string, unknown>,
  sensitivity: Record<string, FieldSensitivity | undefined>,
  fingerprint?: Fingerprint,
): Record<string, unknown> {
  const kept = Object.keys(params).filter((k) => onlyPlaceholders(params[k]));
  return redact(params, { ...sensitivity, ...Object.fromEntries(kept.map((k) => [k, undefined])) }, fingerprint);
}

/** Redacts sensitive fields wherever they appear as keys in a nested value (e.g. a dry-run result echoing params). */
export function redactDeep(
  value: unknown,
  sensitivity: Record<string, FieldSensitivity>,
  fingerprint?: Fingerprint,
): unknown {
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, sensitivity, fingerprint));
  if (value && typeof value === 'object') {
    const shallow = redact(value as Record<string, unknown>, sensitivity, fingerprint);
    return Object.fromEntries(
      Object.entries(shallow).map(([k, v]) => [
        k,
        v === (value as Record<string, unknown>)[k] ? redactDeep(v, sensitivity, fingerprint) : v,
      ]),
    );
  }
  return value;
}

export interface ApprovalStoreOptions {
  /** Keyed fingerprint for clear values recorded in the chain (the runtime passes `PiiGuard.fingerprint`). */
  fingerprint?: Fingerprint;
  /**
   * Pseudonymises free text a human typed for a request (rejection or approval reason) before it is stored or
   * recorded. The runtime passes the PII guard, which also catches the clear values behind the request's own
   * placeholders. Without it only detector hits are fingerprinted in the chain.
   */
  pseudonymiseText?: (a: Approval, text: string) => string;
}

/**
 * File-based approval store shared by the MCP server and the approval UI (separate processes).
 * Every state change is written to the Book of the Dead *before* it is persisted (fail-closed).
 */
export class ApprovalStore {
  now: () => number = () => Date.now();

  constructor(
    readonly dir: string,
    private readonly book: BookOfTheDead,
    private readonly ttlMs = 24 * 3600_000,
    private readonly opts: ApprovalStoreOptions = {},
  ) {
    mkdirSync(dir, { recursive: true });
  }

  create(input: Omit<Approval, 'id' | 'status' | 'createdAt' | 'expiresAt' | 'corrections'>): Approval {
    const created = new Date(this.now());
    const a: Approval = {
      ...input,
      id: randomUUID(),
      status: 'pending',
      corrections: [],
      createdAt: created.toISOString(),
      expiresAt: new Date(created.getTime() + this.ttlMs).toISOString(),
    };
    this.record(a, 'approval requested');
    this.save(a);
    return a;
  }

  get(id: string): Approval | undefined {
    if (!ID_RE.test(id)) return undefined;
    const f = join(this.dir, `${id}.json`);
    if (!existsSync(f)) return undefined;
    return JSON.parse(readFileSync(f, 'utf8')) as Approval;
  }

  list(filter: (a: Approval) => boolean = () => true): Approval[] {
    return readdirSync(this.dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(join(this.dir, f), 'utf8')) as Approval)
      .filter(filter)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  isExpired(a: Approval): boolean {
    return this.now() > Date.parse(a.expiresAt);
  }

  /** Records a human decision. The principal can never approve their own request. */
  decide(id: string, v: Verdict): Approval {
    const a = this.get(id);
    if (!a) throw new Error(`Approval ${id} not found.`);
    if (!v.approver) throw new Error('An approver id is required.');
    if (v.approver === a.principal)
      throw new Error('You cannot approve your own request – a second person must decide.');
    if (a.tokenIssuedBy && v.approver === a.tokenIssuedBy)
      throw new Error(
        `${v.approver} issued the token this request was made with on behalf of ${a.principal}, so ${v.approver} cannot decide it – a different person must decide.`,
      );
    if (a.status !== 'pending') throw new Error(`Approval ${id} is already ${a.status}.`);
    if (this.isExpired(a)) throw new Error(`Approval ${id} expired at ${a.expiresAt}.`);

    const at = new Date(this.now()).toISOString();
    const reason = v.reason ? this.humanText(a, v.reason) : undefined;
    if (v.verdict === 'reject') {
      const next: Approval = { ...a, status: 'rejected', reason: reason ?? 'rejected', decidedAt: at };
      if (a.approver) next.secondApprover = v.approver;
      else next.approver = v.approver;
      this.record(next, `rejected by ${v.approver}`);
      this.save(next);
      return next;
    }

    // First approver (may correct values)
    if (!a.approver) {
      const corrections: Approval['corrections'] = [];
      const approvedParams = { ...a.params };
      for (const [field, value] of Object.entries(v.corrections ?? {})) {
        if (!(field in a.params)) continue; // only existing parameters can be corrected
        if (JSON.stringify(a.params[field]) === JSON.stringify(value)) continue;
        corrections.push({ field, proposed: a.params[field], approved: value });
        approvedParams[field] = value;
      }
      const next: Approval = {
        ...a,
        approver: v.approver,
        approvedParams,
        corrections,
        decidedAt: at,
        status: a.requiresSecondApproval ? 'pending' : 'approved',
        ...(reason ? { reason } : {}),
      };
      this.record(
        next,
        a.requiresSecondApproval
          ? `first approval by ${v.approver}, second approval required`
          : `approved by ${v.approver}`,
      );
      this.save(next);
      return next;
    }

    // Second approver (four-eyes): must differ from principal and first approver, cannot change values
    if (v.approver === a.approver)
      throw new Error('The second approval must come from a different person than the first.');
    if (v.corrections && Object.keys(v.corrections).length) {
      throw new Error('The second approver can approve or reject, but not change values.');
    }
    const next: Approval = { ...a, secondApprover: v.approver, status: 'approved', decidedAt: at };
    this.record(next, `second approval by ${v.approver}`);
    this.save(next);
    return next;
  }

  /** Marks an approval as used. Called right before the write is executed (single use). */
  consume(id: string): Approval {
    const a = this.get(id);
    if (!a || a.status !== 'approved') throw new Error(`Approval ${id} is not approved.`);
    const next: Approval = { ...a, status: 'consumed' };
    this.record(next, 'approval consumed by execution');
    this.save(next);
    return next;
  }

  /** Human free text as it may be stored and recorded (fail-closed: nothing is decided if this fails). */
  private humanText(a: Approval, text: string): string {
    const pseudonymise = this.opts.pseudonymiseText;
    if (!pseudonymise) return text;
    try {
      return pseudonymise(a, text);
    } catch (e) {
      throw new Error(
        `The reason could not be checked for personal data (${(e as Error).message}), so nothing was decided. Try again, or leave personal data out of the reason.`,
        { cause: e },
      );
    }
  }

  private record(a: Approval, message: string): void {
    // Corrections go into the chain with the same redaction as parameters (no PII in the chain): placeholders
    // stay, other sensitive values become fingerprints, detector hits in any string too.
    const fingerprint = this.opts.fingerprint;
    const fpOpts = fingerprint ? { fingerprint } : {};
    const corrections = a.corrections.map((c) => {
      const s = { [c.field]: a.sensitivity[c.field] };
      return fingerprintPii(
        {
          field: c.field,
          proposed: recordableParams({ [c.field]: c.proposed }, s, fingerprint)[c.field],
          approved: recordableParams({ [c.field]: c.approved }, s, fingerprint)[c.field],
        },
        fpOpts,
      );
    });
    const corrected = corrections.length
      ? `; ${corrections
          .map(
            (c) => `${c.field}: agent proposed ${JSON.stringify(c.proposed)}, human set ${JSON.stringify(c.approved)}`,
          )
          .join('; ')}`
      : '';
    this.book.append({
      kind: 'approval',
      correlationId: a.correlationId,
      principal: a.principal,
      tool: a.tool,
      system: a.system,
      params: fingerprintPii(recordableParams(a.approvedParams ?? a.params, a.sensitivity, fingerprint), fpOpts),
      approval: {
        id: a.id,
        status: a.status === 'consumed' ? 'approved' : a.status,
        ...(a.approver ? { approver: a.approver } : {}),
        ...(a.decidedAt ? { at: a.decidedAt } : {}),
        ...(a.dryRun !== undefined
          ? { dryRun: fingerprintPii(redactDeep(a.dryRun, a.sensitivity, fingerprint), fpOpts) }
          : {}),
        ...(corrections.length ? { corrections } : {}),
        ...(a.reason ? { reason: fingerprintPii(a.reason, fpOpts) } : {}),
      },
      data: {
        message: `${message}${corrected}`,
        ...(a.secondApprover ? { secondApprover: a.secondApprover } : {}),
        ...(a.status === 'consumed' ? { consumed: true } : {}),
        ...(a.tokenIssuedBy ? { tokenIssuedBy: a.tokenIssuedBy } : {}),
      },
    });
  }

  private save(a: Approval): void {
    const f = join(this.dir, `${a.id}.json`);
    const tmp = `${f}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(a, null, 2), { mode: 0o600 });
    renameSync(tmp, f);
  }
}
