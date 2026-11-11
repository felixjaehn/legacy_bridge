/**
 * End to end through an MCP SDK v2 client: the agent finds employees, proposes bank and salary changes, a different
 * person approves on the approval screen, the agent applies them and the change records land in the batch-input file.
 */
import { writeFileSync } from 'node:fs';
import { EMPLOYEES, buildPayrollMaster } from '@legacy-bridge/cobol-batch';
import { DEMO_IBANS } from '@legacy-bridge/payee-check';
import { afterEach, describe, expect, it } from 'vitest';
import { EVIDENCE_KINDS } from '../src/index.ts';
import {
  alice,
  batchRecords,
  call,
  connect,
  decide,
  entries,
  login,
  setup,
  structured,
  text,
  visible,
  type Setup,
} from './helpers.ts';

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

interface Found {
  employees: Array<{ employee: string; firstName: string; lastName: string; iban: string; costCenter: string }>;
}
interface Pending {
  status: string;
  approvalId: string;
  approvalUrl: string;
  requiresSecondApproval: boolean;
  dryRun: string;
}

async function find(s: Setup, client: Awaited<ReturnType<typeof connect>>, query: string) {
  const r = await call(client, 'payroll_find_employee', { query });
  expect(r.isError, text(r)).toBeFalsy();
  return structured<Found>(r).employees;
}

const BANK = { newBic: 'TBNKXXP1XXX', effectiveDate: '2026-12-01' };

