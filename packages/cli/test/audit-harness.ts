/**
 * Harness for the auditability suite (FEAT-006): one generic invented "ledger" system, an adapter that records every
 * invocation in a shared event log, a Book of the Dead spy that can inject write failures, and `assertAudited`, which
 * checks the rules of .kiro/steering/audit.md for one correlation id. Invented data only.
 */
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BookOfTheDeadError, type Entry, type EntryInput } from '@necro/book-of-the-dead';
import { NecroIRSchema, type NecroIR, type Operation } from '@necro/ir';
import { NecroEnvironment, type Adapter, type InvokeContext } from '@necro/runtime';
import { expect } from 'vitest';
import { makeIban } from '../../pii-guard/test/fixtures.ts';

export const SYSTEM = 'ledger';
export const SOURCE_HASH = 'c'.repeat(64);
export const BASE = 'http://localhost:4747';

/** Invented account holders (no real person or bank). */
export const HOLDERS = [
  { id: 'acc-1', holder: 'Morticia Vale', iban: makeIban('DE', '370400440532013000'), mail: 'm.vale@crypt.example' },
  {
    id: 'acc-2',
    holder: 'Ignatius Thorne',
    iban: makeIban('DE', '120300001234567890'),
    mail: 'i.thorne@crypt.example',
  },
];
export const NEW_IBAN = makeIban('DE', '500105175407324931');
/** Every clear personal value the suite uses; none of them may ever appear in the chain. */
export const CLEAR_VALUES = [...HOLDERS.flatMap((h) => [h.holder, h.iban, h.mail]), NEW_IBAN];

const str = { kind: 'string' } as const;
const num = { kind: 'number' } as const;
const f = (name: string, sensitivity: string, category: string, type: unknown = str) => ({
  name,
  type,
  required: false,
  key: false,
  sensitivity,
  sensitivitySource: 'confirmed',
  category,
});

export const IR: NecroIR = NecroIRSchema.parse({
  irVersion: '1',
  system: { id: SYSTEM, kind: 'echo', name: 'Invented Ledger', sourceHash: SOURCE_HASH },
  types: {
    Account: {
      kind: 'object',
      fields: [
        f('id', 'internal', 'identifier'),
        f('holder', 'personal', 'person-name'),
        f('iban', 'personal', 'bank-account'),
        f('mail', 'personal', 'contact'),
        f('balance', 'internal', 'amount', num),
      ],
    },
  },
  operations: [
    {
      id: 'ledger.list',
      toolName: 'ledger_list_accounts',
      title: 'List accounts',
      description: 'Lists accounts.',
      classification: 'read',
      classificationSource: 'confirmed',
      input: [],
      output: { kind: 'array', items: { kind: 'ref', name: 'Account' } },
    },
    {
      id: 'ledger.fail',
      toolName: 'ledger_read_broken',
      title: 'Broken read',
      description: 'The legacy system always rejects this call.',
      classification: 'read',
      classificationSource: 'confirmed',
      input: [f('iban', 'personal', 'bank-account')],
      output: { kind: 'object', fields: [] },
    },
    {
      id: 'ledger.update',
      toolName: 'ledger_update_account',
      title: 'Change bank account',
      description: 'Changes the bank account of an account holder.',
      classification: 'write',
      classificationSource: 'confirmed',
      supportsDryRun: true,
      input: [f('id', 'internal', 'identifier'), f('iban', 'personal', 'bank-account')],
      output: { kind: 'object', fields: [f('changed', 'internal', 'other')] },
    },
  ],
});

export const op = (toolName: string): Operation => IR.operations.find((o) => o.toolName === toolName)!;
export const LIST = 'ledger_list_accounts';
export const BROKEN = 'ledger_read_broken';
export const UPDATE = 'ledger_update_account';

export const POLICIES = `
@id("ledger-readers") permit (principal in Group::"ledger-readers", action == Action::"read", resource in System::"ledger");
@id("ledger-writers") permit (principal in Group::"ledger-writers", action == Action::"write", resource in System::"ledger");
@id("ledger-approvers-reveal") permit (principal in Group::"approver", action == Action::"revealSensitive", resource in System::"ledger");
`;

