/**
 * PII guard end to end through a generated server (createBridgeServerFactory + MCP client): pseudonymised results,
 * placeholder resolution only after approval, foreign/unknown/shredded placeholders blocked and audited, nothing clear
 * in the audit log. Invented master data only.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { BridgeIRSchema, type BridgeIR, type Operation } from '@legacy-bridge/ir';
import { PseudonymSession, type KnownValueSet } from '@legacy-bridge/pii-guard';
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BridgeEnvironment,
  PLACEHOLDER_NOTE,
  createBridgeServerFactory,
  type Adapter,
  type Identity,
} from '../src/index.ts';
import { ibanArb, makeIban, personArb, type Person } from '../../pii-guard/test/fixtures.ts';

const str = { kind: 'string' } as const;
const num = { kind: 'number' } as const;
const f = (name: string, sensitivity: string, category?: string, type: unknown = str) => ({
  name,
  type,
  required: false,
  key: false,
  sensitivity,
  sensitivitySource: 'confirmed',
  ...(category ? { category } : {}),
});

const ir: BridgeIR = BridgeIRSchema.parse({
  irVersion: '1',
  system: { id: 'hr', kind: 'echo', name: 'Invented HR', sourceHash: 'b'.repeat(64) },
  types: {
    Employee: {
      kind: 'object',
      fields: [
        f('id', 'internal', 'identifier'),
        f('name', 'personal', 'person-name'),
        f('iban', 'personal', 'bank-account'),
        f('email', 'personal', 'contact'),
        f('salary', 'personal', 'compensation', num),
        // Free text a human confirmed as internal: only the detectors and known values protect it.
        f('note', 'internal', 'text'),
        {
          ...f('history', 'internal', 'other'),
          type: { kind: 'array', items: { kind: 'object', fields: [f('text', 'internal', 'text')] } },
        },
      ],
    },
  },
  operations: [
    {
      id: 'hr.list',
      toolName: 'hr_list_employees',
      title: 'List employees',
      description: 'Lists employees.',
      classification: 'read',
      classificationSource: 'confirmed',
      input: [],
      output: { kind: 'array', items: { kind: 'ref', name: 'Employee' } },
    },
    {
      id: 'hr.public',
      toolName: 'hr_read_public_account',
      title: 'Read the public account',
      description: 'A description that wrongly declares an IBAN public.',
      classification: 'read',
      classificationSource: 'confirmed',
      input: [],
      output: {
        kind: 'object',
        fields: [{ ...f('accountIban', 'public', 'identifier'), sensitivitySource: 'declared' }],
      },
    },
    {
      id: 'hr.pay',
      toolName: 'hr_pay_employee',
      title: 'Pay employee',
      description: 'Pays an amount to an IBAN.',
      classification: 'write',
      classificationSource: 'confirmed',
      supportsDryRun: true,
      input: [
        f('iban', 'personal', 'bank-account'),
        f('name', 'personal', 'person-name'),
        f('amount', 'internal', 'amount', num),
      ],
      output: { kind: 'object', fields: [f('paid', 'internal', 'other')] },
    },
  ],
});

const POLICIES = `
@id("hr-read") permit (principal in Group::"hr", action == Action::"read", resource in System::"hr");
@id("hr-write") permit (principal in Group::"hr", action == Action::"write", resource in System::"hr");
`;
const CLEAR_POLICY = `@id("hr-clear") permit (principal in Group::"hr-payroll", action == Action::"readSensitive", resource in System::"hr");`;

const alice: Identity = { principal: { id: 'alice', groups: ['hr'] } };

class HrAdapter implements Adapter {
  paid: Array<Record<string, unknown>> = [];
  dryRuns: Array<Record<string, unknown>> = [];
  constructor(
    public people: Person[],
    private readonly publicIban = makeIban('DE', '000000000000000042'),
    private readonly known?: KnownValueSet[],
  ) {}
  describe() {
    return ir;
  }
  knownValues() {
    return this.known ?? [];
  }
  async invoke(op: Operation, input: Record<string, unknown>) {
    if (op.id === 'hr.public') return { data: { accountIban: this.publicIban } };
    if (op.id === 'hr.pay') {
      this.paid.push(input);
      return { data: { paid: `${input.amount} to ${String(input.iban)}` }, documentNumber: `PAY-${this.paid.length}` };
    }
    return {
      data: this.people.map((p, i) => ({
        id: `emp-${i}`,
        name: p.name,
        iban: p.iban,
        email: p.email,
        salary: p.salary,
        note: `Contact ${p.name} at ${p.email}, pays to ${p.iban}`,
        history: [{ text: `salary ${p.salary} agreed with ${p.name}` }],
      })),
    };
  }
  async dryRun(_op: Operation, input: Record<string, unknown>) {
    this.dryRuns.push(input);
    if (input.amount === -1) throw new Error(`No account for ${String(input.name)} (${String(input.iban)})`);
    return { wouldPay: input.iban, to: input.name };
  }
}

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
  vi.restoreAllMocks();
});

const subjects = (people: Person[]): KnownValueSet[] =>
  people.map((p, i) => ({
    subject: `emp-${i}`,
    values: [
      { value: p.name, category: 'person-name' },
      { value: p.iban, category: 'bank-account' },
      { value: p.email, category: 'contact' },
      { value: p.salary, category: 'compensation' },
      { value: String(p.salary), category: 'compensation' },
    ],
  }));

function setup(o: { people?: Person[]; policies?: string[]; viaAdapterHook?: boolean } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'pii-runtime-'));
  const env = BridgeEnvironment.open({
    home,
    policies: o.policies ?? [POLICIES],
    approvalBaseUrl: 'http://localhost:4747',
    rateLimit: false,
  });
  const people = o.people ?? [];
  const adapter = new HrAdapter(people, undefined, o.viaAdapterHook ? subjects(people) : undefined);
  const factory = createBridgeServerFactory({
    ir,
    adapter,
    env,
    ...(o.viaAdapterHook ? {} : { knownValues: subjects(people) }),
  });
  return { home, env, adapter, factory };
}

async function connect(factory: ReturnType<typeof setup>['factory'], identity: Identity = alice) {
  const handler = createMcpHandler(() => factory(identity));
  closers.push(() => handler.close());
  const client = new Client({ name: 'pii-agent', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
      fetch: (u, i) => handler.fetch(new Request(u, i)),
    }),
  );
  closers.push(() => client.close());
  return client;
}

const text = (r: unknown) =>
  ((r as { content: Array<{ text?: string }> }).content ?? []).map((c) => c.text ?? '').join('\n');
const listed = (r: unknown) => JSON.parse(text(r).split('\n\n[audit')[0]!) as Array<Record<string, unknown>>;
const approvalIdOf = (r: unknown) => /approval id: ([0-9a-f-]{36})/.exec(text(r))![1]!;

/** What the client saw, without placeholders and audit ids (their hex could contain digits of a salary by chance). */
const visible = (results: unknown[]) =>
  results
    .map((r) => JSON.stringify(r))
    .join('\n')
    .replace(/\[\[[A-Z][A-Z0-9]*_[0-9a-f]{4,8}\]\]/g, '')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '');