describe('Payroll app tools', () => {
  it('lists the app tools and the generated reads, never the raw append tool', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'payroll_find_employee',
        'payroll_propose_bank_change',
        'payroll_propose_salary_changes',
        'payroll_apply_change',
        'payroll_list_employees',
        'payroll_get_employee',
        'bridge_approval_status',
      ]),
    );
    expect(names).not.toContain('payroll_append_pay_changes');
  });

  it('finds employees by name and returns placeholders only', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const r = await call(client, 'payroll_find_employee', { query: 'example' });
    const shown = visible(r);
    expect(structured<Found>(r).employees).toHaveLength(1);
    for (const clear of ['Jane', 'Example', 'XX56TBNK000010000001', '4850.00', '10000001'])
      expect(shown).not.toContain(clear);
    expect(shown).toMatch(/\[\[IBAN_[0-9a-f]{4,8}\]\]/);
    expect(shown).toMatch(/\[\[SALARY_[0-9a-f]{4,8}\]\]/);
    // the placeholder it returned finds the same employee again
    const [jane] = structured<Found>(r).employees;
    expect((await find(s, client, jane!.employee))[0]!.employee).toBe(jane!.employee);
    expect(await find(s, client, 'CC2000')).toHaveLength(0);
    expect(
      structured<Found>(await call(client, 'payroll_find_employee', { costCenter: 'CC2000' })).employees,
    ).toHaveLength(2);
  });

  it('IBAN change with MATCH: one approval by bob (not alice), record appended, chain verifies', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const [jane] = await find(s, client, 'Jane Example');
    const p = await call(client, 'payroll_propose_bank_change', {
      employee: jane!.employee,
      newIban: DEMO_IBANS.match,
      ...BANK,
      bridge_intent: 'Jane Example moved her salary account to a new bank.',
    });
    expect(p.isError, text(p)).toBeFalsy();
    const out = structured<Pending>(p);
    expect(out).toMatchObject({ status: 'pending', requiresSecondApproval: false, dryRun: 'ok' });
    expect(text(p)).toMatch(/\[GREEN\] Verification of payee: MATCH/);
    expect(visible(p)).not.toContain(DEMO_IBANS.match);
    expect(visible(p)).not.toContain('Jane Example');

    // nothing in the batch file before approval
    expect(batchRecords(s)).toHaveLength(0);
    const early = await call(client, 'payroll_apply_change', { approvalId: out.approvalId });
    expect(text(early)).toMatch(/Still waiting/);
    expect(batchRecords(s)).toHaveLength(0);

    const self = await login(s.web, 'alice');
    expect((await decide(s.web, self, out.approvalId, { verdict: 'approve' })).status).not.toBe(200);
    expect(() => s.app.env.approvals.decide(out.approvalId, { approver: 'alice', verdict: 'approve' })).toThrow(
      /cannot approve your own request/,
    );
    expect(batchRecords(s)).toHaveLength(0);

    const bob = await login(s.web, 'bob');
    expect((await decide(s.web, bob, out.approvalId, { verdict: 'approve' })).status).toBe(200);
    const done = await call(client, 'payroll_apply_change', { approvalId: out.approvalId });
    expect(done.isError, text(done)).toBeFalsy();
    const { documentNumber, recordCount } = structured<{ documentNumber: string; recordCount: number }>(done);
    expect(documentNumber).toMatch(/^PAYCHG-\d{14}\/000001-000001$/);
    expect(recordCount).toBe(1);

    const records = batchRecords(s);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      changeType: 'B',
      employeeId: 10000001,
      effectiveDate: 20261201,
      bankChange: { newIban: DEMO_IBANS.match, newBic: 'TBNKXXP1XXX', newAccountHolder: 'Jane Example' },
      reasonCode: 'ACCT',
    });
    expect(records[0]!.approvalRef).toBe(out.approvalId);

    // the approval cannot be used twice
    const again = await call(client, 'payroll_apply_change', { approvalId: out.approvalId });
    expect(again.isError).toBe(true);
    expect(batchRecords(s)).toHaveLength(1);

    expect(s.app.env.book.verify().ok).toBe(true);
    const outcome = entries(s).find(
      (e) =>
        e.kind === 'outcome' && e.tool === 'payroll_append_pay_changes' && JSON.stringify(e).includes(documentNumber),
    );
    expect(outcome).toBeDefined();
  });

  it('CLOSE_MATCH needs a second, different approver', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const [john] = await find(s, client, 'John Sample');
    const p = await call(client, 'payroll_propose_bank_change', {
      employee: john!.employee,
      newIban: DEMO_IBANS.closeMatch,
      newAccountHolder: 'John Sample',
      ...BANK,
    });
    expect(p.isError, text(p)).toBeFalsy();
    const out = structured<Pending>(p);
    expect(out.requiresSecondApproval).toBe(true);
    expect(text(p)).toMatch(/\[AMBER\] Verification of payee: CLOSE_MATCH/);
    // the name the bank has on record reaches the agent only as a placeholder
    expect(visible(p)).not.toContain('Jon Sample');

    const bob = await login(s.web, 'bob');
    expect((await decide(s.web, bob, out.approvalId, { verdict: 'approve' })).status).toBe(200);
    expect(text(await call(client, 'payroll_apply_change', { approvalId: out.approvalId }))).toMatch(/Still waiting/);
    expect(batchRecords(s)).toHaveLength(0);
    const carol = await login(s.web, 'carol');
    expect((await decide(s.web, carol, out.approvalId, { verdict: 'approve' })).status).toBe(200);
    const done = await call(client, 'payroll_apply_change', { approvalId: out.approvalId });
    expect(done.isError, text(done)).toBeFalsy();
    expect(batchRecords(s)).toHaveLength(1);
  });

  it('NOT_POSSIBLE needs a second approver', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const [mira] = await find(s, client, 'Mira');
    const p = await call(client, 'payroll_propose_bank_change', {
      employee: mira!.employee,
      newIban: DEMO_IBANS.notPossible,
      newBic: 'NOVPXXP1',
      effectiveDate: '2026-12-01',
    });
    expect(p.isError, text(p)).toBeFalsy();
    expect(structured<Pending>(p).requiresSecondApproval).toBe(true);
    expect(text(p)).toMatch(/NOT_POSSIBLE/);
  });

  it('NO_MATCH is refused before anyone is asked, and recorded', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const [mira] = await find(s, client, 'Mira');
    const p = await call(client, 'payroll_propose_bank_change', {
      employee: mira!.employee,
      newIban: DEMO_IBANS.noMatch,
      ...BANK,
    });
    expect(p.isError).toBe(true);
    expect(text(p)).toMatch(/NO_MATCH/);
    expect(text(p)).toMatch(/Nothing was proposed/);
    expect(s.app.env.approvals.list()).toHaveLength(0);
    const refused = entries(s).find(
      (e) => e.kind === 'outcome' && e.tool === 'payroll_propose_bank_change' && JSON.stringify(e).includes('NO_MATCH'),
    );
    expect(refused).toBeDefined();
    expect(JSON.stringify(refused)).not.toContain(DEMO_IBANS.noMatch);
    // the payee check itself is on the record too
    expect(entries(s).some((e) => e.kind === 'outcome' && e.tool === 'payee_check_verify_payee')).toBe(true);
    expect(batchRecords(s)).toHaveLength(0);
  });

  it('rejects malformed IBANs, unchanged accounts, leavers and past dates with plain English', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const [jane] = await find(s, client, 'Jane');
    const bad = await call(client, 'payroll_propose_bank_change', {
      employee: jane!.employee,
      newIban: 'XX00TBNK000020000001',
      ...BANK,
    });
    expect(text(bad)).toMatch(/check digits of the new IBAN do not match/);
    const same = await call(client, 'payroll_propose_bank_change', {
      employee: jane!.employee,
      newIban: 'XX56TBNK000010000001',
      ...BANK,
    });
    expect(text(same)).toMatch(/already the account on record/);
    const past = await call(client, 'payroll_propose_bank_change', {
      employee: jane!.employee,
      newIban: DEMO_IBANS.match,
      newBic: 'TBNKXXP1XXX',
      effectiveDate: '2026-01-01',
    });
    expect(text(past)).toMatch(/is in the past/);
    const leaver = await call(client, 'payroll_propose_bank_change', {
      employee: '10000007',
      newIban: DEMO_IBANS.match,
      ...BANK,
    });
    expect(text(leaver)).toMatch(/has left the company/);
    expect(s.app.env.approvals.list()).toHaveLength(0);
  });

  it('salary change for 3 employees is ONE approval; within the limits one approver is enough', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const team = structured<Found>(await call(client, 'payroll_find_employee', { costCenter: 'CC2000' })).employees;
    const [jane] = await find(s, client, 'Jane');
    const p = await call(client, 'payroll_propose_salary_changes', {
      changes: [...team, jane!].map((e) => ({ employee: e.employee, percent: 3 })),
      effectiveDate: '2027-01-01',
      reasonCode: 'ANRV',
    });
    expect(p.isError, text(p)).toBeFalsy();
    const out = structured<Pending>(p);
    expect(out).toMatchObject({ status: 'pending', requiresSecondApproval: false, dryRun: 'ok' });
    expect(s.app.env.approvals.list()).toHaveLength(1);
    for (const clear of ['6120.50', '3900.00', '4850.00', '6304.12', '4017.00', '4995.50'])
      expect(visible(p)).not.toContain(clear);
    expect(s.app.env.approvals.get(out.approvalId)!.evidence?.kind).toBe(EVIDENCE_KINDS.salary);

    expect(batchRecords(s)).toHaveLength(0);
    const bob = await login(s.web, 'bob');
    expect((await decide(s.web, bob, out.approvalId, { verdict: 'approve' })).status).toBe(200);
    const done = await call(client, 'payroll_apply_change', { approvalId: out.approvalId });
    expect(done.isError, text(done)).toBeFalsy();
    expect(structured<{ documentNumber: string }>(done).documentNumber).toMatch(/\/000001-000003$/);
    const records = batchRecords(s);
    expect(
      records.map((r) => [r.employeeId, (r.salaryChange as { newMonthlySalary: string }).newMonthlySalary]),
    ).toEqual([
      [10000002, '6304.12'],
      [10000003, '4017.00'],
      [10000001, '4995.50'],
    ]);
    expect(records.every((r) => r.changeType === 'S' && r.effectiveDate === 20270101 && r.reasonCode === 'ANRV')).toBe(
      true,
    );
  });

  it('a salary change above the percent limit needs a second approver; so does a total above the amount limit', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const [jane] = await find(s, client, 'Jane');
    const big = await call(client, 'payroll_propose_salary_changes', {
      changes: [{ employee: jane!.employee, percent: 12 }],
      effectiveDate: '2027-01-01',
      reasonCode: 'PROM',
    });
    expect(big.isError, text(big)).toBeFalsy();
    expect(structured<Pending>(big).requiresSecondApproval).toBe(true);
    expect(text(big)).toMatch(/above the 10 % limit/);

    // 8 % each for three well-paid people: within the percent limit, but above 2000.00 per month in total
    const all = structured<Found>(await call(client, 'payroll_find_employee', {})).employees;
    const p = await call(client, 'payroll_propose_salary_changes', {
      changes: all
        .slice(0, 6)
        .filter((_, i) => i !== 3)
        .slice(0, 5)
        .map((e) => ({ employee: e.employee, percent: 8 })),
      effectiveDate: '2027-01-01',
      reasonCode: 'ANRV',
    });
    expect(p.isError, text(p)).toBeFalsy();
    expect(structured<Pending>(p).requiresSecondApproval).toBe(true);
    expect(text(p)).toMatch(/above the limit of 2000\.00 per request/);

    // an absolute amount: the agent is not told the percentage (it would reveal the old salary)
    const abs = await call(client, 'payroll_propose_salary_changes', {
      changes: [{ employee: jane!.employee, newMonthlySalary: '4900.00' }],
      effectiveDate: '2027-01-01',
      reasonCode: 'CORR',
    });
    expect(abs.isError, text(abs)).toBeFalsy();
    expect(visible(abs)).not.toMatch(/\+1\.0 %/);
    expect(visible(abs)).not.toContain('4850.00');
  });

  it('refuses duplicates, leavers and mixed input in a salary request', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const [jane] = await find(s, client, 'Jane');
    const dup = await call(client, 'payroll_propose_salary_changes', {
      changes: [
        { employee: jane!.employee, percent: 2 },
        { employee: '10000001', percent: 3 },
      ],
      effectiveDate: '2027-01-01',
      reasonCode: 'ANRV',
    });
    expect(text(dup)).toMatch(/appears twice/);
    const both = await call(client, 'payroll_propose_salary_changes', {
      changes: [{ employee: jane!.employee, percent: 2, newMonthlySalary: '5000.00' }],
      effectiveDate: '2027-01-01',
      reasonCode: 'ANRV',
    });
    expect(text(both)).toMatch(/either newMonthlySalary or percent/);
    const leaver = await call(client, 'payroll_propose_salary_changes', {
      changes: [{ employee: '10000007', percent: 2 }],
      effectiveDate: '2027-01-01',
      reasonCode: 'ANRV',
    });
    expect(text(leaver)).toMatch(/has left the company/);
    expect(s.app.env.approvals.list()).toHaveLength(0);
  });

  it('a rejected request is never written', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const [jane] = await find(s, client, 'Jane');
    const p = await call(client, 'payroll_propose_salary_changes', {
      changes: [{ employee: jane!.employee, percent: 2 }],
      effectiveDate: '2027-01-01',
      reasonCode: 'ANRV',
    });
    const { approvalId } = structured<Pending>(p);
    const bob = await login(s.web, 'bob');
    expect(
      (await decide(s.web, bob, approvalId, { verdict: 'reject', reason: 'Not in this year\u0027s budget.' })).status,
    ).toBe(200);
    const r = await call(client, 'payroll_apply_change', { approvalId });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/rejected/);
    expect(batchRecords(s)).toHaveLength(0);
  });

  it('only the requester can apply, and only approvals opened by the proposal tools', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const [jane] = await find(s, client, 'Jane');
    const p = await call(client, 'payroll_propose_salary_changes', {
      changes: [{ employee: jane!.employee, percent: 2 }],
      effectiveDate: '2027-01-01',
      reasonCode: 'ANRV',
    });
    const { approvalId } = structured<Pending>(p);
    const bob = await login(s.web, 'bob');
    await decide(s.web, bob, approvalId, { verdict: 'approve' });
    const other = await connect(s, closers, { principal: { id: 'dave', groups: ['payroll-clerks'] } });
    const r = await call(other, 'payroll_apply_change', { approvalId });
    expect(r.isError).toBe(true);
    expect(batchRecords(s)).toHaveLength(0);

    // an approval for the raw append tool that did not come from a proposal tool is not executed
    const raw = s.app.env.approvals.create({
      correlationId: 'raw-1',
      system: 'payroll',
      tool: 'payroll_append_pay_changes',
      principal: alice.principal.id,
      params: { records: [] },
      sensitivity: { records: 'personal' },
      requiresSecondApproval: false,
    });
    s.app.env.approvals.decide(raw.id, { approver: 'bob', verdict: 'approve' });
    const blocked = await call(client, 'payroll_apply_change', { approvalId: raw.id });
    expect(blocked.isError).toBe(true);
    expect(text(blocked)).toMatch(/was not opened by payroll_propose_bank_change/);
  });

  it('agents outside payroll-clerks are denied by default', async () => {
    const s = await setup();
    const client = await connect(s, closers, { principal: { id: 'mallory', groups: ['procurement-buyers'] } });
    const r = await call(client, 'payroll_find_employee', { query: 'Jane' });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/Blocked by the Gatekeeper/);
  });
});

