/** Gatekeeper + PII guard: placeholders resolve only after approval, in the minting session, never into the chain. */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BookOfTheDead, PiiVault } from '@necro/book-of-the-dead';
import { PLACEHOLDER_RE, PiiGuard, VaultMappingStore } from '@necro/pii-guard';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { ApprovalStore, Gatekeeper, KillSwitch, PolicyEngine, type GateCall, type GateTarget } from '../src/index.ts';

const POLICIES = `
@id("hr-read") permit (principal in Group::"hr", action == Action::"read", resource in System::"hr");
@id("hr-write") permit (principal in Group::"hr", action == Action::"write", resource in System::"hr");
`;
const alice = { id: 'alice', groups: ['hr'] };
const carol = { id: 'carol', groups: ['hr'] };
const IBAN = 'GB33BUKB20201555555555'; // the well-known example IBAN of the ISO 13616 documentation

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'gate-pii-'));
  const book = BookOfTheDead.open(join(dir, 'book'));
  const piiGuard = new PiiGuard({ store: new VaultMappingStore(join(dir, 'pii'), new PiiVault(join(dir, 'pii'))) });
  book.addFilter(piiGuard.bookFilter);
  const approvals = new ApprovalStore(join(dir, 'approvals'), book);
  const gate = new Gatekeeper({
    engine: PolicyEngine.load({ appPolicies: [POLICIES] }),
    book,
    approvals,
    killSwitch: new KillSwitch(join(dir, 'kill.json')),
    piiGuard,
    approvalUrl: (id) => `http://localhost/approve/${id}`,
  });
  return { book, approvals, gate, piiGuard };
}

const read = (over: Partial<GateCall> = {}): GateCall => ({
  principal: alice,
  system: 'hr',
  tool: 'hr_get_employee',
  classification: 'read',
  params: {},
  resultSensitivity: { iban: 'personal', name: 'personal' },
  resultCategories: { iban: 'bank-account', name: 'person-name' },
  ...over,
});
const write = (params: Record<string, unknown>, over: Partial<GateCall> = {}): GateCall => ({
  principal: alice,
  system: 'hr',
  tool: 'hr_pay_employee',
  classification: 'write',
  params,
  sensitivity: { iban: 'personal', name: 'personal' },
  ...over,
});

function hrTarget() {
  const invoked: Array<Record<string, unknown>> = [];
  const t: GateTarget = {
    invoke: vi.fn(async (p: Record<string, unknown>) => {
      invoked.push(p);
      return { data: p.iban ? { paid: p.iban } : { name: 'Mortimer Grave', iban: IBAN } };
    }),
    dryRun: vi.fn(async (p: Record<string, unknown>) => ({ wouldPay: p.iban })),
  };
  return { t, invoked };
}

