import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AuditLog } from '@legacy-bridge/audit-log';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
  ApprovalStore,
  Gatekeeper,
  KillSwitch,
  PolicyEngine,
  type Action,
  type GateCall,
  type GateFacts,
  type GateTarget,
} from '../src/index.ts';

const WRITE = `
@id("buyers-write")
permit (principal in Group::"buyers", action in [Action::"write", Action::"critical"], resource in System::"purchasing");
`;
const AUTO_SMALL = `
@id("auto-small-orders")
permit (principal in Group::"buyers", action == Action::"autoApprove", resource == Tool::"purchasing/po_create")
when {
  context.facts has amount && context.facts.amount < 50000 &&
  context.facts has currency && context.facts.currency == "EUR" &&
  context.facts has counterparty && ["17300001", "17300002"].contains(context.facts.counterparty)
};
`;
const AUTO_ALL = `
@id("auto-everything")
permit (principal, action == Action::"autoApprove", resource);
`;

function setup(policies: string[] = [WRITE, AUTO_SMALL]) {
  const dir = mkdtempSync(join(tmpdir(), 'gate-auto-'));
  const book = AuditLog.open(join(dir, 'book'));
  const approvals = new ApprovalStore(join(dir, 'approvals'), book);
  const killSwitch = new KillSwitch(join(dir, 'kill-switch.json'));
  const engine = PolicyEngine.load({ appPolicies: policies });
  const gate = new Gatekeeper({ engine, book, approvals, killSwitch, approvalUrl: (id) => `http://localhost/a/${id}` });
  return { book, approvals, killSwitch, engine, gate };
}

function target(dryRun: unknown = { testRun: true, wouldSucceed: true, messages: [] }) {
  return {
    invoke: vi.fn(async (_params: Record<string, unknown>, _execution?: unknown) => ({
      data: { created: true },
      documentNumber: '4500000007',
    })),
    dryRun: vi.fn(async () => dryRun),
  };
}

const alice = { id: 'alice', groups: ['buyers'] };
const SMALL: GateFacts = {
  amount: 11500,
  currency: 'EUR',
  counterparty: '17300001',
  labels: ['priced-from-info-record'],
};

const call = (over: Partial<GateCall> = {}): GateCall => ({
  principal: alice,
  system: 'purchasing',
  tool: 'po_create',
  classification: 'write',
  params: { VENDOR: '17300001', QUANTITY: '1000' },
  intent: 'Weekly replenishment',
  facts: SMALL,
  ...over,
});

