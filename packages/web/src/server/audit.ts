import { existsSync, readFileSync } from 'node:fs';
import type { Anchor, AuditLog, Entry, VerifyResult } from '@legacy-bridge/audit-log';
import type { Approval, ApprovalStore } from '@legacy-bridge/gatekeeper';

/** One line of the chain file. Lines that are not JSON keep their raw text so the auditor can see the damage. */
export interface ChainLine {
  line: number;
  text: string;
  entry?: Entry;
}

/** Reads the chain tolerantly (unlike `AuditLog.entries()`, a broken line does not hide the rest). */
export function readChain(book: Pick<AuditLog, 'file'>): ChainLine[] {
  if (!existsSync(book.file)) return [];
  return readFileSync(book.file, 'utf8')
    .split('\n')
    .map((text, i) => ({ text, line: i + 1 }))
    .filter((l) => l.text.length > 0)
    .map((l) => {
      try {
        const e = JSON.parse(l.text) as Entry;
        return e && typeof e === 'object' && typeof e.correlationId === 'string' ? { ...l, entry: e } : l;
      } catch {
        return l;
      }
    });
}

export type ChainLight = 'green' | 'amber' | 'red';

export interface ChainStatus {
  light: ChainLight;
  verify: VerifyResult;
  /** File line of the first broken entry (for the jump link). */
  brokenLine?: number;
  message: string;
}

export function chainStatus(book: AuditLog, lines: ChainLine[]): ChainStatus {
  const verify = book.verify();
  if (!verify.ok && verify.firstBreak) {
    const b = verify.firstBreak;
    const line = b.line || lines.find((l) => l.entry?.seq === b.seq)?.line;
    return {
      light: 'red',
      verify,
      ...(line ? { brokenLine: line } : {}),
      message: `Chain broken at entry ${b.seq}${line ? ` (line ${line})` : ''}: ${b.reason}. Entries from there on cannot be trusted.`,
    };
  }
  const open = verify.openCorrelations.length;
  return {
    light: open ? 'amber' : 'green',
    verify,
    message: `Chain intact: ${verify.count} entries, head ${verify.head.hash.slice(0, 12)}…, ${verify.anchorsChecked} anchor(s) checked${
      open ? `; ${open} action(s) have an intent but no outcome yet` : ''
    }.`,
  };
}

export interface AuditEntry extends Entry {
  line: number;
  /** True when the entry is at or after the first break of the chain. */
  untrusted: boolean;
}

/** One case = all entries with the same correlationId (intent, approval, outcome, events). */
export interface AuditCase {
  correlationId: string;
  startedAt: string;
  endedAt: string;
  principal: string;
  people: string[];
  systems: string[];
  tools: string[];
  policies: string[];
  approvalIds: string[];
  documentNumbers: string[];
  lastResult: string;
  untrusted: boolean;
  entries: AuditEntry[];
}

const uniq = (xs: Array<string | undefined>) => [...new Set(xs.filter((x): x is string => !!x))];

export function buildCases(lines: ChainLine[], status: ChainStatus): AuditCase[] {
  const red = status.light === 'red';
  const breakSeq = status.verify.firstBreak?.seq ?? 0;
  const byId = new Map<string, AuditEntry[]>();
  for (const l of lines) {
    if (!l.entry) continue;
    const untrusted = red && (status.brokenLine !== undefined ? l.line >= status.brokenLine : l.entry.seq >= breakSeq);
    const e: AuditEntry = { ...l.entry, line: l.line, untrusted };
    const list = byId.get(e.correlationId) ?? [];
    list.push(e);
    byId.set(e.correlationId, list);
  }
  return [...byId].map(([correlationId, entries]) => {
    const second = entries.map((e) => (typeof e.data?.secondApprover === 'string' ? e.data.secondApprover : undefined));
    const outcomes = entries.filter((e) => e.kind === 'outcome');
    return {
      correlationId,
      startedAt: entries[0]!.ts,
      endedAt: entries.at(-1)!.ts,
      principal: entries.find((e) => e.principal)?.principal ?? '',
      people: uniq([...entries.map((e) => e.principal), ...entries.map((e) => e.approval?.approver), ...second]),
      systems: uniq(entries.map((e) => e.system)),
      tools: uniq(entries.map((e) => e.tool)),
      policies: uniq(entries.flatMap((e) => e.decision?.policies ?? [])),
      approvalIds: uniq(entries.map((e) => e.approval?.id)),
      documentNumbers: uniq(entries.map((e) => e.result?.documentNumber)),
      lastResult: outcomes.at(-1)?.result?.status ?? 'open',
      untrusted: entries.some((e) => e.untrusted),
      entries,
    };
  });
}