export const alice = { id: 'alice', groups: ['ledger-readers', 'ledger-writers'] };
export const mallory = { id: 'mallory', groups: ['strangers'] };

/** One shared, ordered log of book appends and adapter invocations (proves "entry before action"). */
export type Trace =
  | { type: 'append'; kind: EntryInput['kind']; correlationId: string; ok: boolean; status?: string }
  | { type: 'invoke'; op: string; correlationId: string | undefined };

export class LedgerAdapter implements Adapter {
  readonly invocations: Array<{ op: string; input: Record<string, unknown>; ctx: InvokeContext }> = [];
  constructor(private readonly trace: Trace[] = []) {}
  describe() {
    return IR;
  }
  async invoke(o: Operation, input: Record<string, unknown>, ctx: InvokeContext) {
    this.trace.push({ type: 'invoke', op: o.id, correlationId: ctx.correlationId });
    this.invocations.push({ op: o.id, input, ctx });
    if (o.id === 'ledger.fail')
      throw new Error(`Backend rejected ${String(input.iban ?? HOLDERS[0]!.iban)}; contact ${HOLDERS[0]!.mail}`);
    if (o.id === 'ledger.update')
      return {
        data: { changed: `${String(input.id)} now pays to ${String(input.iban)}` },
        documentNumber: `DOC-${this.invocations.length}`,
      };
    return { data: HOLDERS.map((h, i) => ({ ...h, balance: 100 * (i + 1) })) };
  }
  async dryRun(_o: Operation, input: Record<string, unknown>) {
    return { valid: true, wouldPayTo: input.iban };
  }
}

export interface Harness {
  home: string;
  env: NecroEnvironment;
  adapter: LedgerAdapter;
  trace: Trace[];
  /** Decides whether the n-th append attempt (0-based) fails. Default: never. */
  failAppend: (n: number, input: EntryInput) => boolean;
  /** Mutation mode: a failed append is swallowed instead of thrown (simulates a Gatekeeper that ignores it). */
  swallow: boolean;
}

/**
 * A fresh environment under a temp NECRO_HOME whose Book of the Dead is wrapped: every append attempt is traced, and
 * `failAppend` can make one fail with the error a full disk would raise. The ApprovalStore shares the same book.
 */
export function harness(
  o: { policies?: string[]; rateLimit?: false | { burst: number; perMinute: number } } = {},
): Harness {
  const home = mkdtempSync(join(tmpdir(), 'auditability-'));
  const env = NecroEnvironment.open({
    home,
    policies: o.policies ?? [POLICIES],
    approvalBaseUrl: BASE,
    rateLimit: o.rateLimit ?? false,
  });
  const trace: Trace[] = [];
  const h: Harness = { home, env, adapter: new LedgerAdapter(trace), trace, failAppend: () => false, swallow: false };
  const append = env.book.append.bind(env.book);
  let attempts = 0;
  env.book.append = (input: EntryInput): Entry => {
    const fail = h.failAppend(attempts++, input);
    trace.push({
      type: 'append',
      kind: input.kind,
      correlationId: input.correlationId,
      ok: !fail,
      ...(input.result ? { status: input.result.status } : {}),
    });
    if (fail) {
      if (h.swallow) return {} as Entry;
      throw new BookOfTheDeadError('cannot write entry (injected: disk full)');
    }
    return append(input);
  };
  return h;
}

const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const HEX64 = /^[0-9a-f]{64}$/;

/** The raw chain file ('' while nothing was written yet). */
export const chainText = (env: NecroEnvironment): string =>
  existsSync(env.book.file) ? readFileSync(env.book.file, 'utf8') : '';

/** Clear values must not appear, not even with spaces removed (IBANs are often printed in groups of four). */
export function expectNoClearValues(text: string, values: readonly string[] = CLEAR_VALUES): void {
  const compact = text.replace(/\s+/g, '');
  for (const v of values) {
    expect(text, `clear value ${v} found`).not.toContain(v);
    expect(compact, `clear value ${v} found`).not.toContain(v.replace(/\s+/g, ''));
  }
}

