/**
 * PII Guard properties of the Payroll app (property-based, mandatory per tech rules):
 *  - over random employee data and random tool sequences, no clear master name, IBAN or salary appears in anything
 *    the agent sees or in the Audit log chain file;
 *  - a placeholder minted in a foreign session blocks the call (nothing is proposed, nothing is written);
 *  - a reveal on the approval screen needs revealSensitive and is recorded (pii-revealed / pii-reveal-denied)
 *    before the value is sent.
 */
import { readFileSync } from 'node:fs';
import type { Employee } from '@legacy-bridge/cobol-batch';
import { DEMO_IBANS } from '@legacy-bridge/payee-check';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import {
  batchRecords,
  call,
  chain,
  connect,
  decide,
  entries,
  login,
  reveal,
  setup,
  structured,
  text,
  visible,
  xxIban,
} from './helpers.ts';

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

const compact = (s: string) => s.replace(/\s+/g, '');

/** Clearly invented names: a fixed rare prefix plus random letters, so they cannot collide with tool text. */
const nameArb = fc
  .stringMatching(/^[a-z]{4,10}$/)
  .map((s) => `Qz${s}`)
  .map((s) => s[0]!.toUpperCase() + s.slice(1));

const employeeArb = (id: number): fc.Arbitrary<Employee> =>
  fc
    .record({
      first: nameArb,
      last: nameArb,
      cents: fc.integer({ min: 150_000, max: 1_500_000 }),
      bban: fc.stringMatching(/^[0-9]{12}$/),
      status: fc.constantFrom<'A' | 'L'>('A', 'A', 'L'),
    })
    .map((r) => ({
      employeeId: id,
      employeeName: { firstName: r.first, lastName: r.last },
      costCenter: 'CC9000',
      payGrade: 'E05',
      monthlySalary: `${Math.floor(r.cents / 100)}.${String(r.cents % 100).padStart(2, '0')}`,
      salaryCurrency: 'EUR',
      bankDetails: {
        accountHolder: `${r.first} ${r.last}`,
        iban: xxIban(`TBNK${r.bban}`),
        bic: 'TBNKXXP1XXX',
      },
      employmentStatus: r.status,
      lastChangeDate: 20240101,
    }));

const staffArb = fc
  .integer({ min: 1, max: 4 })
  .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => employeeArb(20000001 + i))));

const EXAMPLE_STAFF: Employee = {
  employeeId: 20000001,
  employeeName: { firstName: 'Qzexample', lastName: 'Qzperson' },
  costCenter: 'CC9000',
  payGrade: 'E05',
  monthlySalary: '4321.09',
  salaryCurrency: 'EUR',
  bankDetails: { accountHolder: 'Qzexample Qzperson', iban: xxIban('TBNK000000000042'), bic: 'TBNKXXP1XXX' },
  employmentStatus: 'A',
  lastChangeDate: 20240101,
};

type Step =
  | { kind: 'find-name'; who: number }
  | { kind: 'find-all' }
  | { kind: 'bank'; who: number; iban: 'match' | 'random' | 'own'; holder: 'typed' | 'default' }
  | { kind: 'salary'; who: number[]; percent: number }
  | { kind: 'salary-abs'; who: number; cents: number }
  | { kind: 'approve-and-apply' };

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  fc.record({ kind: fc.constant('find-name' as const), who: fc.nat(3) }),
  fc.record({ kind: fc.constant('find-all' as const) }),
  fc.record({
    kind: fc.constant('bank' as const),
    who: fc.nat(3),
    iban: fc.constantFrom('match' as const, 'random' as const, 'own' as const),
    holder: fc.constantFrom('typed' as const, 'default' as const),
  }),
  fc.record({
    kind: fc.constant('salary' as const),
    who: fc.uniqueArray(fc.nat(3), { minLength: 1, maxLength: 4 }),
    percent: fc.integer({ min: -5, max: 15 }),
  }),
  fc.record({
    kind: fc.constant('salary-abs' as const),
    who: fc.nat(3),
    cents: fc.integer({ min: 100_000, max: 2_000_000 }),
  }),
  fc.record({ kind: fc.constant('approve-and-apply' as const) }),
);

/** Every clear personal value of the master: names, holders, IBANs (also with spaces) and salaries. */
function clearValues(staff: readonly Employee[]): string[] {
  return staff.flatMap((e) => [
    e.employeeName.firstName,
    e.employeeName.lastName,
    e.bankDetails.accountHolder,
    e.bankDetails.iban,
    e.monthlySalary,
  ]);
}

