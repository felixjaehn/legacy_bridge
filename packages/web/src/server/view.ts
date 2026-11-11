import { redact, type FieldSensitivity, type Fingerprint } from '@legacy-bridge/audit-log';
import { recordableParams, type Approval } from '@legacy-bridge/gatekeeper';
import {
  Masker,
  approvalRefs,
  isPlaceholder,
  isSensitiveLevel,
  isSensitiveParam,
  noLookup,
  type MaskedValue,
  type PlaceholderLookup,
} from './sensitive.ts';

export const AGENT_STATEMENT_LABEL = 'Agent statement (untrusted)';

export interface ParameterRow {
  name: string;
  /** The agent's value: a placeholder or a fingerprint when sensitive, never a clear sensitive value. */
  proposed: unknown;
  /** Value that will be executed (proposed + corrections), same rule. */
  approved: unknown;
  sensitive: boolean;
  corrected: boolean;
  /** Masked display of a sensitive proposed value (e.g. `DE89 **** **** **** 3000`). */
  proposedMasked?: MaskedValue;
  approvedMasked?: MaskedValue;
}

/** A revealable value of the request that is not a parameter (dry run, evidence, agent statement). */
export interface SensitiveItem extends MaskedValue {
  path: string;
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
  corrections: Array<{
    field: string;
    proposed: unknown;
    approved: unknown;
    proposedMasked?: MaskedValue;
    approvedMasked?: MaskedValue;
  }>;
  dryRun?: unknown;
  checks: unknown[];
  evidence: Record<string, unknown>;
  agentStatement?: { label: string; text: string };
  /** Business view of the change (one position), when the app provided `evidence.summary`. */
  summary?: SummaryView;
  /** Business view of a batch (one row per position), when the app provided `evidence.summary.rows`. */
  rows?: RowsSummary;
  /** Revealable values outside the parameters (placeholders in the dry run, evidence or agent statement). */
  otherSensitive: SensitiveItem[];
  /** True when any value on the screen is masked. */
  hasSensitive: boolean;
}

/** One parameter shown in the summary. All labels come from the app; the core adds no wording of its own. */
export interface SummaryField {
  /** Parameter name in the request. */
  field: string;
  /** Lower-case label, e.g. "new value" (used as "Correct new value" and, capitalised, as a column header). */
  label: string;
  /** Text after the value; may reference params as {Name}. */
  unit?: string;
  /** The approver may correct this parameter on the screen. */
  correctable?: boolean;
  /** How the correction field is offered. Default `text`. */
  kind?: 'text' | 'number' | 'date';
}

/**
 * Relative change of a numeric parameter against a reference number the app computed:
 * `params[field] / params[per] / reference - 1` (`per` optional). Above `threshold` (a ratio, 0.1 = 10 %) a single
 * approver cannot correct the value.
 */
export interface SummaryComparison {
  /** Column header, e.g. "Change". */
  label: string;
  field: string;
  /** Missing when the target system has no value to compare with. */
  reference?: number;
  threshold?: number;
  per?: string;
}

/**
 * Optional business summary of one position an app puts into `evidence.summary` (server-computed by the app from the
 * target system, never taken from the agent). Values are rendered as text only. The first field is the new value
 * (shown next to `oldValue`); every further field gets its own column.
 */
export interface ChangeSummary {
  /** Label/value pairs that identify the position. */
  position: Array<{ label: string; value: string }>;
  /** Current value as text. */
  oldValue?: string;
  fields: SummaryField[];
  comparison?: SummaryComparison;
}

/**
 * Optional multi-row summary an app puts into `evidence.summary` instead of a ChangeSummary, one row per position of
 * a batch (server-computed, never taken from the agent). Values are rendered as text only; placeholders in them are
 * masked and listed for an audited reveal. Nothing in it can be corrected on the screen: corrections stay with the
 * parameters.
 */
export interface RowsSummary {
  title?: string;
  rows: Array<{
    position: Array<{ label: string; value: string }>;
    oldValue?: string;
    newValue: string;
    /** e.g. "+3.0 %" */
    change?: string;
    status?: 'green' | 'amber' | 'red';
  }>;
  total?: { label: string; value: string };
}