export interface AuditExpectation {
  /** Expected decision of every intent entry (in order); default: not checked. */
  decisions?: Array<'allow' | 'deny'>;
  /** Policy ids that must appear in the decision of the last intent. */
  policies?: string[];
  /** Expected result status of every outcome entry (in order). */
  outcomes: Array<'ok' | 'error' | 'blocked' | 'pending'>;
  /** Message of the last outcome must match. */
  message?: RegExp;
  documentNumber?: string;
  /** Entries written through the runtime carry agent and description hash. */
  viaRuntime?: boolean;
  principal?: string;
  /** Approval lifecycle entries expected for this correlation id, by status. */
  approvals?: Array<'pending' | 'approved' | 'rejected'>;
}

/**
 * The audit rules for one correlation id: intent/outcome pairs (intent first), required fields, ok outcomes with a
 * response hash, no clear personal value anywhere in the chain, and a chain that verifies with no open correlation.
 */
export function assertAudited(env: NecroEnvironment, correlationId: string, x: AuditExpectation): Entry[] {
  const entries = env.book.byCorrelation(correlationId);
  const pairs = entries.filter((e) => e.kind === 'intent' || e.kind === 'outcome');
  expect(
    pairs.map((e) => e.kind),
    'intent and outcome alternate, intent first',
  ).toEqual(x.outcomes.flatMap(() => ['intent', 'outcome']));

  const intents = pairs.filter((e) => e.kind === 'intent');
  const outcomes = pairs.filter((e) => e.kind === 'outcome');
  for (const e of entries) {
    expect(e.ts, 'timestamp is UTC').toMatch(UTC);
    expect(e.hash).toMatch(HEX64);
    expect(e.prevHash).toMatch(HEX64);
  }
  for (const e of [...intents, ...outcomes]) {
    expect(e.principal, 'principal').toBeTruthy();
    if (x.principal) expect(e.principal).toBe(x.principal);
    expect(e.tool, 'tool').toBeTruthy();
    expect(e.system, 'system').toBe(SYSTEM);
    if (x.viaRuntime) {
      expect(e.agent?.client, 'agent').toBeTruthy();
      expect(e.descriptionHash, 'description hash').toBe(SOURCE_HASH);
    }
  }
  for (const e of intents) {
    expect(e.params, 'params recorded').toBeTypeOf('object');
    expect(e.decision?.effect).toMatch(/^(allow|deny)$/);
    expect(Array.isArray(e.decision?.policies), 'decision names its policies').toBe(true);
    if (e.decision!.effect === 'allow') expect(e.decision!.policies.length).toBeGreaterThan(0);
  }
  if (x.decisions) expect(intents.map((e) => e.decision!.effect)).toEqual(x.decisions);
  if (x.policies) expect(intents.at(-1)!.decision!.policies).toEqual(expect.arrayContaining(x.policies));
  expect(outcomes.map((e) => e.result?.status)).toEqual(x.outcomes);
  for (const e of outcomes)
    if (e.result!.status === 'ok') expect(e.result!.responseHash, 'response hash').toMatch(HEX64);
  if (x.message) expect(outcomes.at(-1)!.result!.message).toMatch(x.message);
  if (x.documentNumber) expect(outcomes.at(-1)!.result!.documentNumber).toBe(x.documentNumber);
  if (x.approvals) {
    const lifecycle = entries.filter((e) => e.kind === 'approval');
    expect(lifecycle.map((e) => e.approval!.status)).toEqual(x.approvals);
    for (const a of lifecycle) expect(a.approval!.id).toBeTruthy();
  }

  expectNoClearValues(chainText(env));
  const v = env.book.verify();
  expect(v.ok, JSON.stringify(v.firstBreak)).toBe(true);
  expect(v.openCorrelations, 'every intent has an outcome').not.toContain(correlationId);
  return entries;
}