describe('Payroll app – PII Guard properties', () => {
  it('no clear master name, IBAN or salary reaches agent-visible output or the chain file (PBT)', async () => {
    const reached = { pending: 0, applied: 0 };
    await fc.assert(
      fc.asyncProperty(staffArb, fc.array(stepArb, { minLength: 1, maxLength: 6 }), async (staff, steps) => {
        const s = await setup({ employees: staff });
        const local: Array<() => Promise<void>> = [];
        try {
          const client = await connect(s, local);
          const seen: string[] = [];
          const pending: string[] = [];
          const ids = structured<{ employees: Array<{ employee: string; lastName: string }> }>(
            await call(client, 'payroll_find_employee', {}),
          ).employees.map((e) => e.employee);
          seen.push(JSON.stringify(ids));
          const bob = await login(s.web, 'bob');
          const carol = await login(s.web, 'carol');
          for (const step of steps) {
            let r: unknown;
            const pick = (i: number) => staff[i % staff.length]!;
            const ref = (i: number) => ids[i % ids.length]!;
            switch (step.kind) {
              case 'find-name':
                // the user names the employee in the chat; the model then only works with placeholders
                r = await call(client, 'payroll_find_employee', { query: pick(step.who).employeeName.lastName });
                break;
              case 'find-all':
                r = await call(client, 'payroll_find_employee', {});
                break;
              case 'bank': {
                const e = pick(step.who);
                const fresh = xxIban(`TBNK${String(e.employeeId).padStart(12, '7')}`);
                // 'match': the payee's bank knows the new account under the holder's name; 'random': it does not
                if (step.iban === 'match' && !s.payee.accounts.some((a) => a.iban === fresh))
                  s.payee.accounts.push({ iban: fresh, holder: e.bankDetails.accountHolder });
                const iban =
                  step.iban === 'own' ? e.bankDetails.iban : step.iban === 'match' ? fresh : DEMO_IBANS.noMatch;
                r = await call(client, 'payroll_propose_bank_change', {
                  employee: ref(step.who),
                  newIban: iban,
                  newBic: 'TBNKXXP1XXX',
                  ...(step.holder === 'typed' ? { newAccountHolder: e.bankDetails.accountHolder } : {}),
                  effectiveDate: '2026-12-01',
                  bridge_intent: `${e.bankDetails.accountHolder} asked to be paid to a new account.`,
                });
                break;
              }
              case 'salary':
                r = await call(client, 'payroll_propose_salary_changes', {
                  changes: [...new Set(step.who.map((i) => i % ids.length))].map((i) => ({
                    employee: ids[i]!,
                    percent: step.percent || 1,
                  })),
                  effectiveDate: '2027-01-01',
                  reasonCode: 'ANRV',
                  bridge_intent: `Annual review for ${pick(step.who[0]!).employeeName.lastName}.`,
                });
                break;
              case 'salary-abs':
                r = await call(client, 'payroll_propose_salary_changes', {
                  changes: [
                    {
                      employee: ref(step.who),
                      newMonthlySalary: `${Math.floor(step.cents / 100)}.${String(step.cents % 100).padStart(2, '0')}`,
                    },
                  ],
                  effectiveDate: '2027-01-01',
                  reasonCode: 'CORR',
                });
                break;
              case 'approve-and-apply': {
                const id = pending.shift();
                if (!id) continue;
                await decide(s.web, bob, id, { verdict: 'approve' });
                if (s.app.env.approvals.get(id)?.requiresSecondApproval)
                  await decide(s.web, carol, id, { verdict: 'approve' });
                r = await call(client, 'payroll_apply_change', { approvalId: id });
                break;
              }
            }
            const out = structured<{ approvalId?: string; status?: string; documentNumber?: string }>(r);
            if (out?.status === 'pending' && out.approvalId && step.kind !== 'approve-and-apply') {
              pending.push(out.approvalId);
              reached.pending++;
            }
            if (out?.documentNumber) reached.applied++;
            seen.push(visible(r));
          }
          const agent = seen.join('\n');
          // the new accounts of matched bank changes are personal data too (typed by the user, never echoed back)
          const fresh = s.payee.accounts.filter((a) => a.iban.startsWith('XX') && a.iban.includes('TBNK7777'));
          const book = chain(s);
          for (const v of [...clearValues(staff), ...fresh.map((a) => a.iban)]) {
            expect(agent, `agent output contains ${v}`).not.toContain(v);
            expect(book, `chain contains ${v}`).not.toContain(v);
            expect(compact(book)).not.toContain(compact(v));
          }
          expect(s.app.env.book.verify().ok).toBe(true);
        } finally {
          while (local.length) await local.pop()!();
        }
      }),
      {
        numRuns: 15,
        examples: [
          [
            [EXAMPLE_STAFF],
            [
              { kind: 'bank', who: 0, iban: 'match', holder: 'typed' },
              { kind: 'salary', who: [0], percent: 3 },
              { kind: 'approve-and-apply' },
              { kind: 'approve-and-apply' },
            ],
          ],
        ],
      },
    );
    // the property is only meaningful if proposals and writes really happened
    expect(reached.pending).toBeGreaterThan(0);
    expect(reached.applied).toBeGreaterThan(0);
  });

  it('a placeholder minted in a foreign session blocks the call; nothing is proposed or written (PBT)', async () => {
    const s = await setup();
    const own = await connect(s, closers);
    const ids = structured<{ employees: Array<{ employee: string; iban: string }> }>(
      await call(own, 'payroll_find_employee', {}),
    ).employees;
    // what another principal's agent holds: placeholders of its own session
    const foreignSession = s.app.env.piiGuard.session('mallory');
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 10000001, max: 10000008 }),
        fc.constantFrom('employee', 'newIban', 'salaryEmployee') as fc.Arbitrary<string>,
        async (employeeId, where) => {
          const foreign = foreignSession.pseudonymise(
            { employeeId, iban: DEMO_IBANS.match },
            {
              sensitivity: { employeeId: 'personal', iban: 'personal' },
              categories: { employeeId: 'person-identifier' },
            },
          ).data as unknown as { employeeId: string; iban: string };
          const before = s.app.env.approvals.list().length;
          const r =
            where === 'salaryEmployee'
              ? await call(own, 'payroll_propose_salary_changes', {
                  changes: [{ employee: foreign.employeeId, percent: 2 }],
                  effectiveDate: '2027-01-01',
                  reasonCode: 'ANRV',
                })
              : await call(own, 'payroll_propose_bank_change', {
                  employee: where === 'employee' ? foreign.employeeId : ids[0]!.employee,
                  newIban: where === 'newIban' ? foreign.iban : DEMO_IBANS.match,
                  newBic: 'TBNKXXP1XXX',
                  effectiveDate: '2026-12-01',
                });
          expect(r.isError).toBe(true);
          expect(text(r)).toMatch(/not issued in this session/);
          expect(s.app.env.approvals.list().length).toBe(before);
          expect(batchRecords(s)).toHaveLength(0);
        },
      ),
      { numRuns: 12 },
    );
  });
});