/** Status word of a case as the auditor reads it. Always printed next to its colour. */
export type CaseStatus = 'allowed' | 'approved' | 'rejected' | 'denied' | 'failed' | 'expired' | 'pending';

/**
 * allowed = ran without an approval (a read); approved = ran after a second person approved it; rejected = a person
 * said no; denied = the Gatekeeper refused it; failed = the target system answered with an error; expired = nobody
 * decided in time; pending = intent recorded, no final outcome yet.
 */
export function caseStatus(c: Pick<AuditCase, 'entries'>): CaseStatus {
  const approval = c.entries.filter((e) => e.approval).at(-1)?.approval?.status;
  const outcome = c.entries.filter((e) => e.kind === 'outcome').at(-1)?.result?.status;
  if (outcome === 'ok') return approval === 'approved' ? 'approved' : 'allowed';
  if (outcome === 'error') return 'failed';
  if (approval === 'rejected') return 'rejected';
  if (outcome === 'blocked') return 'denied';
  if (approval === 'expired') return 'expired';
  return 'pending';
}

export const isRevealEvent = (e: Pick<Entry, 'kind' | 'data'>) =>
  e.kind === 'event' && (e.data?.type === 'pii-revealed' || e.data?.type === 'pii-reveal-denied');

/** The newest daily anchor (date, entry, key id), read tolerantly; `verify()` checks that it matches the chain. */
export function lastAnchor(book: Pick<AuditLog, 'anchorsFile'>): Anchor | undefined {
  if (!existsSync(book.anchorsFile)) return undefined;
  const last = readFileSync(book.anchorsFile, 'utf8').split('\n').filter(Boolean).at(-1);
  if (!last) return undefined;
  try {
    const a = JSON.parse(last) as Anchor;
    return a && typeof a.date === 'string' && typeof a.seq === 'number' ? a : undefined;
  } catch {
    return undefined;
  }
}

export interface AuditFilter {
  person?: string;
  system?: string;
  tool?: string;
  policy?: string;
  doc?: string;
}

export const FILTER_KEYS = ['person', 'system', 'tool', 'policy', 'doc'] as const;

/** Takes only the known filter keys, trimmed and capped (query strings are untrusted input). */
export function parseFilter(q: Record<string, string | undefined>): AuditFilter {
  const f: AuditFilter = {};
  for (const k of FILTER_KEYS) {
    const v = q[k]?.trim().slice(0, 100);
    if (v) f[k] = v;
  }
  return f;
}

export const filterQuery = (f: AuditFilter) => new URLSearchParams(f as Record<string, string>).toString();

/** Exact, case-sensitive matches; every given filter must match some entry of the case. */
export function matches(c: AuditCase, f: AuditFilter): boolean {
  return (
    (!f.person || c.people.includes(f.person)) &&
    (!f.system || c.systems.includes(f.system)) &&
    (!f.tool || c.tools.includes(f.tool)) &&
    (!f.policy || c.policies.includes(f.policy)) &&
    (!f.doc || c.documentNumbers.includes(f.doc))
  );
}

/** A source document behind a case (a ticket, a request form, an uploaded file ...). Text is untrusted data. */
export interface SourceDocument {
  kind: string;
  id: string;
  title: string;
  meta: Array<{ label: string; value: string }>;
  text?: string;
}

/** Apps resolve the source of an approval, e.g. an id in `evidence.source` -> the app's own document store. */
export type SourceResolver = (approval: Approval) => SourceDocument | undefined;

const SOURCE_META = ['title', 'from', 'receivedAt', 'sha256'] as const;

/**
 * Fallback when no resolver is configured: the source reference stored in the approval evidence, without text.
 * Generic shape `evidence.source = {kind, id, title?, from?, receivedAt?, sha256?}`; the older `evidence.mail`
 * shape (`{id, subject, ...}`) is still read.
 */
export function evidenceSource(a: Approval): SourceDocument | undefined {
  const source = a.evidence?.source as Record<string, unknown> | undefined;
  if (source && typeof source.id === 'string' && typeof source.kind === 'string') {
    const meta = SOURCE_META.filter((k) => typeof source[k] === 'string' && source[k]).map((k) => ({
      label: k,
      value: String(source[k]),
    }));
    return { kind: source.kind, id: source.id, title: `Source ${source.kind} ${source.id}`, meta };
  }
  const mail = a.evidence?.mail as Record<string, unknown> | undefined;
  if (!mail || typeof mail.id !== 'string') return undefined;
  const meta = (['subject', 'from', 'receivedAt', 'sha256'] as const)
    .filter((k) => typeof mail[k] === 'string' && mail[k])
    .map((k) => ({ label: k, value: String(mail[k]) }));
  return { kind: 'mail', id: mail.id, title: `Source mail ${mail.id}`, meta };
}

