/**
 * Who may approve, what the agent learns about a rejection, and how long an approval stays executable:
 * - the person who issued the token a request was made with can never approve it (four eyes, rule 2),
 * - a rejection reason typed by a human reaches the agent and the chain only pseudonymised (rule 11),
 * - an approved write still runs after the server restarted (placeholders resolve in the approval's session).
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BookOfTheDead, PiiVault } from '@necro/book-of-the-dead';
import { PiiGuard, VaultMappingStore } from '@necro/pii-guard';
import { describe, expect, it, vi } from 'vitest';
import { ApprovalStore, Gatekeeper, KillSwitch, PolicyEngine, type GateCall, type GateTarget } from '../src/index.ts';

const POLICIES = `
@id("hr-read") permit (principal in Group::"hr", action == Action::"read", resource in System::"hr");
@id("hr-write") permit (principal in Group::"hr", action == Action::"write", resource in System::"hr");
`;
const IBAN = 'GB33BUKB20201555555555';
const OTHER_IBAN = 'NL91ABNA0417164300';

/** One "process": a Gatekeeper over a state directory. Opening it twice on the same dir simulates a restart. */
function open(dir: string, key: Uint8Array) {
  const book = BookOfTheDead.open(join(dir, 'book'));
  const piiGuard = new PiiGuard({
    store: new VaultMappingStore(join(dir, 'pii'), new PiiVault(join(dir, 'pii'))),
    key,
  });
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

const setup = () => {
  const dir = mkdtempSync(join(tmpdir(), 'gate-identity-'));
  const key = new Uint8Array(randomBytes(32));
  return { dir, key, ...open(dir, key) };
};

const write = (params: Record<string, unknown>, over: Partial<GateCall> = {}): GateCall => ({
  principal: { id: 'alice', groups: ['hr'] },
  system: 'hr',
  tool: 'hr_pay_employee',
  classification: 'write',
  params,
  sensitivity: { iban: 'personal' },
  ...over,
});
const read = (over: Partial<GateCall> = {}): GateCall => ({
  principal: { id: 'alice', groups: ['hr'] },
  system: 'hr',
  tool: 'hr_get_employee',
  classification: 'read',
  params: {},
  resultSensitivity: { iban: 'personal' },
  resultCategories: { iban: 'bank-account' },
  ...over,
});

function target() {
  const invoked: Array<Record<string, unknown>> = [];
  const t: GateTarget = {
    invoke: vi.fn(async (p: Record<string, unknown>) => {
      invoked.push(p);
      return { data: p.amount !== undefined ? { paid: true } : { iban: IBAN } };
    }),
  };
  return { t, invoked };
}

describe('the issuer of a token cannot approve requests made with it', () => {
  it('records the issuer on the approval and refuses its approval; another person can approve', async () => {
    const { gate, approvals } = setup();
    const { t, invoked } = target();
    const principal = { id: 'alice', groups: ['hr'], issuedBy: 'bob' };
    const p = await gate.execute(write({ amount: 1 }, { principal }), t);
    if (p.status !== 'pending') throw new Error(p.status);
    expect(approvals.get(p.approvalId)!.tokenIssuedBy).toBe('bob');
    expect(() => approvals.decide(p.approvalId, { approver: 'bob', verdict: 'approve' })).toThrow(
      /bob issued the token.*different person/,
    );
    expect(approvals.get(p.approvalId)!.status).toBe('pending');
    approvals.decide(p.approvalId, { approver: 'carol', verdict: 'approve' });
    const done = await gate.execute(write({ amount: 1 }, { principal, approvalId: p.approvalId }), t);
    expect(done.status).toBe('ok');
    expect(invoked).toHaveLength(1);
  });

  it('the issuer cannot give the second approval either', async () => {
    const { gate, approvals } = setup();
    const { t } = target();
    const principal = { id: 'alice', groups: ['hr'], issuedBy: 'bob' };
    const p = await gate.execute(write({ amount: 1 }, { principal, requiresSecondApproval: true }), t);
    if (p.status !== 'pending') throw new Error(p.status);
    approvals.decide(p.approvalId, { approver: 'carol', verdict: 'approve' });
    expect(() => approvals.decide(p.approvalId, { approver: 'bob', verdict: 'approve' })).toThrow(/issued the token/);
    expect(() => approvals.decide(p.approvalId, { approver: 'bob', verdict: 'reject', reason: 'x' })).toThrow(
      /issued the token/,
    );
  });

  it('a self-issued token adds nothing: the principal rule already applies', async () => {
    const { gate, approvals } = setup();
    const p = await gate.execute(
      write({ amount: 1 }, { principal: { id: 'alice', groups: ['hr'], issuedBy: 'alice' } }),
      target().t,
    );
    if (p.status !== 'pending') throw new Error(p.status);
    expect(approvals.get(p.approvalId)!.tokenIssuedBy).toBeUndefined();
  });
});

describe('a rejection reason reaches the agent and the chain only pseudonymised', () => {
  it('replaces an IBAN the approver typed with a placeholder of the caller session', async () => {
    const { gate, approvals, book, piiGuard } = setup();
    const { t, invoked } = target();
    const p = await gate.execute(write({ amount: 1 }), t);
    if (p.status !== 'pending') throw new Error(p.status);
    approvals.decide(p.approvalId, {
      approver: 'bob',
      verdict: 'reject',
      reason: `Wrong account, pay ${OTHER_IBAN} instead.`,
    });
    const r = await gate.execute(write({ amount: 1 }, { approvalId: p.approvalId }), t);
    if (r.status !== 'blocked') throw new Error(r.status);
    expect(r.reason).toMatch(/was rejected: Wrong account, pay \[\[IBAN_[0-9a-f]{4,8}\]\] instead\./);
    expect(r.reason).not.toContain(OTHER_IBAN);
    // The placeholder belongs to alice's session, so she could pass it on to a new request.
    const ph = /\[\[IBAN_[0-9a-f]{4,8}\]\]/.exec(r.reason)![0];
    expect(piiGuard.session('alice').resolve(ph).data).toBe(OTHER_IBAN);
    expect(invoked).toHaveLength(0);
    const raw = readFileSync(book.file, 'utf8');
    expect(raw).not.toContain(OTHER_IBAN);
    const intent = book
      .entries()
      .filter((e) => e.kind === 'intent')
      .at(-1)!;
    expect(intent.decision?.reason).toMatch(/\[\[IBAN_/);
    expect(book.verify().ok).toBe(true);
  });

  it('the book filter also scrubs clear values in a decision reason', () => {
    const { book, piiGuard } = setup();
    piiGuard.registerKnownValues('employee-7', [{ value: 'Mortimer Grave', category: 'person-name' }]);
    book.append({
      kind: 'intent',
      correlationId: 'c-1',
      principal: 'alice',
      tool: 'x',
      system: 'hr',
      decision: { effect: 'deny', policies: [], reason: 'refused for Mortimer Grave' },
    });
    expect(readFileSync(book.file, 'utf8')).not.toContain('Mortimer');
  });

  it('fail-closed: a reason that cannot be pseudonymised is neither stored nor recorded', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gate-reason-'));
    const book = BookOfTheDead.open(join(dir, 'book'));
    const approvals = new ApprovalStore(join(dir, 'approvals'), book, undefined, {
      pseudonymiseText: () => {
        throw new Error('vault unavailable');
      },
    });
    const a = approvals.create({
      correlationId: 'c-2',
      system: 'hr',
      tool: 'hr_pay_employee',
      principal: 'alice',
      params: { amount: 1 },
      sensitivity: {},
      requiresSecondApproval: false,
    });
    const before = book.entries().length;
    expect(() => approvals.decide(a.id, { approver: 'bob', verdict: 'reject', reason: 'not on file' })).toThrow(
      /could not be checked for personal data \(vault unavailable\), so nothing was decided/,
    );
    expect(approvals.get(a.id)!.status).toBe('pending');
    expect(book.entries()).toHaveLength(before);
  });

  it('pseudonymises the reason with the hook before it is stored and recorded', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gate-reason-'));
    const book = BookOfTheDead.open(join(dir, 'book'));
    const approvals = new ApprovalStore(join(dir, 'approvals'), book, undefined, {
      pseudonymiseText: (_a, text) => text.replace('Mortimer Grave', '[[PII_0a0a]]'),
    });
    const a = approvals.create({
      correlationId: 'c-3',
      system: 'hr',
      tool: 'hr_pay_employee',
      principal: 'alice',
      params: { amount: 1 },
      sensitivity: {},
      requiresSecondApproval: false,
    });
    const r = approvals.decide(a.id, { approver: 'bob', verdict: 'reject', reason: 'Mortimer Grave left' });
    expect(r.reason).toBe('[[PII_0a0a]] left');
    expect(readFileSync(book.file, 'utf8')).not.toContain('Mortimer');
  });
});

describe('an approved write survives a restart', () => {
  it('the per-principal session is stable for a state directory, so placeholders keep working', async () => {
    const a = setup();
    const { t } = target();
    const r = await a.gate.execute(read(), t);
    const { iban } = (r as { data: { iban: string } }).data;
    const p = await a.gate.execute(write({ iban, amount: 1 }), t);
    if (p.status !== 'pending') throw new Error(p.status);

    // Restart: a new process over the same state directory and key.
    const b = open(a.dir, a.key);
    expect(b.piiGuard.session('alice').id).toBe(a.piiGuard.session('alice').id);
    b.approvals.decide(p.approvalId, { approver: 'bob', verdict: 'approve' });
    const second = target();
    const done = await b.gate.execute(write({ iban, amount: 1 }, { approvalId: p.approvalId }), second.t);
    expect(done.status, JSON.stringify(done)).toBe('ok');
    expect(second.invoked[0]).toEqual({ iban: IBAN, amount: 1 });
    // The same value read again after the restart gets the same placeholder.
    const again = await b.gate.execute(read(), second.t);
    expect((again as { data: { iban: string } }).data.iban).toBe(iban);
  });

  it('approved parameters resolve in the session recorded on the approval, not the caller session', async () => {
    const { gate, approvals, piiGuard } = setup();
    const { t, invoked } = target();
    const own = piiGuard.openSession();
    const r = await gate.execute(read({ pii: own }), t);
    const { iban } = (r as { data: { iban: string } }).data;
    const p = await gate.execute(write({ iban, amount: 1 }, { pii: own }), t);
    if (p.status !== 'pending') throw new Error(p.status);
    approvals.decide(p.approvalId, { approver: 'bob', verdict: 'approve' });
    // A reconnect opened another session for alice: the approval's own session still resolves its placeholders.
    const done = await gate.execute(
      write({ iban, amount: 1 }, { approvalId: p.approvalId, pii: piiGuard.openSession() }),
      t,
    );
    expect(done.status, JSON.stringify(done)).toBe('ok');
    expect(invoked.at(-1)).toEqual({ iban: IBAN, amount: 1 });
  });

  it('sessions stay bound to their principal: another principal never gets the same session', () => {
    const { piiGuard } = setup();
    expect(piiGuard.session('alice').id).not.toBe(piiGuard.session('carol').id);
    const other = new PiiGuard({ key: new Uint8Array(randomBytes(32)) });
    expect(other.session('alice').id).not.toBe(piiGuard.session('alice').id);
  });
});