describe('Payroll app – reveal on the approval screen', () => {
  it('bob (approver) may reveal; the pii-revealed event is written before the value; alice is refused and recorded', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const [jane] = structured<{ employees: Array<{ employee: string }> }>(
      await call(client, 'payroll_find_employee', { query: 'Jane' }),
    ).employees;
    const p = await call(client, 'payroll_propose_bank_change', {
      employee: jane!.employee,
      newIban: DEMO_IBANS.match,
      newBic: 'TBNKXXP1XXX',
      effectiveDate: '2026-12-01',
    });
    const { approvalId } = structured<{ approvalId: string }>(p);
    const approval = s.app.env.approvals.get(approvalId)!;
    const record = (approval.params.records as Array<{ bankChange: { newIban: string } }>)[0]!;
    const ibanPh = record.bankChange.newIban;
    expect(ibanPh).toMatch(/^\[\[IBAN_[0-9a-f]{4,8}\]\]$/);
    // the approval file holds placeholders only
    expect(readFileSync(`${s.app.env.paths.approvals}/${approvalId}.json`, 'utf8')).not.toContain(DEMO_IBANS.match);

    // the approval screen shows the per-employee summary with the IBAN masked
    const bob = await login(s.web, 'bob');
    const page = await s.web.request(`http://localhost:4748/approve/${approvalId}`, {
      headers: { cookie: bob.cookie },
    });
    const html = await page.text();
    expect(html).toContain('id="change-rows"');
    expect(html).not.toContain(DEMO_IBANS.match);
    expect(html).not.toContain('Jane Example');

    const before = entries(s).length;
    const ok = await reveal(s.web, bob, approvalId, ibanPh);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { value: string }).value).toBe(DEMO_IBANS.match);
    const revealed = entries(s)
      .slice(before)
      .filter((e) => e.kind === 'event' && e.data?.type === 'pii-revealed');
    expect(revealed).toHaveLength(1);
    expect(JSON.stringify(revealed[0])).not.toContain(DEMO_IBANS.match);

    const alice = await login(s.web, 'alice');
    const no = await reveal(s.web, alice, approvalId, ibanPh);
    expect(no.status).toBe(403);
    expect(((await no.json()) as { value?: string }).value).toBeUndefined();
    expect(entries(s).some((e) => e.kind === 'event' && e.data?.type === 'pii-reveal-denied')).toBe(true);
    expect(chain(s)).not.toContain(DEMO_IBANS.match);
  });
});