export interface CaseSource {
  approval: Approval;
  source?: SourceDocument;
}

export function caseSources(c: AuditCase, store: ApprovalStore, resolve?: SourceResolver): CaseSource[] {
  return c.approvalIds
    .map((id) => store.get(id))
    .filter((a): a is Approval => !!a)
    .map((approval) => {
      const source = resolve?.(approval) ?? evidenceSource(approval);
      return { approval, ...(source ? { source } : {}) };
    });
}

// ---------------------------------------------------------------------------------------------------------------
// Exports

export const CSV_COLUMNS = [
  'seq',
  'ts',
  'correlationId',
  'kind',
  'principal',
  'agent',
  'system',
  'tool',
  'decision',
  'policies',
  'approvalId',
  'approvalStatus',
  'approver',
  'secondApprover',
  'corrections',
  'resultStatus',
  'documentNumber',
  'hash',
  'untrusted',
] as const;

/** Quotes every cell and defuses spreadsheet formulas (=, +, -, @, tab, CR at the start). */
export function csvCell(v: unknown): string {
  let s = v === undefined || v === null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function entryRow(e: AuditEntry): Record<(typeof CSV_COLUMNS)[number], string> {
  return {
    seq: String(e.seq),
    ts: e.ts,
    correlationId: e.correlationId,
    kind: e.kind,
    principal: e.principal ?? '',
    agent: e.agent ? `${e.agent.client}${e.agent.model ? ` (${e.agent.model})` : ''}` : '',
    system: e.system ?? '',
    tool: e.tool ?? '',
    decision: e.decision?.effect ?? '',
    policies: (e.decision?.policies ?? []).join(' '),
    approvalId: e.approval?.id ?? '',
    approvalStatus: e.approval?.status ?? '',
    approver: e.approval?.approver ?? '',
    secondApprover: typeof e.data?.secondApprover === 'string' ? e.data.secondApprover : '',
    corrections: (e.approval?.corrections ?? [])
      .map((c) => `${c.field}: agent proposed ${JSON.stringify(c.proposed)}, human set ${JSON.stringify(c.approved)}`)
      .join('; '),
    resultStatus: e.result?.status ?? '',
    documentNumber: e.result?.documentNumber ?? '',
    hash: e.hash,
    untrusted: e.untrusted ? 'yes' : '',
  };
}

export function toCsv(cases: AuditCase[]): string {
  const rows = cases.flatMap((c) => c.entries).sort((a, b) => a.seq - b.seq);
  const lines = [
    CSV_COLUMNS.map(csvCell).join(','),
    ...rows.map((e) => {
      const r = entryRow(e);
      return CSV_COLUMNS.map((k) => csvCell(r[k])).join(',');
    }),
  ];
  return lines.join('\r\n') + '\r\n';
}

/** Plain text lines for the PDF report. */
export function reportLines(o: { cases: AuditCase[]; status: ChainStatus; filter: AuditFilter; generatedAt: string }) {
  const f = Object.entries(o.filter)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
  const out = [
    `Generated ${o.generatedAt} (UTC) from the audit log. Read-only export.`,
    `Chain: ${o.status.light.toUpperCase()} - ${o.status.message}`,
    `Filters: ${f || 'none'} - ${o.cases.length} case(s)`,
    '',
  ];
  for (const c of o.cases) {
    out.push(
      `Case ${c.correlationId}${c.untrusted ? ' (contains entries after the chain break)' : ''}`,
      `  principal ${c.principal || '-'}; people ${c.people.join(', ') || '-'}; documents ${c.documentNumbers.join(', ') || '-'}; result ${c.lastResult}`,
    );
    for (const e of c.entries) {
      const r = entryRow(e);
      out.push(
        `  #${r.seq} ${r.ts} ${r.kind} ${[
          r.principal,
          r.system && `${r.system}/${r.tool}`,
          r.decision && `${r.decision} [${r.policies}]`,
          r.approvalStatus && `approval ${r.approvalStatus}${r.approver ? ` by ${r.approver}` : ''}`,
          r.secondApprover && `second ${r.secondApprover}`,
          r.corrections,
          r.resultStatus && `result ${r.resultStatus}`,
          r.documentNumber && `doc ${r.documentNumber}`,
        ]
          .filter(Boolean)
          .join(' | ')}`,
        `      hash ${r.hash}${e.untrusted ? '  UNTRUSTED (after break)' : ''}`,
      );
    }
    out.push('');
  }
  return out;
}
