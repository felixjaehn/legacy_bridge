import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BookOfTheDead } from '@necro/book-of-the-dead';
import { PiiGuard } from '@necro/pii-guard';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
  ApprovalStore,
  Gatekeeper,
  KillSwitch,
  PolicyEngine,
  RateLimiter,
  pseudonymisedSummary,
  type GateCall,
} from '../src/index.ts';

const POLICIES = `
@id("crm-read") permit (principal in Group::"crm-agents", action == Action::"read", resource in System::"crm");
@id("crm-write") permit (principal in Group::"crm-agents", action == Action::"write", resource in System::"crm");
`;

function setup(o: { policies?: string; limiter?: RateLimiter } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'harden-'));
  const book = BookOfTheDead.open(join(dir, 'book'));
  const approvals = new ApprovalStore(join(dir, 'approvals'), book);
  const gate = new Gatekeeper({
    engine: PolicyEngine.load({ appPolicies: [o.policies ?? POLICIES] }),
    book,
    approvals,
    killSwitch: new KillSwitch(join(dir, 'kill.json')),
    approvalUrl: (id) => `http://localhost/approve/${id}`,
    ...(o.limiter ? { rateLimiter: o.limiter } : {}),
  });
  return { book, approvals, gate };
}

const alice = { id: 'alice', groups: ['crm-agents'] };
const call = (over: Partial<GateCall> = {}): GateCall => ({
  principal: alice,
  system: 'crm',
  tool: 'crm_list_customers',
  classification: 'read',
  params: {},
  ...over,
});
const target = () => ({
  invoke: vi.fn(async () => ({ data: [{ name: 'Invented', iban: 'XX00', city: 'Gloomhaven' }] })),
});

describe('threat: too broad rights', () => {
  it('a permit for one system and action grants nothing else (no other system, no write, no readSensitive)', () => {
    const engine = PolicyEngine.load({ appPolicies: [POLICIES] });
    const ctx = PolicyEngine.emptyContext();
    const ask = (action: 'read' | 'critical' | 'readSensitive', system: string) =>
      engine.decide({ principal: alice, action, system, tool: 't', context: ctx }).effect;
    expect(ask('read', 'crm')).toBe('allow');
    expect(ask('read', 'inforecord')).toBe('deny');
    expect(ask('critical', 'crm')).toBe('deny');
    expect(ask('readSensitive', 'crm')).toBe('deny');
    expect(
      engine.decide({ principal: { id: 'eve', groups: [] }, action: 'read', system: 'crm', tool: 't', context: ctx })
        .effect,
    ).toBe('deny');
  });

  it('a readSensitive policy validates against the Cedar schema', () => {
    const pii = `@id("crm-pii") permit (principal in Group::"crm-pii", action == Action::"readSensitive", resource in System::"crm");`;
    expect(PolicyEngine.load({ appPolicies: [POLICIES, pii] }).validationErrors()).toEqual([]);
  });

  it('revealSensitive is denied by default and is not implied by readSensitive or any other permit', () => {
    const ctx = PolicyEngine.emptyContext();
    const pii = `@id("crm-pii") permit (principal in Group::"crm-pii", action == Action::"readSensitive", resource in System::"crm");`;
    const engine = PolicyEngine.load({ appPolicies: [POLICIES, pii] });
    const ask = (e: PolicyEngine, groups: string[]) =>
      e.decide({ principal: { id: 'bob', groups }, action: 'revealSensitive', system: 'crm', tool: 't', context: ctx });
    expect(ask(engine, ['crm-pii', 'clerks']).effect).toBe('deny');
    expect(ask(engine, ['crm-pii']).reason).toMatch(/default deny/);

    const reveal = `@id("crm-reveal") permit (principal in Group::"approver", action == Action::"revealSensitive", resource in System::"crm");`;
    const withReveal = PolicyEngine.load({ appPolicies: [POLICIES, reveal] });
    expect(withReveal.validationErrors()).toEqual([]);
    expect(ask(withReveal, ['approver'])).toEqual({ effect: 'allow', policies: ['crm-reveal'] });
    expect(ask(withReveal, ['requester']).effect).toBe('deny');
    // A reveal permit grants no clear results to the agent.
    expect(
      withReveal.decide({
        principal: { id: 'bob', groups: ['approver'] },
        action: 'readSensitive',
        system: 'crm',
        tool: 't',
        context: ctx,
      }).effect,
    ).toBe('deny');
    // The kill switch for a tool also blocks reveals (base forbid applies to every action).
    expect(
      withReveal.decide({
        principal: { id: 'bob', groups: ['approver'] },
        action: 'revealSensitive',
        system: 'crm',
        tool: 't',
        context: { ...ctx, toolKilled: true },
      }).effect,
    ).toBe('deny');
  });
});

