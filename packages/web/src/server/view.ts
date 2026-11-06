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
  /** Business view of the change (one position), when the app provided `evidence.summary`. */
  summary?: SummaryView;
}

/**
 * Optional business summary an app puts into `evidence.summary` (server-computed, e.g. by Price Ghost from the
 * target system, never taken from the agent). Values are rendered as text only.
 */
export interface ChangeSummary {
  /** e.g. Supplier, Material, Plant, Info record. */
  position: Array<{ label: string; value: string }>;
  /** Current value as text, e.g. "12.50 EUR / 100 PC". */
  oldValue?: string;
  /** Parameter holding the new value; the approver can correct it. `unit` may reference params as {Name}. */
  newValue: { field: string; label?: string; unit?: string };
  /** Deviation of the new value per unit against the current value per unit. */
  deviation?: { currentPerUnit: number; threshold: number; perUnitField?: string };
  /** Parameter holding the start date; the approver can correct it. */
  validFrom?: { field: string };
}

export interface QuoteItem {
  field: string;
  value: string;
  quote: string;
}

export interface SummaryView {
  position: Array<{ label: string; value: string }>;
  oldValue?: string;
  newField: string;
  newLabel: string;
  proposedNew: string;
  approvedNew: string;
  unit: string;
  corrected: boolean;
  deviation?: { ratio: number; text: string; threshold: number; aboveThreshold: boolean };
  validFromField?: string;
  proposedValidFrom?: string;
  validFrom?: string;
  /** Distinct source sentences with every value to highlight. */
  sources: Array<{ quote: string; values: string[] }>;
}

export const isQuote = (q: unknown): q is QuoteItem => {
  const x = q as Partial<QuoteItem> | null;
  return !!x && typeof x.field === 'string' && typeof x.value === 'string' && typeof x.quote === 'string';
};

function isSummary(s: unknown): s is ChangeSummary {
  const x = s as Partial<ChangeSummary> | null;
  return (
    !!x &&
    Array.isArray(x.position) &&
    x.position.every((p) => p && typeof p.label === 'string' && typeof p.value === 'string') &&
    !!x.newValue &&
    typeof x.newValue.field === 'string' &&
    (x.oldValue === undefined || typeof x.oldValue === 'string') &&
    (x.deviation === undefined ||
      (typeof x.deviation.currentPerUnit === 'number' && typeof x.deviation.threshold === 'number')) &&
    (x.validFrom === undefined || typeof x.validFrom.field === 'string')
  );
}

/** The summary of an approval as stored by the app, if it has a valid one. */
export function changeSummary(a: Pick<Approval, 'evidence'>): ChangeSummary | undefined {
  const s = a.evidence?.summary;
  return isSummary(s) ? s : undefined;
}

const pct = (r: number) => `${r >= 0 ? '+' : ''}${(r * 100).toFixed(1)} %`;

/** Deviation of `params` against the summary's current value; undefined when it cannot be computed. */
export function deviationOf(
  s: ChangeSummary,
  params: Record<string, unknown>,
): { ratio: number; aboveThreshold: boolean } | undefined {
  if (!s.deviation) return undefined;
  const value = Number(params[s.newValue.field]);
  const per = s.deviation.perUnitField ? Number(params[s.deviation.perUnitField]) : 1;
  if (!Number.isFinite(value) || !Number.isFinite(per) || per <= 0 || s.deviation.currentPerUnit <= 0)
    return { ratio: Number.POSITIVE_INFINITY, aboveThreshold: true };
  const ratio = value / per / s.deviation.currentPerUnit - 1;
  return { ratio, aboveThreshold: !(Math.abs(ratio) <= s.deviation.threshold + 1e-9) };
}

const fill = (template: string, params: Record<string, unknown>) =>
  template.replace(/\{([A-Za-z0-9_]+)\}/g, (_, k: string) => formValue(params[k]));

function summaryView(
  s: ChangeSummary,
  params: Record<string, unknown>,
  approved: Record<string, unknown>,
  quotes: QuoteItem[],
): SummaryView {
  const d = deviationOf(s, approved);
  const sentences = new Map<string, string[]>();
  for (const q of quotes) {
    const values = sentences.get(q.quote) ?? [];
    if (q.value && !values.includes(q.value)) values.push(q.value);
    sentences.set(q.quote, values);
  }
  const vf = s.validFrom?.field;
  return {
    position: s.position,
    ...(s.oldValue !== undefined ? { oldValue: s.oldValue } : {}),
    newField: s.newValue.field,
    newLabel: s.newValue.label ?? 'new value',
    proposedNew: formValue(params[s.newValue.field]),
    approvedNew: formValue(approved[s.newValue.field]),
    unit: s.newValue.unit ? fill(s.newValue.unit, approved) : '',
    corrected: JSON.stringify(params[s.newValue.field]) !== JSON.stringify(approved[s.newValue.field]),
    ...(d && s.deviation
      ? {
          deviation: {
            ratio: d.ratio,
            text: Number.isFinite(d.ratio) ? pct(d.ratio) : 'cannot be computed',
            threshold: s.deviation.threshold,
            aboveThreshold: d.aboveThreshold,
          },
        }
      : {}),
    ...(vf ? { validFromField: vf, proposedValidFrom: formValue(params[vf]), validFrom: formValue(approved[vf]) } : {}),
    sources: [...sentences].map(([quote, values]) => ({ quote, values })),
  };
}

export function approvalView(a: Approval, expired: boolean): ApprovalView {
  const current = a.approvedParams ?? a.params;
  const params = redact(a.params, a.sensitivity);
  const approvedParams = redact(current, a.sensitivity);
  const evidence = (redactDeep(a.evidence ?? {}, a.sensitivity) ?? {}) as Record<string, unknown>;
  const summary = changeSummary({ evidence });
  const quotes = Array.isArray(evidence.quotes) ? evidence.quotes.filter(isQuote) : [];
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
    ...(summary ? { summary: summaryView(summary, params, approvedParams, quotes) } : {}),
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