const isText = (v: unknown) => typeof v === 'string';
const isPosition = (p: unknown) =>
  Array.isArray(p) &&
  p.every((x) => !!x && isText((x as { label?: unknown }).label) && isText((x as { value?: unknown }).value));

function isRowsSummary(s: unknown): s is RowsSummary {
  const x = s as Partial<RowsSummary> | null;
  return (
    !!x &&
    Array.isArray(x.rows) &&
    x.rows.length > 0 &&
    (x.title === undefined || isText(x.title)) &&
    x.rows.every(
      (r) =>
        !!r &&
        isPosition(r.position) &&
        isText(r.newValue) &&
        (r.oldValue === undefined || isText(r.oldValue)) &&
        (r.change === undefined || isText(r.change)) &&
        (r.status === undefined || r.status === 'green' || r.status === 'amber' || r.status === 'red'),
    ) &&
    (x.total === undefined || (!!x.total && isText(x.total.label) && isText(x.total.value)))
  );
}

/** The multi-row summary of an approval as stored by the app, if it has a valid one. */
export function rowsSummary(a: Pick<Approval, 'evidence'>): RowsSummary | undefined {
  const s = a.evidence?.summary;
  return isRowsSummary(s) ? s : undefined;
}

export interface QuoteItem {
  field: string;
  value: string;
  quote: string;
}

export interface SummaryFieldView {
  field: string;
  label: string;
  /** Column header: the label with a capital first letter. */
  header: string;
  /** `data-col` of the column, derived from the label. */
  col: string;
  proposed: string;
  approved: string;
  unit: string;
  corrected: boolean;
  correctable: boolean;
  kind: 'text' | 'number' | 'date';
}

export interface SummaryView {
  position: Array<{ label: string; value: string }>;
  oldValue?: string;
  /** The new value (first field of the summary). */
  primary: SummaryFieldView;
  /** Further fields, one column each. */
  others: SummaryFieldView[];
  corrected: boolean;
  comparison?: {
    label: string;
    col: string;
    /** Undefined when there is no reference value. */
    result?: { ratio: number; text: string; threshold?: number; aboveThreshold: boolean };
  };
  /** Distinct source sentences with every value to highlight. */
  sources: Array<{ quote: string; values: string[] }>;
}

export const isQuote = (q: unknown): q is QuoteItem => {
  const x = q as Partial<QuoteItem> | null;
  return !!x && typeof x.field === 'string' && typeof x.value === 'string' && typeof x.quote === 'string';
};

const isOptional = (v: unknown, check: (x: unknown) => boolean) => v === undefined || check(v);
const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

function isSummaryField(f: unknown): f is SummaryField {
  const x = f as Partial<SummaryField> | null;
  return (
    !!x &&
    isText(x.field) &&
    isText(x.label) &&
    isOptional(x.unit, isText) &&
    isOptional(x.correctable, (v) => typeof v === 'boolean') &&
    isOptional(x.kind, (v) => v === 'text' || v === 'number' || v === 'date')
  );
}

function isComparison(c: unknown): c is SummaryComparison {
  const x = c as Partial<SummaryComparison> | null;
  return (
    !!x &&
    isText(x.label) &&
    isText(x.field) &&
    isOptional(x.reference, isNumber) &&
    isOptional(x.threshold, isNumber) &&
    isOptional(x.per, isText)
  );
}

function isSummary(s: unknown): s is ChangeSummary {
  const x = s as Partial<ChangeSummary> | null;
  return (
    !!x &&
    isPosition(x.position) &&
    Array.isArray(x.fields) &&
    x.fields.length > 0 &&
    x.fields.every(isSummaryField) &&
    isOptional(x.oldValue, isText) &&
    isOptional(x.comparison, isComparison)
  );
}

/** The summary of an approval as stored by the app, if it has a valid one. */
export function changeSummary(a: Pick<Approval, 'evidence'>): ChangeSummary | undefined {
  const s = a.evidence?.summary;
  return isSummary(s) ? s : undefined;
}

const pct = (r: number) => `${r >= 0 ? '+' : ''}${(r * 100).toFixed(1)} %`;

/**
 * Relative change of `params` against the summary's reference; undefined without a comparison or reference.
 * A value that cannot be computed counts as above the threshold.
 */