describe('result pseudonymisation (replaces the old "[masked: …]" masking)', () => {
  it('replaces personal/secret keys at any depth with placeholders and keeps the rest', () => {
    const s = new PiiGuard().openSession();
    const r = s.pseudonymise(
      { items: [{ name: 'A', nested: { iban: 'X' }, city: 'C' }], name: '' },
      { sensitivity: { name: 'personal', iban: 'secret' } },
    );
    expect(r.data).toEqual({
      items: [
        {
          name: expect.stringMatching(/^\[\[PII_[0-9a-f]{4}\]\]$/),
          nested: { iban: expect.stringMatching(/^\[\[SECRET_/) },
          city: 'C',
        },
      ],
      name: '',
    });
    expect(pseudonymisedSummary(r.replaced)).toEqual([
      { path: 'items[].name', label: 'PII' },
      { path: 'items[].nested.iban', label: 'SECRET' },
    ]);
  });

  it('the Gatekeeper returns placeholders and records which paths it pseudonymised, never the values', async () => {
    const { gate, book } = setup();
    const r = await gate.execute(
      call({
        resultSensitivity: { name: 'personal', iban: 'secret', city: 'internal' },
        resultCategories: { name: 'person-name', iban: 'bank-account' },
      }),
      target(),
    );
    expect(r).toMatchObject({
      status: 'ok',
      data: [
        { name: expect.stringMatching(/^\[\[PERSON_/), iban: expect.stringMatching(/^\[\[BANK_/), city: 'Gloomhaven' },
      ],
    });
    expect(book.entries().at(-1)!.data).toEqual({
      pseudonymised: [
        { path: '[].iban', label: 'BANK' },
        { path: '[].name', label: 'PERSON' },
      ],
    });
    expect(readFileSync(book.file, 'utf8')).not.toMatch(/Invented|XX00/);
  });
});

describe('rate limit (token bucket per principal and tool)', () => {
  it('PBT: never allows more than burst + refilled calls in any window', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 10 }),
        fc.integer({ min: 1, max: 120 }),
        fc.array(fc.integer({ min: 0, max: 5000 }), { minLength: 1, maxLength: 80 }),
        (burst, perMinute, gaps) => {
          let t = 0;
          const limiter = new RateLimiter({ burst, perMinute, now: () => t });
          let allowed = 0;
          for (const g of gaps) {
            t += g;
            if (limiter.take('alice', 'crm/t').ok) allowed++;
          }
          expect(allowed).toBeLessThanOrEqual(burst + Math.floor((t * perMinute) / 60_000));
        },
      ),
    );
  });

  it('buckets are separate per principal and per tool, and refill over time', () => {
    let t = 0;
    const l = new RateLimiter({ burst: 1, perMinute: 60, now: () => t });
    expect(l.take('alice', 'a').ok).toBe(true);
    const denied = l.take('alice', 'a');
    expect(denied).toMatchObject({ ok: false, retryAfterSeconds: 1 });
    expect(l.take('bob', 'a').ok).toBe(true);
    expect(l.take('alice', 'b').ok).toBe(true);
    t += 1000;
    expect(l.take('alice', 'a').ok).toBe(true);
  });

  it('a rate-limited write is audited, blocked and opens no approval request', async () => {
    const t = 0;
    const { gate, book, approvals } = setup({ limiter: new RateLimiter({ burst: 1, perMinute: 1, now: () => t }) });
    const write = call({ tool: 'crm_store_note', classification: 'write', params: { note: 'x' } });
    expect((await gate.execute(write, target())).status).toBe('pending');
    const r = await gate.execute(write, target());
    expect(r).toMatchObject({ status: 'blocked', policies: ['rate-limit'] });
    expect(approvals.list()).toHaveLength(1);
    expect(book.entries().at(-2)).toMatchObject({
      kind: 'intent',
      decision: { effect: 'deny', policies: ['rate-limit'] },
    });
  });

  it('refuses a nonsense configuration with a plain-English error', () => {
    expect(() => new RateLimiter({ burst: 0, perMinute: 10 })).toThrow(/burst >= 1/);
  });
});