/** Visible output with placeholders, ids and links replaced, to compare what two proposals tell the agent. */
const shape = (r: unknown) =>
  visible(r)
    .replace(/\[\[[A-Z]+_[0-9a-f]+\]\]/g, '[[PH]]')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'ID')
    .replace(/(Change \d+|reason) [A-Z]{4}/g, '$1');

interface Evidence {
  checks: Array<{ id: string; status: string; reason: string }>;
  summary: { rows: Array<{ status: string }> };
}

describe('Payroll app review round 1', () => {
  it('a MATCH for an account held by someone other than the employee is amber and needs two approvers', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const [mira] = await find(s, client, 'Mira');
    // The payee's bank confirms "Max Unrelated" for this IBAN: a MATCH, but not for Mira.
    const p = await call(client, 'payroll_propose_bank_change', {
      employee: mira!.employee,
      newIban: DEMO_IBANS.noMatch,
      newAccountHolder: 'Max Unrelated',
      ...BANK,
    });
    expect(p.isError, text(p)).toBeFalsy();
    const out = structured<Pending>(p);
    expect(out.requiresSecondApproval).toBe(true);
    expect(text(p)).toMatch(/\[GREEN\] Verification of payee: MATCH/);
    expect(text(p)).toMatch(/\[AMBER\] Account holder: .*is not the employee/);
    expect(visible(p)).not.toContain('Max Unrelated');
    const evidence = s.app.env.approvals.get(out.approvalId)!.evidence as unknown as Evidence;
    expect(evidence.checks.find((c) => c.id === 'account-holder')?.status).toBe('amber');
    expect(evidence.summary.rows[0]!.status).toBe('amber');

    // one approver is not enough
    const bob = await login(s.web, 'bob');
    await decide(s.web, bob, out.approvalId, { verdict: 'approve' });
    expect(text(await call(client, 'payroll_apply_change', { approvalId: out.approvalId }))).toMatch(/Still waiting/);
    expect(batchRecords(s)).toHaveLength(0);
  });

  it("another employee's IBAN and holder placeholders for this employee are amber too", async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const [jane] = await find(s, client, 'Jane');
    const john = structured<{ employees: Array<{ iban: string; accountHolder: string }> }>(
      await call(client, 'payroll_find_employee', { query: 'John Sample' }),
    ).employees[0]!;
    const p = await call(client, 'payroll_propose_bank_change', {
      employee: jane!.employee,
      newIban: john.iban,
      newAccountHolder: john.accountHolder,
      ...BANK,
    });
    expect(p.isError, text(p)).toBeFalsy();
    expect(structured<Pending>(p).requiresSecondApproval).toBe(true);
    expect(text(p)).toMatch(/\[GREEN\] Verification of payee: MATCH/);
    expect(text(p)).toMatch(/\[AMBER\] Account holder/);
  });

  it('an absolute salary tells the agent nothing about the limits or the current salary', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const [jane] = await find(s, client, 'Jane'); // 4850.00 today; 10 % limit at 5335.00
    const propose = (newMonthlySalary: string) =>
      call(client, 'payroll_propose_salary_changes', {
        changes: [{ employee: jane!.employee, newMonthlySalary }],
        effectiveDate: '2027-01-01',
        reasonCode: 'CORR',
      });
    const within = await propose('4900.00');
    const above = await propose('5400.00');
    const same = await propose('4850.00'); // equal to the current salary: no exact-match oracle either
    for (const r of [within, above, same]) {
      expect(r.isError, text(r)).toBeFalsy();
      expect(visible(r)).not.toMatch(/aboveLimit|requiresSecondApproval|within the|above the|equals the current/);
    }
    expect(shape(above)).toBe(shape(within));
    expect(shape(same)).toBe(shape(within));
    expect(text(within)).toMatch(/approval screen/i);

    // The approver sees the verdicts.
    const [w, a, e] = [within, above, same].map((r) => s.app.env.approvals.get(structured<Pending>(r).approvalId)!);
    expect(w!.requiresSecondApproval).toBe(false);
    expect(a!.requiresSecondApproval).toBe(true);
    const checks = (x: typeof w) => (x!.evidence as unknown as Evidence).checks;
    expect(checks(a).find((c) => c.id === 'salary-1')).toMatchObject({ status: 'amber' });
    expect(checks(a).find((c) => c.id === 'salary-1')!.reason).toMatch(/above the 10 % limit/);
    expect(checks(e).find((c) => c.id === 'salary-1')).toMatchObject({ status: 'amber' });
    expect(checks(e).find((c) => c.id === 'salary-1')!.reason).toMatch(/equals the current salary/);
  });

  it('a percent change still tells the agent the verdict (it reveals nothing the agent did not send)', async () => {
    const s = await setup();
    const client = await connect(s, closers);
    const [jane] = await find(s, client, 'Jane');
    const p = await call(client, 'payroll_propose_salary_changes', {
      changes: [{ employee: jane!.employee, percent: 12 }],
      effectiveDate: '2027-01-01',
      reasonCode: 'PROM',
    });
    expect(structured<Pending>(p).requiresSecondApproval).toBe(true);
    expect(visible(p)).toMatch(/aboveLimit/);
  });

  it('opens no approval when the dry run of the batch-input record fails', async () => {
    // The employee disappears from the master between the read and the dry run (during the payee check).
    const s = await setup({
      onPayeeCheck: (master) =>
        writeFileSync(
          master,
          buildPayrollMaster(
            'ascii',
            EMPLOYEES.filter((e) => e.employeeId !== 10000001),
          ),
        ),
    });
    const client = await connect(s, closers);
    const [jane] = await find(s, client, 'Jane');
    const p = await call(client, 'payroll_propose_bank_change', {
      employee: jane!.employee,
      newIban: DEMO_IBANS.match,
      ...BANK,
    });
    expect(p.isError).toBe(true);
    expect(text(p)).toMatch(/dry run .* failed, so no approval was opened/);
    expect(text(p)).toMatch(/no master record has this EMPLOYEE-ID|no master record has this employeeId/i);
    expect(s.app.env.approvals.list()).toHaveLength(0);
    expect(batchRecords(s)).toHaveLength(0);
    expect(s.app.env.book.verify().ok).toBe(true);
  });
});
