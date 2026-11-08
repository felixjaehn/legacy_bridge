import { chmodSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AuditLog } from '@legacy-bridge/audit-log';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { ApprovalStore, Gatekeeper, KillSwitch, PolicyEngine, type GateCall, type GateTarget } from '../src/index.ts';

const PERMIT_ALL = '@id("test-permit-all")\npermit (principal, action, resource);';
const PROCUREMENT = `
@id("procurement-read")
permit (principal in Group::"procurement", action == Action::"read", resource in System::"inforecord");
@id("procurement-write")
permit (principal in Group::"procurement", action == Action::"write", resource in System::"inforecord");
`;

function setup(policies = PROCUREMENT) {
  const dir = mkdtempSync(join(tmpdir(), 'gate-'));
  const book = AuditLog.open(join(dir, 'book'));
  const approvals = new ApprovalStore(join(dir, 'approvals'), book);
  const killSwitch = new KillSwitch(join(dir, 'kill-switch.json'));
  const engine = PolicyEngine.load({ appPolicies: [policies] });
  const gate = new Gatekeeper({
    engine,
    book,
    approvals,
    killSwitch,
    approvalUrl: (id) => `http://localhost/approve/${id}`,
  });
  return { dir, book, approvals, killSwitch, engine, gate };
}

function target(): GateTarget & { invoke: ReturnType<typeof vi.fn>; dryRun: ReturnType<typeof vi.fn> } {
  return {
    invoke: vi.fn(async (p: Record<string, unknown>) => ({ data: { echoed: p }, documentNumber: '5300000123' })),
    dryRun: vi.fn(async (p: Record<string, unknown>) => ({ ok: true, wouldChange: p })),
  } as never;
}

const alice = { id: 'alice', groups: ['procurement'] };
const bob = { id: 'bob', groups: ['procurement'] };

const writeCall = (over: Partial<GateCall> = {}): GateCall => ({
  principal: alice,
  system: 'inforecord',
  tool: 'inforecord_create_price_validity',
  classification: 'write',
  params: { InfoRecord: '5300000123', Price: '13.10' },
  intent: 'Apply new supplier price from mail',
  ...over,
});

describe('PolicyEngine', () => {
  it('validates base policies against the schema', () => {
    expect(PolicyEngine.load({ appPolicies: [PROCUREMENT] }).validationErrors()).toEqual([]);
  });

  it('denies by default and names determining policies (Req 1.2, 1.4)', () => {
    const engine = PolicyEngine.load({ appPolicies: [PROCUREMENT] });
    const base = { system: 'inforecord', tool: 't', context: PolicyEngine.emptyContext() };
    expect(engine.decide({ ...base, principal: { id: 'eve', groups: [] }, action: 'read' }).effect).toBe('deny');
    const ok = engine.decide({ ...base, principal: alice, action: 'read' });
    expect(ok).toMatchObject({ effect: 'allow', policies: ['procurement-read'] });
  });

  it('denies when a policy errors at evaluation time (Req 1.3)', () => {
    const engine = PolicyEngine.load({
      appPolicies: ['@id("weird")\npermit (principal, action, resource) when { principal.nope == 1 };'],
      validate: false,
    });
    const d = engine.decide({
      principal: alice,
      action: 'read',
      system: 's',
      tool: 't',
      context: PolicyEngine.emptyContext(),
    });
    expect(d.effect).toBe('deny');
  });

  it('rejects app policies that try to reuse a base policy id', () => {
    expect(() =>
      PolicyEngine.load({
        appPolicies: ['@id("base-write-needs-other-approver")\npermit (principal, action, resource);'],
      }),
    ).toThrow(/reserved/);
  });

  it('never allows a write without a distinct approver, even with permit-all (Req 2.1, 2.2, 2.5, 4) – PBT', () => {
    const engine = PolicyEngine.load({ appPolicies: [PERMIT_ALL] });
    const person = fc.constantFrom('alice', 'bob', 'carol', '');
    fc.assert(
      fc.property(
        fc.constantFrom('alice', 'bob', 'carol'),
        fc.constantFrom('read', 'write', 'critical') as fc.Arbitrary<'read' | 'write' | 'critical'>,
        fc.constantFrom('none', 'pending', 'approved', 'rejected', 'expired'),
        person,
        person,
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (principalId, action, status, approver, secondApprover, requiresSecondApproval, toolKilled, writesKilled) => {
          const d = engine.decide({
            principal: { id: principalId, groups: [] },
            action,
            system: 's',
            tool: 't',
            context: {
              approval: { status, approver, secondApprover },
              requiresSecondApproval,
              toolKilled,
              writesKilled,
              autoApproved: false,
              facts: { labels: [] },
            },
          });
          if (d.effect !== 'allow') return;
          expect(toolKilled).toBe(false);
          if (action === 'read') return;
          expect(writesKilled).toBe(false);
          expect(status).toBe('approved');
          expect(approver).not.toBe('');
          expect(approver).not.toBe(principalId);
          if (requiresSecondApproval) {
            expect(secondApprover).not.toBe('');
            expect(secondApprover).not.toBe(principalId);
            expect(secondApprover).not.toBe(approver);
          }
        },
      ),
      { numRuns: 1000 },
    );
  });
});