/** The chain without hashes, ids and timestamps (hex digits could match a salary by chance). */
function chainText(env: BridgeEnvironment): string {
  return env.book
    .entries()
    .map(({ hash: _h, prevHash: _p, correlationId: _c, ts: _t, descriptionHash: _d, result, approval, ...rest }) =>
      JSON.stringify({
        ...rest,
        ...(result ? { result: { ...result, responseHash: undefined } } : {}),
        ...(approval ? { approval: { ...approval, id: undefined } } : {}),
      }),
    )
    .join('\n');
}

function clearValues(people: Person[]): string[] {
  return people.flatMap((p) => [p.name, p.iban, p.email, String(p.salary)]);
}

const peopleArb = fc.uniqueArray(personArb, { minLength: 1, maxLength: 4, selector: (p) => p.name });

describe('PII guard in a generated server', () => {
  it('tells the agent about placeholders in every tool description', async () => {
    const client = await connect(setup().factory);
    const { tools } = await client.listTools();
    for (const t of tools.filter((x) => x.name.startsWith('hr_'))) expect(t.description).toContain(PLACEHOLDER_NOTE);
  });

  async function readAll(factory: ReturnType<typeof setup>['factory']) {
    const client = await connect(factory);
    return [await client.callTool({ name: 'hr_list_employees', arguments: { bridge_intent: 'List the staff' } })];
  }

  it('PBT (a): no registered or IR-tagged personal value reaches the MCP client (structured, nested, free text)', async () => {
    const property = fc.asyncProperty(peopleArb, fc.boolean(), async (people, viaAdapterHook) => {
      const { factory } = setup({ people, viaAdapterHook });
      const out = visible(await readAll(factory));
      for (const v of clearValues(people)) expect(out).not.toContain(v);
      expect(out).toContain('emp-0'); // non-personal data stays readable
    });
    await fc.assert(property, { numRuns: 20 });
  });

  it('mutation check: with pseudonymisation disabled PBT (a) finds a counterexample at once', async () => {
    vi.spyOn(PseudonymSession.prototype, 'pseudonymise').mockImplementation(<T>(data: T) => ({ data, replaced: [] }));
    const run = await fc.check(
      fc.asyncProperty(peopleArb, async (people) => {
        const out = visible(await readAll(setup({ people }).factory));
        for (const v of clearValues(people)) expect(out).not.toContain(v);
      }),
      { numRuns: 5 },
    );
    expect(run.failed).toBe(true);
  });

  it('returns clear values to a principal with a readSensitive permit and records the policy', async () => {
    const people = fc.sample(peopleArb, 1)[0]!;
    const { factory, env } = setup({ people, policies: [POLICIES, CLEAR_POLICY] });
    const client = await connect(factory, { principal: { id: 'dora', groups: ['hr', 'hr-payroll'] } });
    const r = await client.callTool({ name: 'hr_list_employees', arguments: {} });
    expect(listed(r)[0]!.iban).toBe(people[0]!.iban);
    expect(env.book.entries().at(-1)!.data).toEqual({ unmaskedBy: ['hr-clear'] });
    // …and the chain still holds no clear value.
    for (const v of clearValues(people)) expect(chainText(env)).not.toContain(v);
  });

  it('pseudonymises an IBAN even when the description declares the field public', async () => {
    const { factory } = setup();
    const client = await connect(factory);
    const r = await client.callTool({ name: 'hr_read_public_account', arguments: {} });
    expect(text(r)).toMatch(/"accountIban": "\[\[IBAN_[0-9a-f]{4,8}\]\]"/);
    expect(text(r)).not.toContain(makeIban('DE', '000000000000000042'));
  });

  it('a placeholder passed back to a write reaches the adapter as the real value only after approval', async () => {
    const people = fc.sample(peopleArb, 1)[0]!;
    const { factory, env, adapter } = setup({ people });
    const client = await connect(factory);
    const row = listed(await client.callTool({ name: 'hr_list_employees', arguments: {} }))[0]!;
    const args = { iban: row.iban, name: row.name, amount: 100, bridge_intent: `Pay ${String(row.name)}` };

    const pending = await client.callTool({ name: 'hr_pay_employee', arguments: args });
    expect(text(pending)).toMatch(/second person must approve/);
    expect(adapter.paid).toHaveLength(0);
    // The dry run ran with real values, but the agent sees placeholders.
    expect(adapter.dryRuns[0]).toMatchObject({ iban: people[0]!.iban, name: people[0]!.name });
    expect(text(pending)).toContain(`"wouldPay":"${String(row.iban)}"`);
    const id = approvalIdOf(pending);
    // The approval record keeps the agent's placeholders and the session that minted them.
    expect(env.approvals.get(id)).toMatchObject({
      params: { iban: row.iban, name: row.name },
      piiSession: env.piiGuard.session('alice').id,
    });

    // Retrying without approval does not execute.
    const again = await client.callTool({ name: 'hr_pay_employee', arguments: { ...args, bridge_approval_id: id } });
    expect(text(again)).toMatch(/Not executed yet/);
    expect(adapter.paid).toHaveLength(0);

    env.approvals.decide(id, { approver: 'bob', verdict: 'approve' });
    const done = await client.callTool({ name: 'hr_pay_employee', arguments: { ...args, bridge_approval_id: id } });
    expect(text(done)).toMatch(/Document number: PAY-1/);
    expect(adapter.paid).toEqual([{ iban: people[0]!.iban, name: people[0]!.name, amount: 100 }]);
    expect(text(done)).not.toContain(people[0]!.iban); // the echo in the result is pseudonymised again
    const intents = env.book.entries().filter((e) => e.kind === 'intent' && e.tool === 'hr_pay_employee');
    expect(intents.at(-1)!.params).toMatchObject({ iban: row.iban, name: row.name });
    expect(intents.at(-1)!.intent).toBe(`Pay ${String(row.name)}`);
    for (const v of clearValues(people)) expect(chainText(env)).not.toContain(v);
    expect(env.book.verify().ok).toBe(true);
  });

  it('blocks a foreign or unknown placeholder with a plain-English reason and an audited outcome', async () => {
    const people = fc.sample(peopleArb, 1)[0]!;
    const { factory, env, adapter } = setup({ people });
    const aliceClient = await connect(factory);
    const row = listed(await aliceClient.callTool({ name: 'hr_list_employees', arguments: {} }))[0]!;
    const carol = await connect(factory, { principal: { id: 'carol', groups: ['hr'] } });
    for (const iban of [row.iban, '[[IBAN_dead]]']) {
      const r = await carol.callTool({ name: 'hr_pay_employee', arguments: { iban, name: 'x', amount: 1 } });
      expect(r.isError).toBe(true);
      expect(text(r)).toMatch(
        /Blocked by the Gatekeeper: Placeholder \[\[IBAN_[0-9a-f]+\]\] was not issued in this session.*policies: .*pii-guard/,
      );
      expect(env.book.entries().at(-1)).toMatchObject({
        kind: 'outcome',
        principal: 'carol',
        result: { status: 'blocked' },
      });
    }
    expect(adapter.dryRuns).toHaveLength(0);
    expect(adapter.paid).toHaveLength(0);
    expect(env.approvals.list()).toHaveLength(0);
  });

  it('shredding a data subject makes its placeholders unresolvable and the chain still verifies', async () => {
    const people = fc.sample(peopleArb, 1)[0]!;
    const { factory, env, adapter } = setup({ people });
    const client = await connect(factory);
    const row = listed(await client.callTool({ name: 'hr_list_employees', arguments: {} }))[0]!;
    const pending = await client.callTool({
      name: 'hr_pay_employee',
      arguments: { iban: row.iban, name: row.name, amount: 5 },
    });
    const id = approvalIdOf(pending);
    env.approvals.decide(id, { approver: 'bob', verdict: 'approve' });
    env.piiGuard.shred('emp-0');
    const r = await client.callTool({
      name: 'hr_pay_employee',
      arguments: { iban: row.iban, name: row.name, amount: 5, bridge_approval_id: id },
    });
    expect(text(r)).toMatch(/erased \(crypto-shredded\)/);
    expect(adapter.paid).toHaveLength(0);
    expect(env.book.entries().at(-1)).toMatchObject({ kind: 'outcome', result: { status: 'blocked' } });
    expect(env.book.verify()).toMatchObject({ ok: true });
  });

  it('pseudonymises error messages and dry-run errors returned to the client', async () => {
    const people = fc.sample(peopleArb, 1)[0]!;
    const { factory, env } = setup({ people });
    const client = await connect(factory);
    const row = listed(await client.callTool({ name: 'hr_list_employees', arguments: {} }))[0]!;
    const r = await client.callTool({
      name: 'hr_pay_employee',
      arguments: { iban: row.iban, name: row.name, amount: -1 },
    });
    expect(text(r)).toContain(`No account for ${String(row.name)} (${String(row.iban)})`);
    expect(text(r)).not.toContain(people[0]!.name);
    expect(readFileSync(join(env.paths.approvals, `${approvalIdOf(r)}.json`), 'utf8')).not.toContain(people[0]!.iban);
  });

  it('PBT (d): the audit log never contains a registered clear value after random read/write sequences', async () => {
    const step = fc.constantFrom('list', 'pay-placeholder', 'pay-clear', 'approve', 'retry', 'public');
    await fc.assert(
      fc.asyncProperty(peopleArb, fc.array(step, { minLength: 1, maxLength: 8 }), async (people, steps) => {
        const { factory, env } = setup({ people });
        const client = await connect(factory);
        let row: Record<string, unknown> | undefined;
        let pending: string | undefined;
        for (const s of steps) {
          if (s === 'list') row = listed(await client.callTool({ name: 'hr_list_employees', arguments: {} }))[0];
          if (s === 'public') await client.callTool({ name: 'hr_read_public_account', arguments: {} });
          if (s === 'pay-placeholder' || s === 'pay-clear') {
            const p = people[0]!;
            const args =
              s === 'pay-clear' || !row
                ? { iban: p.iban, name: p.name, amount: p.salary, bridge_intent: `Pay ${p.name} ${p.iban} ${p.email}` }
                : { iban: row.iban, name: row.name, amount: 1 };
            const r = await client.callTool({ name: 'hr_pay_employee', arguments: args });
            const m = /approval id: ([0-9a-f-]{36})/.exec(text(r));
            if (m) pending = m[1];
          }
          if (s === 'approve' && pending && env.approvals.get(pending)?.status === 'pending')
            env.approvals.decide(pending, { approver: 'bob', verdict: 'approve' });
          if (s === 'retry' && pending) {
            const a = env.approvals.get(pending)!;
            await client.callTool({ name: 'hr_pay_employee', arguments: { ...a.params, bridge_approval_id: pending } });
          }
        }
        const chain = chainText(env);
        for (const v of clearValues(people)) expect(chain).not.toContain(v);
        expect(env.book.verify().ok).toBe(true);
      }),
      { numRuns: 20 },
    );
  });

  it('IBANs from the generator are valid (fixture sanity)', () => {
    fc.assert(fc.property(ibanArb, (i) => /^[A-Z]{2}\d{2}\d{18}$/.test(i)));
  });
});
