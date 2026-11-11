/**
 * PII Guard properties of the app kit, independent of how a rule is written (security rule 11):
 * - a clear value a rule gets back from a placeholder (ctx.pii.resolve / clearOf) never reaches the agent in clear,
 *   whether the rule returns it as a number, as a string or inside a text, in a query or in a respond rule;
 * - a resolved value a rule names in a rejection or an error message reaches neither the agent nor the Audit log;
 * - the masking leaves dates, URL hosts and ids alone, so it cannot reveal a placeholder by rewriting known text;
 * - an undeclared input field is recorded in the Audit log only as a fingerprint, never in clear;
 * - a placeholder of another session is refused before any rule sees a clear value.
 */
import { join } from 'node:path';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ResolvedValues,
  createAppFromSpec,
  createAppServerFactory,
  defineRules,
  loadTarget,
  parseAppSpec,
} from '../src/index.ts';
import rules from './fixtures/stock-desk/rules.ts';
import { FIXTURES, StockAdapter, TODAY, alice, connect, text, tmpHome } from './app-fixture.ts';

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

const PLACEHOLDERS = /\[\[[A-Z][A-Z0-9]{1,15}_[0-9a-f]{4,8}\]\]/g;

/** A spec with the fixture's app id (so its policies apply) and one query tool that hands resolved values back. */
const leakySpec = parseAppSpec({
  specVersion: 1,
  app: { id: 'stock-desk', version: '1.0.0', title: 'T', description: 'D' },
  targets: { stock: { dir: 'x', expose: 'none' } },
  tools: [
    {
      kind: 'query',
      name: 'stock_desk_echo',
      title: 'Echo',
      description: 'Returns what a rule resolved.',
      input: [
        { name: 'ref', type: 'string' },
        { name: 'note', type: 'string', optional: true },
      ],
      steps: [{ rule: 'leak', as: 'out' }],
      output: '$steps.out',
      respond: { rule: 'say' },
    },
    {
      kind: 'query',
      name: 'stock_desk_refuse',
      title: 'Refuse',
      description: 'Rejects with a message that names what a rule resolved.',
      input: [{ name: 'ref', type: 'string' }],
      steps: [{ rule: 'refuse' }],
    },
  ],
});

/** Rules written carelessly on purpose: they return clear values that came from placeholders. */
const leakyRules = defineRules({
  leak: (ctx, input) => {
    const clear = ctx.pii.clearOf(String(input.ref));
    const all = ctx.pii.resolve({ nested: [input.ref] });
    return { value: clear, list: all.nested, line: `the value is ${String(clear)}.`, asText: String(clear) };
  },
  say: (_ctx, _input, steps) => {
    const r = steps.result as { value: unknown; line: string };
    return { text: `Echo: ${String(r.value)} / ${r.line}`, structured: steps.result };
  },
  refuse: (ctx, input) => {
    const clear = ctx.pii.clearOf(String(input.ref));
    if (Number(clear) % 2 === 0) ctx.reject(`The salary ${String(clear)} is above the limit.`);
    throw new Error(`Could not check ${String(clear)}: the limit table is missing.`);
  },
});

async function setup() {
  const stock = new StockAdapter(loadTarget(join(FIXTURES, 'generated', 'stock')).ir);
  const app = await createAppFromSpec({
    specFile: join(FIXTURES, 'stock-desk', 'app.json'),
    rules,
    home: tmpHome(),
    approvalBaseUrl: 'http://localhost:4747',
    today: () => TODAY,
    adapters: { stock },
  });
  const factory = createAppServerFactory({
    spec: leakySpec,
    targets: app.targets,
    env: app.env,
    rules: leakyRules,
    today: () => TODAY,
  });
  return { app, factory };
}

/** Personal values a payroll-like system holds: amounts (numbers or text) and identifiers. */
const personalValue = fc.oneof(
  fc.integer({ min: 100, max: 99_999_999 }),
  fc.double({ min: 100, max: 1_000_000, noNaN: true }).map((n) => Math.round(n * 100) / 100),
  fc.stringMatching(/^[A-Z]{2}\d{2}[A-Z0-9]{8,16}$/),
  fc.stringMatching(/^E\d{4,6}$/),
);