describe('Gatekeeper.execute', () => {
  it('lets reads through and records intent + outcome', async () => {
    const { gate, book } = setup();
    const t = target();
    const r = await gate.execute({ ...writeCall(), classification: 'read', tool: 'inforecord_read' }, t);
    expect(r.status).toBe('ok');
    expect(t.invoke).toHaveBeenCalledOnce();
    const entries = book.byCorrelation(r.correlationId);
    expect(entries.map((e) => e.kind)).toEqual(['intent', 'outcome']);
    expect(entries[0]!.decision).toMatchObject({ effect: 'allow', policies: ['procurement-read'] });
    expect(entries[1]!.result).toMatchObject({ status: 'ok', documentNumber: '5300000123' });
    expect(entries[1]!.result!.responseHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('hands the target an approval only for approved writes, never for reads (RFC commit gate)', async () => {
    const { gate, approvals } = setup();
    const t = target();
    const pending = await gate.execute(writeCall(), t);
    if (pending.status !== 'pending') throw new Error('expected pending');
    // A read that carries a (still pending) approval id must not look approved to the adapter.
    const read = await gate.execute(
      { ...writeCall(), classification: 'read', tool: 'inforecord_read', approvalId: pending.approvalId },
      t,
    );
    expect(read.status).not.toBe('ok');
    const plainRead = await gate.execute({ ...writeCall(), classification: 'read', tool: 'inforecord_read' }, t);
    expect(plainRead.status).toBe('ok');
    expect(t.invoke).toHaveBeenLastCalledWith(expect.anything(), { correlationId: plainRead.correlationId });
    approvals.decide(pending.approvalId, { approver: 'bob', verdict: 'approve' });
    await gate.execute(writeCall({ approvalId: pending.approvalId }), t);
    expect(t.invoke).toHaveBeenLastCalledWith(expect.anything(), {
      correlationId: pending.correlationId,
      approval: { id: pending.approvalId, approver: 'bob' },
    });
  });

  it('blocks unknown principals and writes a blocked outcome (Req 3.3)', async () => {
    const { gate, book } = setup();
    const t = target();
    const r = await gate.execute(writeCall({ principal: { id: 'eve', groups: [] } }), t);
    expect(r.status).toBe('blocked');
    expect(t.invoke).not.toHaveBeenCalled();
    expect(t.dryRun).not.toHaveBeenCalled();
    expect(book.byCorrelation(r.correlationId).at(-1)!.result!.status).toBe('blocked');
  });

  it('turns an unapproved write into a pending approval with dry run (Req 2.3)', async () => {
    const { gate, approvals, book } = setup();
    const t = target();
    const r = await gate.execute(writeCall(), t);
    expect(r.status).toBe('pending');
    if (r.status !== 'pending') return;
    expect(t.invoke).not.toHaveBeenCalled();
    expect(t.dryRun).toHaveBeenCalledOnce();
    expect(r.approvalUrl).toBe(`http://localhost/approve/${r.approvalId}`);
    const a = approvals.get(r.approvalId)!;
    expect(a).toMatchObject({ status: 'pending', principal: 'alice', params: writeCall().params });
    expect(book.byCorrelation(r.correlationId).map((e) => e.kind)).toEqual(['intent', 'approval', 'outcome']);
  });

  it('opens no approval when requireValidDryRun is set and the dry run fails or reports valid: false', async () => {
    const { gate, approvals, book } = setup();
    const invalid = target();
    invalid.dryRun.mockResolvedValueOnce({ valid: false, message: 'Record 1: Price is too long.' });
    const r = await gate.execute(writeCall({ requireValidDryRun: true }), invalid);
    expect(r.status).toBe('error');
    if (r.status !== 'error') return;
    expect(r.message).toMatch(/dry run .* failed, so no approval was opened: Record 1: Price is too long\./);
    expect(approvals.list()).toHaveLength(0);
    expect(invalid.invoke).not.toHaveBeenCalled();
    const recorded = book.byCorrelation(r.correlationId);
    expect(recorded.map((e) => e.kind)).toEqual(['intent', 'outcome']);
    expect(recorded[1]!.result!.status).toBe('error');

    const throwing = target();
    throwing.dryRun.mockRejectedValueOnce(new Error('target unreachable'));
    const t = await gate.execute(writeCall({ requireValidDryRun: true }), throwing);
    expect(t.status).toBe('error');
    expect(approvals.list()).toHaveLength(0);

    // without a dry run there is nothing to validate: refused as well, never approved blind
    const none = { invoke: vi.fn() } as never as GateTarget;
    expect((await gate.execute(writeCall({ requireValidDryRun: true }), none)).status).toBe('error');
    expect(approvals.list()).toHaveLength(0);

    // a valid dry run still opens the approval; without the flag a failed dry run is shown to the approver as before
    expect((await gate.execute(writeCall({ requireValidDryRun: true }), target())).status).toBe('pending');
    const shown = target();
    shown.dryRun.mockResolvedValueOnce({ valid: false, message: 'x' });
    expect((await gate.execute(writeCall(), shown)).status).toBe('pending');
    expect(approvals.list()).toHaveLength(2);
  });

  it('requireValidDryRun also refuses a failed OData check ({ ok: false }) and unrecognised dry-run results', async () => {
    const { gate, approvals } = setup();
    const odata = target();
    odata.dryRun.mockResolvedValueOnce({ ok: false, check: 'CheckOrder', message: 'Supplier is blocked' });
    const r = await gate.execute(writeCall({ requireValidDryRun: true }), odata);
    expect(r.status).toBe('error');
    expect(r.status === 'error' && r.message).toMatch(/no approval was opened: Supplier is blocked/);
    for (const d of [null, 'passed', {}, { message: 'fine' }]) {
      const t = target();
      t.dryRun.mockResolvedValueOnce(d);
      expect((await gate.execute(writeCall({ requireValidDryRun: true }), t)).status, JSON.stringify(d)).toBe('error');
    }
    expect(approvals.list()).toHaveLength(0);
    // without the flag the approver still sees whatever the dry run returned
    const shown = target();
    shown.dryRun.mockResolvedValueOnce({ ok: false, message: 'x' });
    expect((await gate.execute(writeCall(), shown)).status).toBe('pending');
  });

  it('rejects self-approval (Req 2.4)', async () => {
    const { gate, approvals } = setup();
    const r = await gate.execute(writeCall(), target());
    if (r.status !== 'pending') throw new Error('expected pending');
    expect(() => approvals.decide(r.approvalId, { approver: 'alice', verdict: 'approve' })).toThrow(/own request/);
  });

  it('executes after approval with the approved (corrected) params, exactly once (Req 2.6, 2.7)', async () => {
    const { gate, approvals, book } = setup();
    const t = target();
    const first = await gate.execute(writeCall(), t);
    if (first.status !== 'pending') throw new Error('expected pending');
    approvals.decide(first.approvalId, { approver: 'bob', verdict: 'approve', corrections: { Price: '13.05' } });

    const retry = await gate.execute(
      writeCall({ approvalId: first.approvalId, params: { InfoRecord: 'X', Price: '99' } }),
      t,
    );
    expect(retry.status).toBe('ok');
    expect(t.invoke).toHaveBeenCalledWith(
      { InfoRecord: '5300000123', Price: '13.05' },
      { correlationId: first.correlationId, approval: { id: first.approvalId, approver: 'bob' } },
    );
    const approvalEntry = book.find((e) => e.kind === 'approval' && e.approval?.status === 'approved')[0]!;
    expect(approvalEntry.approval!.corrections).toEqual([{ field: 'Price', proposed: '13.10', approved: '13.05' }]);

    const again = await gate.execute(writeCall({ approvalId: first.approvalId }), t);
    expect(again.status).toBe('blocked');
    expect(t.invoke).toHaveBeenCalledOnce();
  });

  it('records corrections as "agent proposed X, human set Y" and redacts sensitive values (audit rules)', async () => {
    const { gate, approvals, book } = setup();
    const r = await gate.execute(
      writeCall({
        params: { InfoRecord: '5300000123', Price: '13.10', Iban: 'XX00 1111 2222' },
        sensitivity: { Iban: 'secret' },
      }),
      target(),
    );
    if (r.status !== 'pending') throw new Error('expected pending');
    approvals.decide(r.approvalId, {
      approver: 'bob',
      verdict: 'approve',
      corrections: { Price: '13.05', Iban: 'XX00 3333 4444' },
    });
    const entry = book.find((e) => e.kind === 'approval' && e.approval?.status === 'approved')[0]!;
    const message = (entry.data as { message: string }).message;
    expect(message).toContain('Price: agent proposed "13.10", human set "13.05"');
    const raw = readFileSync(book.file, 'utf8');
    expect(raw).not.toContain('XX00 1111 2222');
    expect(raw).not.toContain('XX00 3333 4444');
    expect(entry.approval!.corrections!.find((c) => c.field === 'Iban')!.approved).toMatch(/^\[redacted sha256:/);
    // The approval file itself keeps the real values so the approved write can run.
    expect(approvals.get(r.approvalId)!.approvedParams!.Iban).toBe('XX00 3333 4444');
  });

  it('requires a second, different approver above the threshold (Req 2.5)', async () => {
    const { gate, approvals } = setup();
    const t = target();
    const call = writeCall({ requiresSecondApproval: true });
    const r = await gate.execute(call, t);
    if (r.status !== 'pending') throw new Error('expected pending');
    approvals.decide(r.approvalId, { approver: 'bob', verdict: 'approve' });
    expect((await gate.execute({ ...call, approvalId: r.approvalId }, t)).status).toBe('pending');
    expect(() => approvals.decide(r.approvalId, { approver: 'bob', verdict: 'approve' })).toThrow(/different/);
    approvals.decide(r.approvalId, { approver: 'carol', verdict: 'approve' });
    expect((await gate.execute({ ...call, approvalId: r.approvalId }, t)).status).toBe('ok');
  });

  it('rejects approvals used for another tool or principal', async () => {
    const { gate, approvals, book } = setup();
    const t = target();
    const r = await gate.execute(writeCall(), t);
    if (r.status !== 'pending') throw new Error('expected pending');
    approvals.decide(r.approvalId, { approver: 'bob', verdict: 'approve' });
    const other = await gate.execute(
      writeCall({ approvalId: r.approvalId, tool: 'inforecord_delete', principal: bob }),
      t,
    );
    expect(other.status).toBe('blocked');
    expect(t.invoke).not.toHaveBeenCalled();
    // A foreign attempt gets its own correlation id: it cannot write into someone else's approval story.
    expect(other.correlationId).not.toBe(r.correlationId);
    expect(book.byCorrelation(other.correlationId).map((e) => e.kind)).toEqual(['intent', 'outcome']);
  });

  it('links refused attempts with a rejected or used approval to the approval story (one correlation id)', async () => {
    const { gate, approvals, book } = setup();
    const t = target();
    const rejected = await gate.execute(writeCall(), t);
    if (rejected.status !== 'pending') throw new Error('expected pending');
    approvals.decide(rejected.approvalId, { approver: 'bob', verdict: 'reject', reason: 'wrong price' });
    const late = await gate.execute(writeCall({ approvalId: rejected.approvalId }), t);
    expect(late).toMatchObject({ status: 'blocked', correlationId: rejected.correlationId });

    const used = await gate.execute(writeCall(), t);
    if (used.status !== 'pending') throw new Error('expected pending');
    approvals.decide(used.approvalId, { approver: 'bob', verdict: 'approve' });
    expect((await gate.execute(writeCall({ approvalId: used.approvalId }), t)).status).toBe('ok');
    const replay = await gate.execute(writeCall({ approvalId: used.approvalId }), t);
    expect(replay).toMatchObject({ status: 'blocked', correlationId: used.correlationId });
    expect(t.invoke).toHaveBeenCalledTimes(1);
    expect(
      book
        .byCorrelation(used.correlationId)
        .filter((e) => e.kind !== 'approval')
        .map((e) => `${e.kind}:${e.result?.status ?? e.decision?.effect}`),
    ).toEqual(['intent:deny', 'outcome:pending', 'intent:allow', 'outcome:ok', 'intent:deny', 'outcome:blocked']);
  });

  it('closes the intent with an error outcome when the approval request cannot be recorded', async () => {
    const { gate, book, approvals } = setup();
    const append = book.append.bind(book);
    vi.spyOn(book, 'append').mockImplementation((e) => {
      if (e.kind === 'approval') throw new Error('Audit log: disk full');
      return append(e);
    });
    const r = await gate.execute(writeCall(), target());
    expect(r).toMatchObject({ status: 'error', message: expect.stringMatching(/^Call refused: .*disk full/) });
    expect(approvals.list()).toEqual([]);
    expect(book.byCorrelation(r.correlationId).map((e) => `${e.kind}:${e.result?.status ?? ''}`)).toEqual([
      'intent:',
      'outcome:error',
    ]);
    expect(book.verify().openCorrelations).toEqual([]);
  });

  it('expires approvals (Req 2.7)', async () => {
    const { gate, approvals } = setup();
    const r = await gate.execute(writeCall(), target());
    if (r.status !== 'pending') throw new Error('expected pending');
    approvals.decide(r.approvalId, { approver: 'bob', verdict: 'approve' });
    approvals.now = () => Date.now() + 25 * 3600_000;
    const t = target();
    expect((await gate.execute(writeCall({ approvalId: r.approvalId }), t)).status).toBe('blocked');
    expect(t.invoke).not.toHaveBeenCalled();
  });

  it('fails closed when the audit log cannot be written (Req 3.2)', async () => {
    const { gate, book } = setup();
    const t = target();
    await gate.execute({ ...writeCall(), classification: 'read' }, t); // creates the file
    t.invoke.mockClear();
    chmodSync(book.file, 0o444);
    try {
      const r = await gate.execute({ ...writeCall(), classification: 'read' }, t);
      expect(r.status).toBe('error');
      expect(t.invoke).not.toHaveBeenCalled();
    } finally {
      chmodSync(book.file, 0o644);
    }
  });

  it('honours the kill switch for one tool and for all writes (Req 4)', async () => {
    const { gate, killSwitch } = setup();
    const t = target();
    killSwitch.block('inforecord_read');
    expect((await gate.execute({ ...writeCall(), classification: 'read', tool: 'inforecord_read' }, t)).status).toBe(
      'blocked',
    );
    killSwitch.release('inforecord_read');
    killSwitch.setWritesKilled(true);
    expect((await gate.execute({ ...writeCall(), classification: 'read', tool: 'inforecord_read' }, t)).status).toBe(
      'ok',
    );
    expect((await gate.execute(writeCall(), t)).status).toBe('blocked');
  });

  it('redacts sensitive params in the chain', async () => {
    const { gate, book } = setup();
    await gate.execute(
      {
        ...writeCall(),
        classification: 'read',
        params: { iban: 'DE89370400440532013000' },
        sensitivity: { iban: 'personal' },
      },
      target(),
    );
    expect(readFileSync(book.file, 'utf8')).not.toMatch(/DE8937/);
  });

  it('only invokes the target after approval and with the approved params (PBT)', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.dictionary(fc.constantFrom('Price', 'Currency', 'ValidFrom'), fc.string({ maxLength: 8 }), { minKeys: 1 }),
        fc.option(fc.dictionary(fc.constantFrom('Price', 'Currency', 'ValidFrom'), fc.string({ maxLength: 8 })), {
          nil: undefined,
        }),
        fc.constantFrom('approve', 'reject', 'none'),
        fc.dictionary(fc.constantFrom('Price', 'Currency', 'Evil'), fc.string({ maxLength: 8 })),
        async (params, corrections, verdict, retryParams) => {
          const { gate, approvals } = setup();
          const t = target();
          const r = await gate.execute(writeCall({ params }), t);
          if (r.status !== 'pending') throw new Error('expected pending');
          if (verdict !== 'none') {
            approvals.decide(r.approvalId, { approver: 'bob', verdict, ...(corrections ? { corrections } : {}) });
          }
          const retry = await gate.execute(writeCall({ approvalId: r.approvalId, params: retryParams }), t);
          if (verdict !== 'approve') {
            expect(retry.status).not.toBe('ok');
            expect(t.invoke).not.toHaveBeenCalled();
            return;
          }
          expect(retry.status).toBe('ok');
          const allowedCorrections = Object.fromEntries(Object.entries(corrections ?? {}).filter(([k]) => k in params));
          expect(t.invoke).toHaveBeenCalledWith(
            { ...params, ...allowedCorrections },
            expect.objectContaining({ approval: expect.objectContaining({ approver: 'bob' }) }),
          );
        },
      ),
      { numRuns: 40 },
    );
  });
});
