import { redact, type FieldSensitivity } from '@necro/book-of-the-dead';
import { redactDeep, type Approval } from '@necro/gatekeeper';

export const AGENT_STATEMENT_LABEL = 'Agent statement (untrusted)';

const isSensitive = (s: FieldSensitivity | undefined) => s === 'personal' || s === 'secret';

export interface ParameterRow {
  name: string;
  proposed: unknown;
  /** Value that will be executed (proposed + corrections). */
  approved: unknown;
  sensitive: boolean;
  corrected: boolean;
}

/** What the approval screen and the JSON API show. Sensitive fields are masked; the agent's words are labelled data. */
export interface ApprovalView {
  id: string;
  system: string;
  tool: string;
  status: Approval['status'] | 'expired';
  principal: string;
  createdAt: string;
  expiresAt: string;
  decidedAt?: string;
  requiresSecondApproval: boolean;
  /** True when a first approver decided and a second, different person must confirm. */
  awaitingSecondApproval: boolean;
  approver?: string;
  secondApprover?: string;
  reason?: string;
  parameters: ParameterRow[];
  params: Record<string, unknown>;
  approvedParams: Record<string, unknown>;
  corrections: Approval['corrections'];
  dryRun?: unknown;
  checks: unknown[];
  evidence: Record<string, unknown>;
  agentStatement?: { label: string; text: string };
}

export function approvalView(a: Approval, expired: boolean): ApprovalView {
  const current = a.approvedParams ?? a.params;
  const params = redact(a.params, a.sensitivity);
  const approvedParams = redact(current, a.sensitivity);
  const evidence = (redactDeep(a.evidence ?? {}, a.sensitivity) ?? {}) as Record<string, unknown>;
  return {
    id: a.id,
    system: a.system,
    tool: a.tool,
    status: a.status === 'pending' && expired ? 'expired' : a.status,
    principal: a.principal,
    createdAt: a.createdAt,
    expiresAt: a.expiresAt,
    ...(a.decidedAt ? { decidedAt: a.decidedAt } : {}),
    requiresSecondApproval: a.requiresSecondApproval,
    awaitingSecondApproval: a.status === 'pending' && Boolean(a.approver),
    ...(a.approver ? { approver: a.approver } : {}),
    ...(a.secondApprover ? { secondApprover: a.secondApprover } : {}),
    ...(a.reason ? { reason: a.reason } : {}),
    parameters: Object.keys(a.params).map((name) => ({
      name,
      proposed: params[name],
      approved: approvedParams[name],
      sensitive: isSensitive(a.sensitivity[name]),
      corrected: a.corrections.some((c) => c.field === name),
    })),
    params,
    approvedParams,
    corrections: a.corrections.map((c) => {
      const r = redact(
        { proposed: c.proposed, approved: c.approved },
        {
          proposed: a.sensitivity[c.field],
          approved: a.sensitivity[c.field],
        },
      );
      return { field: c.field, proposed: r.proposed, approved: r.approved };
    }),
    ...(a.dryRun !== undefined ? { dryRun: redactDeep(a.dryRun, a.sensitivity) } : {}),
    checks: Array.isArray(evidence.checks) ? evidence.checks : [],
    evidence,
    ...(a.intent ? { agentStatement: { label: AGENT_STATEMENT_LABEL, text: a.intent } } : {}),
  };
}

/** How a value is shown in a form field and compared with the submitted text. */
export function formValue(v: unknown): string {
  if (v === null || v === undefined) return '';
  return typeof v === 'string' ? v : JSON.stringify(v);
}

export type Parsed = { ok: true; value: unknown } | { ok: false; message: string };

/** Turns a submitted form field back into the type of the proposed value. */
export function parseFormValue(field: string, proposed: unknown, raw: string): Parsed {
  if (typeof proposed === 'string') return { ok: true, value: raw };
  if (typeof proposed === 'number') {
    const n = Number(raw.trim());
    return raw.trim() !== '' && Number.isFinite(n)
      ? { ok: true, value: n }
      : { ok: false, message: `${field} needs a number, for example 13.05.` };
  }
  if (typeof proposed === 'boolean') {
    if (raw === 'true' || raw === 'false') return { ok: true, value: raw === 'true' };
    return { ok: false, message: `${field} must be true or false.` };
  }
  if (proposed === null || proposed === undefined) return { ok: true, value: raw === '' ? proposed : raw };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false, message: `${field} must be valid JSON.` };
  }
}

export type CorrectionCheck = { ok: true; corrections: Record<string, unknown> } | { ok: false; message: string };

/**
 * Keeps only values that differ from what would be executed now, and refuses unknown or sensitive fields
 * (sensitive values are masked on the screen, so they cannot be reviewed or changed there).
 */
export function checkCorrections(a: Approval, input: Record<string, unknown>): CorrectionCheck {
  const current = a.approvedParams ?? a.params;
  const out: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(input)) {
    if (!Object.hasOwn(a.params, field))
      return {
        ok: false,
        message: `${field} is not a parameter of this request. Only listed parameters can be corrected.`,
      };
    if (JSON.stringify(current[field]) === JSON.stringify(value)) continue;
    if (isSensitive(a.sensitivity[field]))
      return {
        ok: false,
        message: `${field} is sensitive and cannot be changed on this screen. Reject and ask for a new request.`,
      };
    out[field] = value;
  }
  return { ok: true, corrections: out };
}