export function comparisonOf(
  s: ChangeSummary,
  params: Record<string, unknown>,
): { ratio: number; aboveThreshold: boolean } | undefined {
  const c = s.comparison;
  if (!c || c.reference === undefined) return undefined;
  const value = Number(params[c.field]);
  const per = c.per ? Number(params[c.per]) : 1;
  if (!Number.isFinite(value) || !Number.isFinite(per) || per <= 0 || c.reference <= 0)
    return { ratio: Number.POSITIVE_INFINITY, aboveThreshold: c.threshold !== undefined };
  const ratio = value / per / c.reference - 1;
  return { ratio, aboveThreshold: c.threshold !== undefined && !(Math.abs(ratio) <= c.threshold + 1e-9) };
}

const fill = (template: string, params: Record<string, unknown>) =>
  template.replace(/\{([A-Za-z0-9_]+)\}/g, (_, k: string) => formValue(params[k]));

const slug = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'field';

const capitalise = (label: string) => label.charAt(0).toUpperCase() + label.slice(1);

function fieldView(f: SummaryField, params: Record<string, unknown>, approved: Record<string, unknown>) {
  return {
    field: f.field,
    label: f.label,
    header: capitalise(f.label),
    col: slug(f.label),
    proposed: formValue(params[f.field]),
    approved: formValue(approved[f.field]),
    unit: f.unit ? fill(f.unit, approved) : '',
    corrected: JSON.stringify(params[f.field]) !== JSON.stringify(approved[f.field]),
    correctable: f.correctable === true,
    kind: f.kind ?? 'text',
  } satisfies SummaryFieldView;
}

function summaryView(
  s: ChangeSummary,
  params: Record<string, unknown>,
  approved: Record<string, unknown>,
  quotes: QuoteItem[],
): SummaryView {
  const d = comparisonOf(s, approved);
  const sentences = new Map<string, string[]>();
  for (const q of quotes) {
    const values = sentences.get(q.quote) ?? [];
    if (q.value && !values.includes(q.value)) values.push(q.value);
    sentences.set(q.quote, values);
  }
  const [primary, ...others] = s.fields.map((f) => fieldView(f, params, approved));
  const c = s.comparison;
  return {
    position: s.position,
    ...(s.oldValue !== undefined ? { oldValue: s.oldValue } : {}),
    primary: primary!,
    others,
    corrected: [primary!, ...others].some((f) => f.corrected),
    ...(c
      ? {
          comparison: {
            label: c.label,
            col: slug(c.label),
            ...(d
              ? {
                  result: {
                    ratio: d.ratio,
                    text: Number.isFinite(d.ratio) ? pct(d.ratio) : 'cannot be computed',
                    ...(c.threshold !== undefined ? { threshold: c.threshold } : {}),
                    aboveThreshold: d.aboveThreshold,
                  },
                }
              : {}),
          },
        }
      : {}),
    sources: [...sentences].map(([quote, values]) => ({ quote, values })),
  };
}

/** Like redactDeep, but placeholders under sensitive keys stay (they carry no clear value and can be masked). */
function redactKeepingPlaceholders(
  value: unknown,
  sensitivity: Record<string, FieldSensitivity>,
  fingerprint: Fingerprint,
): unknown {
  if (Array.isArray(value)) return value.map((v) => redactKeepingPlaceholders(v, sensitivity, fingerprint));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        isSensitiveLevel(sensitivity[k]) && !isPlaceholder(v)
          ? redact({ [k]: v }, sensitivity, fingerprint)[k]
          : redactKeepingPlaceholders(v, sensitivity, fingerprint),
      ]),
    );
  return value;
}

/**
 * Shown instead of a fingerprint when the caller has no keyed one: an unkeyed `sha256:` fingerprint of a short value
 * (phone number, IBAN) could be brute-forced offline by anyone who sees the screen or the JSON API.
 */
export const hiddenFingerprint: Fingerprint = () => 'value hidden';