describe('Gatekeeper with the PII guard', () => {
  it('records placeholders in the intent and approval entries and resolves them only for the adapter', async () => {
    const { gate, approvals, book } = setup();
    const { t, invoked } = hrTarget();
    const r = await gate.execute(read(), t);
    if (r.status !== 'ok') throw new Error(r.status);
    const { iban, name } = r.data as { iban: string; name: string };
    expect(iban).toMatch(/^\[\[IBAN_[0-9a-f]{4,8}\]\]$/);

    const p = await gate.execute(write({ iban, name, amount: 7 }, { intent: `Pay ${name}` }), t);
    if (p.status !== 'pending') throw new Error(p.status);
    expect(p.dryRun).toEqual({ wouldPay: iban }); // the dry run saw the real IBAN, the agent sees the placeholder
    expect(approvals.get(p.approvalId)!.params).toEqual({ iban, name, amount: 7 });
    approvals.decide(p.approvalId, { approver: 'bob', verdict: 'approve' });
    const done = await gate.execute(write({ iban, name, amount: 7 }, { approvalId: p.approvalId }), t);
    expect(done).toMatchObject({ status: 'ok', data: { paid: iban } });
    expect(invoked.at(-1)).toEqual({ iban: IBAN, name: 'Mortimer Grave', amount: 7 });

    const entries = book.entries();
    const intent = entries.find((e) => e.kind === 'intent' && e.tool === 'hr_pay_employee')!;
    expect(intent.params).toEqual({ iban, name, amount: 7 });
    expect(intent.intent).toBe(`Pay ${name}`);
    const raw = readFileSync(book.file, 'utf8');
    expect(raw).not.toContain(IBAN);
    expect(raw).not.toContain('Mortimer');
    expect(book.verify().ok).toBe(true);
  });

  it('a human correction with a clear value is fingerprinted in the chain, the agent proposal stays a placeholder', async () => {
    const { gate, approvals, book } = setup();
    const { t } = hrTarget();
    const r = await gate.execute(read(), t);
    const { iban } = (r as { data: { iban: string } }).data;
    const p = await gate.execute(write({ iban, name: 'x' }), t);
    const id = (p as { approvalId: string }).approvalId;
    approvals.decide(id, { approver: 'bob', verdict: 'approve', corrections: { iban: 'NL91ABNA0417164300' } });
    const c = book.entries().at(-1)!.approval!.corrections![0]!;
    expect(c.proposed).toBe(iban);
    expect(c.approved).toMatch(/^\[redacted sha256:/);
    expect(readFileSync(book.file, 'utf8')).not.toContain('NL91ABNA0417164300');
  });

  it('PBT (e): no write reaches the adapter without a consumed approval or with an unresolved placeholder', async () => {
    const w = (weight: number, ...names: string[]) => names.map((n) => ({ arbitrary: fc.constant(n), weight }));
    const action = fc.oneof(
      ...w(3, 'write-own', 'approve', 'retry'),
      ...w(1, 'read', 'write-foreign', 'write-unknown', 'write-clear', 'reject', 'retry-carol'),
    );
    await fc.assert(
      fc.asyncProperty(fc.array(action, { minLength: 1, maxLength: 10 }), async (rest) => {
        const actions = ['read', ...rest];
        const { gate, approvals } = setup();
        const writes: Array<{ params: Record<string, unknown>; approved: boolean }> = [];
        const t: GateTarget = {
          invoke: vi.fn(async (params: Record<string, unknown>, execution) => {
            if (params.amount !== undefined) writes.push({ params, approved: !!execution?.approval });
            return { data: { name: 'Mortimer Grave', iban: IBAN } };
          }),
          dryRun: vi.fn(async () => ({ ok: true })),
        };
        let own: string | undefined;
        let foreign: string | undefined;
        let pending: string | undefined;
        for (const a of actions) {
          if (a === 'read') {
            own = ((await gate.execute(read(), t)) as { data?: { iban?: string } }).data?.iban;
            foreign = ((await gate.execute(read({ principal: carol }), t)) as { data?: { iban?: string } }).data?.iban;
          }
          const params =
            a === 'write-own'
              ? { iban: own ?? '[[IBAN_0000]]', amount: 1 }
              : a === 'write-foreign'
                ? { iban: foreign ?? '[[IBAN_ffff]]', amount: 1 }
                : a === 'write-unknown'
                  ? { iban: '[[IBAN_abcd]]', amount: 1 }
                  : a === 'write-clear'
                    ? { iban: IBAN, amount: 1 }
                    : undefined;
          if (params) {
            const r = await gate.execute(write(params), t);
            if (r.status === 'pending') pending = r.approvalId;
          }
          if ((a === 'approve' || a === 'reject') && pending && approvals.get(pending)!.status === 'pending')
            approvals.decide(pending, { approver: 'bob', verdict: a });
          if ((a === 'retry' || a === 'retry-carol') && pending) {
            const ap = approvals.get(pending)!;
            await gate.execute(
              write(ap.params, { approvalId: pending, ...(a === 'retry-carol' ? { principal: carol } : {}) }),
              t,
            );
          }
        }
        for (const w of writes) {
          expect(w.approved).toBe(true);
          expect(JSON.stringify(w.params)).not.toMatch(new RegExp(PLACEHOLDER_RE.source));
        }
      }),
      { numRuns: 60 },
    );
    // ~7 s alone; under the full parallel suite it once exceeded the 30 s default, so give it room.
  }, 120_000);
});