/** True when `v` occurs in `s` as a value of its own (not as part of a longer number or word). */
const containsValue = (s: string, v: string | number) => {
  const needle = String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}_])${needle}(?![\\p{L}\\p{N}_]|[.,]\\p{N})`, 'u').test(s);
};

describe('app kit – masking does not rewrite dates, URL hosts or ids', () => {
  const masked = (value: string | number, s: unknown) => {
    const r = new ResolvedValues();
    r.note('[[SALARY_1028]]', value);
    return r.mask(s);
  };

  it('leaves a resolved value inside a date, a timestamp, a URL authority or a UUID alone', () => {
    expect(masked(2026, 'on 2026-11-06 ok')).toBe('on 2026-11-06 ok');
    expect(masked(2026, 'at 2026-11-06T10:20:30Z')).toBe('at 2026-11-06T10:20:30Z');
    expect(masked(4747, 'Approval screen: http://localhost:4747/approvals/1')).toBe(
      'Approval screen: http://localhost:4747/approvals/1',
    );
    expect(masked(4747, 'id 4747abcd-0000-4000-8000-000000000000')).toBe('id 4747abcd-0000-4000-8000-000000000000');
  });

  it('still masks the value elsewhere, in a URL path or query, and a token that is the value itself', () => {
    expect(masked(2026, 'paid 2026 on 2026-11-06')).toBe('paid [[SALARY_1028]] on 2026-11-06');
    expect(masked(48213, 'http://localhost:4747/x?salary=48213')).toBe(
      'http://localhost:4747/x?salary=[[SALARY_1028]]',
    );
    expect(masked('1985-03-02', 'born 1985-03-02.')).toBe('born [[SALARY_1028]].');
    expect(masked('1985-03-02', { birth: '1985-03-02' })).toEqual({ birth: '[[SALARY_1028]]' });
  });
});

describe('app kit – resolved values never reach the agent in clear (PBT)', () => {
  it('a rule that returns resolved values as number, string or text still answers with placeholders', async () => {
    const { app, factory } = await setup();
    const client = await connect(factory, closers);
    const session = app.env.piiGuard.session(alice.principal.id);
    await fc.assert(
      fc.asyncProperty(personalValue, async (value) => {
        const ref = session.pseudonymiseValue(value, 'SALARY', 'employee-1');
        const r = await client.callTool({ name: 'stock_desk_echo', arguments: { ref } });
        expect(r.isError, text(r)).toBeFalsy();
        const out = JSON.stringify(r).replace(PLACEHOLDERS, '');
        expect(containsValue(out, value), `${String(value)} in ${out}`).toBe(false);
        expect(text(r)).toContain(ref);
        // The chain holds no clear value either.
        expect(containsValue(JSON.stringify(app.env.book.entries()).replace(PLACEHOLDERS, ''), value)).toBe(false);
      }),
      { numRuns: 30 },
    );
  });

  it('a rule that names a resolved value in a rejection or an error leaves it out of the answer and the chain', async () => {
    const { app, factory } = await setup();
    const client = await connect(factory, closers);
    const session = app.env.piiGuard.session(alice.principal.id);
    await fc.assert(
      fc.asyncProperty(personalValue, async (value) => {
        const ref = session.pseudonymiseValue(value, 'SALARY', 'employee-1');
        const before = app.env.book.entries().length;
        const r = await client.callTool({ name: 'stock_desk_refuse', arguments: { ref } });
        expect(r.isError).toBe(true);
        expect(text(r)).toContain(ref);
        expect(containsValue(JSON.stringify(r).replace(PLACEHOLDERS, ''), value)).toBe(false);
        const written = app.env.book.entries().slice(before);
        const outcome = written.find((e) => e.tool === 'stock_desk_refuse' && e.kind === 'outcome');
        expect(JSON.stringify(outcome)).toContain(ref);
        expect(containsValue(JSON.stringify(written).replace(PLACEHOLDERS, ''), value)).toBe(false);
      }),
      { numRuns: 30 },
    );
  });

  it('an undeclared input field is recorded as a fingerprint, not in clear', async () => {
    const { app, factory } = await setup();
    const client = await connect(factory, closers);
    const ref = app.env.piiGuard.session(alice.principal.id).pseudonymiseValue(4321, 'SALARY');
    await client.callTool({ name: 'stock_desk_echo', arguments: { ref, note: 'call Jordan Sample tomorrow' } });
    const intent = app.env.book.entries().find((e) => e.tool === 'stock_desk_echo' && e.kind === 'intent')!;
    expect(JSON.stringify(intent)).not.toContain('Jordan Sample');
    expect(String((intent.params as Record<string, unknown>).note)).toMatch(/^\[redacted hmac-sha256:/);
    // A value made of placeholders only stays readable for auditors.
    expect((intent.params as Record<string, unknown>).ref).toBe(ref);
  });

  it('a placeholder of another session is refused and no clear value is returned', async () => {
    const { app, factory } = await setup();
    const client = await connect(factory, closers);
    const foreign = app.env.piiGuard.session('bob').pseudonymiseValue(777_777, 'SALARY');
    const r = await client.callTool({ name: 'stock_desk_echo', arguments: { ref: foreign } });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r)).not.toContain('777777');
  });
});