/**
 * What the approval screen and the JSON API show. Sensitive values are masked (placeholders are looked up through
 * `lookup` and shown as e.g. `DE89 **** **** **** 3000`); clear values are never part of the view. The agent's words
 * are labelled data. Clear sensitive values that are not placeholders appear only as `fingerprint` (pass
 * `PiiGuard.fingerprint`, the keyed one that also appears in the audit log; never an unkeyed hash).
 */
export function approvalView(
  a: Approval,
  expired: boolean,
  lookup: PlaceholderLookup = noLookup,
  fingerprint: Fingerprint = hiddenFingerprint,
): ApprovalView {
  const m = new Masker(lookup);
  const current = a.approvedParams ?? a.params;
  const maskedOf = (field: string, v: unknown): MaskedValue | undefined =>
    isPlaceholder(v)
      ? m.placeholder(v)
      : isSensitiveLevel(a.sensitivity[field]) && v !== null && v !== undefined && v !== ''
        ? m.clear(field, v, a.sensitivity[field])
        : undefined;
  // Placeholders stay, other sensitive values become fingerprints, placeholders inside text are masked.
  const shownValue = (field: string, v: unknown) => {
    const r = recordableParams({ [field]: v }, a.sensitivity, fingerprint)[field];
    return isPlaceholder(r) ? r : m.text(r);
  };
  const shown = (values: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [k, shownValue(k, v)]));
  const params = shown(a.params);
  const approvedParams = shown(current);
  const evidence = m.text(redactKeepingPlaceholders(a.evidence ?? {}, a.sensitivity, fingerprint) ?? {}) as Record<
    string,
    unknown
  >;
  const summary = changeSummary({ evidence });
  const rows = summary ? undefined : rowsSummary({ evidence });
  const quotes = Array.isArray(evidence.quotes) ? evidence.quotes.filter(isQuote) : [];
  const parameters: ParameterRow[] = Object.keys(a.params).map((name) => {
    const proposedMasked = maskedOf(name, a.params[name]);
    const approvedMasked = maskedOf(name, current[name]);
    return {
      name,
      proposed: params[name],
      approved: approvedParams[name],
      sensitive: isSensitiveParam(a, name),
      corrected: a.corrections.some((c) => c.field === name),
      ...(proposedMasked ? { proposedMasked } : {}),
      ...(approvedMasked ? { approvedMasked } : {}),
    };
  });
  const otherSensitive: SensitiveItem[] = [...approvalRefs(a)]
    .filter(([, info]) => !/^(params|approvedParams)\.|^corrections\[/.test(info.path))
    .map(([ref, info]) => ({ ...m.placeholder(ref), path: info.path }));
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
    ...(a.reason ? { reason: m.text(a.reason) } : {}),
    parameters,
    params,
    approvedParams,
    corrections: a.corrections.map((c) => {
      const proposedMasked = maskedOf(c.field, c.proposed);
      const approvedMasked = maskedOf(c.field, c.approved);
      return {
        field: c.field,
        proposed: shownValue(c.field, c.proposed),
        approved: shownValue(c.field, c.approved),
        ...(proposedMasked ? { proposedMasked } : {}),
        ...(approvedMasked ? { approvedMasked } : {}),
      };
    }),
    ...(a.dryRun !== undefined
      ? { dryRun: m.text(redactKeepingPlaceholders(a.dryRun, a.sensitivity, fingerprint)) }
      : {}),
    checks: Array.isArray(evidence.checks) ? evidence.checks : [],
    evidence,
    ...(a.intent ? { agentStatement: { label: AGENT_STATEMENT_LABEL, text: m.text(a.intent) } } : {}),
    ...(summary ? { summary: summaryView(summary, params, approvedParams, quotes) } : {}),
    ...(rows ? { rows } : {}),
    otherSensitive,
    hasSensitive: parameters.some((p) => p.sensitive) || otherSensitive.length > 0,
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
 * Keeps only values that differ from what would be executed now, and refuses unknown fields. A sensitive field only
 * takes a placeholder (protectCorrections turns what the approver typed into one), never a clear value.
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
    if (isSensitiveParam(a, field) && !isPlaceholder(value))
      return {
        ok: false,
        message: `${field} is sensitive. Enter the new value on the approval screen, where it is stored as a placeholder.`,
      };
    out[field] = value;
  }
  return { ok: true, corrections: out };
}