describe('autoApprove: rules for writes that run without a human', () => {
  it('(a) without an autoApprove permit a write still waits for a different person', async () => {
    const { gate } = setup([WRITE]);
    const t = target();
    const r = await gate.execute(call(), t);
    expect(r.status).toBe('pending');
    expect(t.invoke).not.toHaveBeenCalled();
  });

  it('(b) a matching permit runs the write once, records the policy ids and the facts, intent and outcome linked', async () => {
    const { gate, book, approvals } = setup();
    const t = target();
    const r = await gate.execute(call(), t);
    expect(r).toMatchObject({ status: 'ok', documentNumber: '4500000007', autoApprovedBy: ['auto-small-orders'] });
    if (r.status !== 'ok') return;
    expect(r.approvalId).toBeUndefined();
    expect(approvals.list()).toEqual([]);
    expect(t.dryRun).toHaveBeenCalledOnce();
    expect(t.invoke).toHaveBeenCalledOnce();
    expect(t.invoke).toHaveBeenCalledWith(expect.anything(), {
      correlationId: r.correlationId,
      autoApproval: { policies: ['auto-small-orders'] },
    });
    const entries = book.byCorrelation(r.correlationId);
    expect(entries.map((e) => e.kind)).toEqual(['intent', 'outcome']);
    const intent = entries[0]!;
    expect(intent.decision).toMatchObject({ effect: 'allow' });
    expect(intent.decision!.policies).toEqual(expect.arrayContaining(['buyers-write', 'auto-small-orders']));
    expect(intent.approval).toMatchObject({ status: 'approved', autoApprovedBy: ['auto-small-orders'] });
    expect(intent.approval!.approver).toBeUndefined();
    expect(intent.data).toMatchObject({
      facts: { amount: 11500, currency: 'EUR', labels: ['priced-from-info-record'] },
    });
    expect(entries[1]!.result).toMatchObject({ status: 'ok', documentNumber: '4500000007' });
    expect(book.verify().ok).toBe(true);
  });

  it('(b2) facts that do not match the rule (amount, currency, supplier) wait for a human', async () => {
    const { gate } = setup();
    for (const facts of [
      { ...SMALL, amount: 50000 },
      { ...SMALL, currency: 'USD' },
      { ...SMALL, counterparty: '17300004' },
    ]) {
      const t = target();
      expect((await gate.execute(call({ facts }), t)).status).toBe('pending');
      expect(t.invoke).not.toHaveBeenCalled();
    }
  });

  it('(c) critical operations are never auto-approved', async () => {
    const { gate } = setup([WRITE, AUTO_ALL]);
    const t = target();
    expect((await gate.execute(call({ classification: 'critical' }), t)).status).toBe('pending');
    expect(t.invoke).not.toHaveBeenCalled();
  });

  it('(d) above the four-eyes threshold a write is never auto-approved', async () => {
    const { gate } = setup([WRITE, AUTO_ALL]);
    const t = target();
    expect((await gate.execute(call({ requiresSecondApproval: true }), t)).status).toBe('pending');
    expect(t.invoke).not.toHaveBeenCalled();
  });

  it('(e) the global writes kill switch and the tool kill switch block auto-approved writes', async () => {
    const { gate, killSwitch } = setup();
    killSwitch.setWritesKilled(true);
    const t = target();
    expect((await gate.execute(call(), t)).status).toBe('blocked');
    killSwitch.setWritesKilled(false);
    killSwitch.block('po_create');
    expect((await gate.execute(call(), t)).status).toBe('blocked');
    expect(t.invoke).not.toHaveBeenCalled();
    expect(t.dryRun).not.toHaveBeenCalled();
  });

  it('(f) a failed dry run stops an auto-approved write and records an error outcome', async () => {
    const failing: unknown[] = [
      { error: 'target unreachable' },
      { valid: false, message: 'Record 1: Price is too long.' },
      { testRun: true, wouldSucceed: false, messages: [{ type: 'E', message: 'Quantity 50 is below the minimum' }] },
    ];
    for (const d of failing) {
      const { gate, book } = setup();
      const t = target(d);
      const r = await gate.execute(call(), t);
      expect(r.status).toBe('error');
      if (r.status !== 'error') continue;
      expect(r.message).toMatch(/dry run .* failed, so it was not executed/);
      expect(t.invoke).not.toHaveBeenCalled();
      const entries = book.byCorrelation(r.correlationId);
      expect(entries.map((e) => e.kind)).toEqual(['intent', 'outcome']);
      expect(entries[1]!.result!.status).toBe('error');
      expect(entries[1]!.data).toHaveProperty('dryRun');
    }
    const { gate } = setup();
    const throwing = target();
    throwing.dryRun.mockRejectedValueOnce(new Error('connection refused'));
    expect((await gate.execute(call(), throwing)).status).toBe('error');
    expect(throwing.invoke).not.toHaveBeenCalled();
    const r = await gate.execute(
      call(),
      target({
        testRun: true,
        wouldSucceed: false,
        messages: [{ type: 'E', message: 'Quantity 50 is below the minimum' }],
      }),
    );
    expect(r.status === 'error' && r.message).toMatch(/Quantity 50 is below the minimum/);
  });

  it('(f2) a target without a dry run is never auto-approved: the write waits for a different person', async () => {
    const { gate, approvals } = setup([WRITE, AUTO_ALL]);
    const t = { invoke: vi.fn(async () => ({ data: { created: true }, documentNumber: '4500000008' })) };
    const r = await gate.execute(call(), t);
    expect(r.status).toBe('pending');
    expect(t.invoke).not.toHaveBeenCalled();
    expect(approvals.list()).toHaveLength(1);
  });

  it('(f3) the passing dry run is on the record: the outcome entry holds its pseudonymised result', async () => {
    const { gate, book } = setup();
    const t = target({
      testRun: true,
      wouldSucceed: true,
      messages: [{ type: 'S', message: 'Order would be created; questions to buyer@example.com' }],
    });
    const r = await gate.execute(call(), t);
    expect(r.status).toBe('ok');
    const outcome = book.byCorrelation(r.correlationId).find((e) => e.kind === 'outcome')!;
    expect(outcome.data).toMatchObject({ dryRun: { testRun: true, wouldSucceed: true } });
    const text = JSON.stringify(outcome.data);
    expect(text).not.toContain('buyer@example.com');
    expect(text).toMatch(/\[\[EMAIL_[0-9a-f]+\]\]/);
    expect(book.verify().ok).toBe(true);
  });

  it('(f5) a failed OData check ({ ok: false }) stops an auto-approved write and its message is shown', async () => {
    const { gate, book } = setup([WRITE, AUTO_ALL]);
    const t = target({ ok: false, check: 'CheckPurchaseOrder', message: 'Supplier 17300001 is blocked for ordering' });
    const r = await gate.execute(call(), t);
    expect(r.status).toBe('error');
    if (r.status !== 'error') return;
    expect(r.message).toMatch(/dry run .* failed, so it was not executed: Supplier 17300001 is blocked for ordering/);
    expect(t.invoke).not.toHaveBeenCalled();
    const entries = book.byCorrelation(r.correlationId);
    expect(entries.map((e) => e.kind)).toEqual(['intent', 'outcome']);
    expect(entries[1]!.result!.status).toBe('error');
    expect(entries[1]!.data).toMatchObject({ dryRun: { ok: false, check: 'CheckPurchaseOrder' } });
  });

  it('(f6) only a recognised success shape counts as passed; anything else stops the auto-approved write', async () => {
    const unrecognised: unknown[] = [
      null,
      false,
      true,
      0,
      'passed',
      [],
      {},
      { message: 'looks fine' },
      { ok: 'yes' },
      { wouldSucceed: 1 },
      { ok: true, wouldSucceed: false },
      { valid: true, ok: false },
    ];
    for (const d of unrecognised) {
      const { gate } = setup([WRITE, AUTO_ALL]);
      const t = target(d);
      const r = await gate.execute(call(), t);
      expect(r.status, JSON.stringify(d)).toBe('error');
      expect(t.invoke).not.toHaveBeenCalled();
    }
    for (const d of [
      { ok: true, check: 'CheckPurchaseOrder' },
      { valid: true },
      { testRun: true, wouldSucceed: true },
    ]) {
      const { gate } = setup([WRITE, AUTO_ALL]);
      const t = target(d);
      expect((await gate.execute(call(), t)).status, JSON.stringify(d)).toBe('ok');
      expect(t.invoke).toHaveBeenCalledOnce();
    }
  });

  it('(f7) PBT: an auto-approved write runs only when its dry run reports success and no failure', async () => {
    const s = setup([WRITE, AUTO_ALL]);
    const flag = fc.constantFrom(true, false, undefined, 'true', 1, null);
    const dryRunArb = fc.oneof(
      fc.record(
        { ok: flag, valid: flag, wouldSucceed: flag, error: fc.option(fc.string(), { nil: undefined }) },
        { requiredKeys: [] },
      ),
      fc.constantFrom(null, false, true, 'ok', 0, [] as unknown[]),
    );
    await fc.assert(
      fc.asyncProperty(dryRunArb, async (d) => {
        const t = target(d);
        await s.gate.execute(call(), t);
        if (t.invoke.mock.calls.length === 0) return;
        const r = d as { ok?: unknown; valid?: unknown; wouldSucceed?: unknown; error?: unknown };
        expect(typeof d === 'object' && d !== null && !Array.isArray(d)).toBe(true);
        expect(r.error).toBeUndefined();
        expect([r.ok, r.valid, r.wouldSucceed]).not.toContain(false);
        expect([r.ok, r.valid, r.wouldSucceed]).toContain(true);
      }),
      { numRuns: 200 },
    );
  });

  it('(f4) Cedar sees the real classification of an autoApprove request: critical and unknown tools are forbidden', () => {
    const engine = PolicyEngine.load({ appPolicies: [AUTO_ALL] });
    const req = { principal: alice, action: 'autoApprove' as const, system: 's', tool: 't' };
    const ctx = PolicyEngine.emptyContext();
    expect(engine.decide({ ...req, classification: 'write', context: ctx }).effect).toBe('allow');
    for (const classification of ['critical', 'read', undefined] as const) {
      const d = engine.decide({ ...req, ...(classification ? { classification } : {}), context: ctx });
      expect(d).toMatchObject({ effect: 'deny', policies: ['base-auto-approve-writes-only'] });
    }
  });

  it('(g) facts missing an attribute the rule needs are not auto-approved; invalid amounts are refused', async () => {
    const { gate } = setup();
    const t = target();
    expect((await gate.execute(call({ facts: { labels: [] } }), t)).status).toBe('pending');
    expect((await gate.execute(call({ facts: undefined }), t)).status).toBe('pending');
    const bad = await gate.execute(call({ facts: { ...SMALL, amount: 115.5 } }), t);
    expect(bad.status).toBe('blocked');
    expect(bad.status === 'blocked' && bad.reason).toMatch(/whole number of minor units/);
    expect(t.invoke).not.toHaveBeenCalled();
  });

  it('(g2) a policy that reads an optional fact without a `has` guard fails schema validation on load', () => {
    expect(() =>
      PolicyEngine.load({
        appPolicies: [
          '@id("unguarded")\npermit (principal, action == Action::"autoApprove", resource) when { context.facts.amount < 100 };',
        ],
      }),
    ).toThrow(/do not match the schema/);
  });

  it('(h) no audit entry, no action: an intent that cannot be written stops the auto-approved write', async () => {
    const { gate, book } = setup();
    vi.spyOn(book, 'append').mockImplementation(() => {
      throw new Error('Audit log: disk full');
    });
    const t = target();
    const r = await gate.execute(call(), t);
    expect(r.status).toBe('error');
    expect(t.invoke).not.toHaveBeenCalled();
    expect(t.dryRun).not.toHaveBeenCalled();
  });

  it('(i) PBT: no write runs without a human unless it is a write under the threshold, no kill switch, and a permit matched', async () => {
    const policySets: Record<string, string[]> = {
      none: [WRITE],
      small: [WRITE, AUTO_SMALL],
      all: [WRITE, AUTO_ALL],
    };
    const engines = Object.fromEntries(Object.entries(policySets).map(([k, p]) => [k, setup(p)]));
    const factsArb: fc.Arbitrary<GateFacts | undefined> = fc.option(
      fc.record(
        {
          amount: fc.integer({ min: 0, max: 200000 }),
          currency: fc.constantFrom('EUR', 'USD'),
          counterparty: fc.constantFrom('17300001', '17300004'),
          labels: fc.array(fc.constantFrom('a', 'b'), { maxLength: 2 }),
        },
        { requiredKeys: ['labels'] },
      ),
      { nil: undefined },
    );
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('read', 'write', 'critical') as fc.Arbitrary<Action>,
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        factsArb,
        fc.constantFrom('none', 'small', 'all'),
        async (classification, requiresSecondApproval, writesKilled, toolKilled, facts, set) => {
          const s = engines[set]!;
          s.killSwitch.setWritesKilled(writesKilled);
          if (toolKilled) s.killSwitch.block('po_create');
          else s.killSwitch.release('po_create');
          const t = target();
          const r = await s.gate.execute(
            call({ classification, requiresSecondApproval, ...(facts ? { facts } : { facts: undefined }) }),
            t as GateTarget,
          );
          if (classification === 'read' || t.invoke.mock.calls.length === 0) return;
          expect(r.status).toBe('ok');
          expect(classification).toBe('write');
          expect(requiresSecondApproval).toBe(false);
          expect(writesKilled).toBe(false);
          expect(toolKilled).toBe(false);
          expect(set).not.toBe('none');
          const exec = t.invoke.mock.calls[0]![1] as { approval?: unknown; autoApproval?: { policies: string[] } };
          expect(exec.approval).toBeUndefined();
          expect(exec.autoApproval!.policies.length).toBeGreaterThan(0);
          if (set === 'small') {
            expect(facts).toMatchObject({ currency: 'EUR', counterparty: '17300001' });
            expect(facts!.amount!).toBeLessThan(50000);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('(i2) PBT on the engine: write passes without an approver only through autoApproved; critical never does', () => {
    const engine = PolicyEngine.load({ appPolicies: ['@id("permit-all")\npermit (principal, action, resource);'] });
    fc.assert(
      fc.property(
        fc.constantFrom('write', 'critical') as fc.Arbitrary<'write' | 'critical'>,
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (action, autoApproved, requiresSecondApproval, writesKilled) => {
          const d = engine.decide({
            principal: alice,
            action,
            system: 's',
            tool: 't',
            context: { ...PolicyEngine.emptyContext(), autoApproved, requiresSecondApproval, writesKilled },
          });
          if (d.effect !== 'allow') return;
          expect(action).toBe('write');
          expect(autoApproved).toBe(true);
          expect(requiresSecondApproval).toBe(false);
          expect(writesKilled).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
    const ctx = { ...PolicyEngine.emptyContext(), requiresSecondApproval: true };
    const req = { principal: alice, system: 's', tool: 't', context: ctx, classification: 'write' as const };
    expect(engine.decide({ ...req, action: 'autoApprove' }).effect).toBe('deny');
    expect(
      engine.decide({
        ...req,
        action: 'autoApprove',
        context: { ...ctx, requiresSecondApproval: false, writesKilled: true },
      }).effect,
    ).toBe('deny');
  });
});
