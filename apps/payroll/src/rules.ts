/**
 * Rules of the Payroll app: the only code of this app. app.json declares the tools, their inputs and sensitivities,
 * the approval action (batch-input change records, dry run required, evidence kinds), the agent's view and every
 * template text; these rules do the computations behind them: the employee search, the verification of payee and
 * the account-holder, recent-change and status checks of a bank change, and the limits of salary changes.
 *
 * Names, IBANs and salaries reach the agent only as PII Guard placeholders. Rules read the payroll master and the
 * payee check only through ctx.read / ctx.tryRead (the caller's principal and PII session, the Gatekeeper and the
 * Audit log) and name personal values only by placeholder. Where a verdict would tell the agent something about a
 * value it only sees as a placeholder (an absolute salary), the rule withholds it from the agent's view.
 */
import {
  ProposalRejected,
  defineRules,
  listItems,
  signedPercent,
  type Check,
  type RuleContext,
} from '@legacy-bridge/runtime';
import * as z from 'zod/v4';
import {
  MAX_SALARY_CENTS,
  accountHolderCheck,
  applyPercent,
  assessSalaries,
  bicProblem,
  checkEffectiveDate,
  formatCents,
  ibanProblem,
  isoToYmd,
  normaliseIban,
  payeeVerdict,
  recentChange,
  toCents,
  ymdToIso,
} from './checks.ts';

export * from './checks.ts';

/** The `settings` of app.json; limits are configuration, not code. */
export const settingsSchema = z.object({
  salaryLimitPercent: z
    .number({ error: 'must be a percent such as 10' })
    .positive('must be a percent such as 10')
    .max(1000, 'must be a percent such as 10'),
  salaryTotalDeltaLimit: z
    .number({ error: 'must be a positive amount such as 2000' })
    .positive('must be a positive amount such as 2000'),
  recentChangeDays: z
    .number({ error: 'must be a whole number of days such as 30' })
    .int('must be a whole number of days such as 30')
    .nonnegative('must be a whole number of days such as 30'),
  maxChanges: z
    .number({ error: 'must be a positive whole number such as 20' })
    .int('must be a positive whole number such as 20')
    .positive('must be a positive whole number such as 20'),
});
export type PayrollSettings = z.infer<typeof settingsSchema>;

/** Evidence kinds of the two proposal tools (app.json `action.kind`); payroll_apply_change accepts only these. */
export const EVIDENCE_KINDS = { bank: 'payroll-bank-change', salary: 'payroll-salary-changes' } as const;

const PAYROLL = 'payroll';
const PAYEE_CHECK = 'payee-check';
const APPEND = 'payroll_append_pay_changes';

/** An employee record as the copybook adapter decodes it (values are placeholders after the Gatekeeper). */
interface EmployeeRecord {
  employeeId: unknown;
  employeeName: { firstName: unknown; lastName: unknown };
  costCenter: unknown;
  payGrade: unknown;
  monthlySalary: unknown;
  salaryCurrency: unknown;
  bankDetails: { accountHolder: unknown; iban: unknown; bic: unknown };
  employmentStatus: unknown;
  lastChangeDate: unknown;
}

/** One employee: what the agent may see (`masked`) and what only the rules use for their checks (`clear`). */
interface EmployeeView {
  masked: EmployeeRecord;
  clear: EmployeeRecord;
}

/** What the agent is told about one employee: placeholders for every personal value. */
interface AgentEmployee {
  employee: unknown;
  firstName: unknown;
  lastName: unknown;
  costCenter: string;
  payGrade: unknown;
  monthlySalary: unknown;
  salaryCurrency: unknown;
  accountHolder: unknown;
  iban: unknown;
  bic: unknown;
  status: string;
  lastChangeDate: string;
}

interface FindInput {
  query?: string;
  costCenter?: string;
  includeLeavers?: boolean;
}

interface BankInput {
  employee: string;
  newIban: string;
  newBic: string;
  newAccountHolder?: string;
  effectiveDate: string;
  reasonCode: string;
}

interface SalaryInput {
  changes: Array<{ employee: string; newMonthlySalary?: string; percent?: number }>;
  effectiveDate: string;
  reasonCode: string;
}

const s = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());
const STATUS_TEXT: Record<string, string> = { A: 'active', L: 'on leave', X: 'left the company' };
const statusText = (v: unknown) => STATUS_TEXT[s(v)] ?? `unknown status ${s(v)}`;
const nameOf = (e: EmployeeRecord) => `${s(e.employeeName.firstName)} ${s(e.employeeName.lastName)}`.trim();
const settingsOf = (ctx: RuleContext) => ctx.settings as unknown as PayrollSettings;

const asEmployee = (ctx: RuleContext, data: unknown): EmployeeView => {
  const masked = data as EmployeeRecord;
  return { masked, clear: ctx.pii.resolve(masked) };
};

async function employees(ctx: RuleContext): Promise<EmployeeView[]> {
  const r = await ctx.tryRead(PAYROLL, 'payroll_list_employees', { pageSize: 500 });
  if (!r.ok) throw new Error(`Could not read the payroll master: ${r.problem}`);
  return listItems(r.data).map((d) => asEmployee(ctx, d));
}

async function employee(ctx: RuleContext, ref: string): Promise<EmployeeView> {
  const id = ctx.pii.isPlaceholder(ref) ? ref : /^\d{8}$/.test(ref.trim()) ? Number(ref.trim()) : undefined;
  if (id === undefined)
    throw new ProposalRejected(
      'Pass the employee as the placeholder returned by payroll_find_employee (e.g. [[PERSONID_1a2b]]) or as the 8-digit employee id.',
    );
  if (typeof id === 'string') ctx.pii.clearOf(id); // a foreign placeholder is refused before anything is read
  const r = await ctx.tryRead(PAYROLL, 'payroll_get_employee', { employeeId: id });
  if (r.ok) return asEmployee(ctx, r.data);
  if (/has no EMPLOYEE-RECORD/i.test(r.problem))
    throw new ProposalRejected(
      'No employee with this id in the payroll master. Use payroll_find_employee to look the employee up.',
    );
  throw new ProposalRejected(`Could not read the employee: ${r.problem}`);
}

const agentEmployee = (e: EmployeeView): AgentEmployee => ({
  employee: e.masked.employeeId,
  firstName: e.masked.employeeName.firstName,
  lastName: e.masked.employeeName.lastName,
  costCenter: s(e.masked.costCenter),
  payGrade: e.masked.payGrade,
  monthlySalary: e.masked.monthlySalary,
  salaryCurrency: e.masked.salaryCurrency,
  accountHolder: e.masked.bankDetails.accountHolder,
  iban: e.masked.bankDetails.iban,
  bic: e.masked.bankDetails.bic,
  status: statusText(e.clear.employmentStatus),
  lastChangeDate: ymdToIso(Number(e.clear.lastChangeDate)) ?? '',
});

/** The position rows of the approval screen's business view. */
const position = (e: EmployeeView) => [
  { label: 'Employee', value: nameOf(e.masked) },
  { label: 'Employee id', value: s(e.masked.employeeId) },
  { label: 'Cost center', value: s(e.masked.costCenter) },
  { label: 'Status', value: statusText(e.clear.employmentStatus) },
];

/** The data subject of an employee's values in the PII vault. */
const subjectOf = (ctx: RuleContext, e: EmployeeView) => `${ctx.system(PAYROLL)}-${s(e.clear.employeeId)}`.slice(0, 80);

function activeOrReject(e: EmployeeView, label: string): Check | undefined {
  const status = s(e.clear.employmentStatus);
  if (status === 'X')
    throw new ProposalRejected(
      `${label} ${s(e.masked.employeeId)} has left the company (status X). Payroll master changes are not possible for leavers; ask payroll to handle a final payment by hand.`,
    );
  if (status === 'L')
    return {
      id: `status-${s(e.masked.employeeId)}`,
      label: 'Employment status',
      status: 'amber',
      reason: `employee ${s(e.masked.employeeId)} is on leave (status L)`,
    };
  return undefined;
}

/** A placeholder's clear text, or the value itself. */
const clearOrSelf = (ctx: RuleContext, v: string): unknown => (ctx.pii.isPlaceholder(v) ? ctx.pii.clearOf(v) : v);

export default defineRules({
  // -----------------------------------------------------------------------------------------------------------------
  // payroll_find_employee
  // -----------------------------------------------------------------------------------------------------------------

  /** Employees by name, id or placeholder, optionally in a cost center; leavers only on request. */
  findEmployees: async (ctx, raw) => {
    const input = raw as FindInput;
    const all = await employees(ctx);
    const q = input.query?.trim();
    const wanted = q && ctx.pii.isPlaceholder(q) ? s(ctx.pii.clearOf(q)) : q;
    const needle = wanted?.toLowerCase();
    const hits = all.filter((e) => {
      if (input.costCenter && s(e.clear.costCenter) !== input.costCenter) return false;
      if (!input.includeLeavers && s(e.clear.employmentStatus) === 'X') return false;
      if (!needle) return true;
      if (/^\d{8}$/.test(needle)) return s(e.clear.employeeId) === needle;
      const texts = [nameOf(e.clear), s(e.clear.bankDetails.accountHolder), s(e.clear.employeeId)];
      return texts.some((t) => t.toLowerCase().includes(needle));
    });
    return { count: hits.length, employees: hits.map(agentEmployee) };
  },

  /** The search result as text, from the Gatekeeper's (pseudonymised) result. */
  employeeText: (_ctx, _input, steps) => {
    const data = steps.result as { count: number; employees: AgentEmployee[] };
    const lines = data.employees.map(
      (e) =>
        `  ${s(e.employee)} ${s(e.firstName)} ${s(e.lastName)} · cost center ${e.costCenter} · ${e.status} · salary ${s(e.monthlySalary)} ${s(e.salaryCurrency)} per month · IBAN ${s(e.iban)} (holder ${s(e.accountHolder)}) · last change ${e.lastChangeDate}`,
    );
    return {
      text: [
        `${data.count} employee(s) found. Values in [[…]] are placeholders; pass them back unchanged.`,
        ...(lines.length ? lines : ['  nobody matches; try part of the last name or the cost center']),
      ].join('\n'),
      structured: data,
    };
  },

  // -----------------------------------------------------------------------------------------------------------------
  // payroll_propose_bank_change
  // -----------------------------------------------------------------------------------------------------------------

  /**
   * One bank-change record: IBAN and BIC format, verification of payee, account holder vs employee, recent master
   * change and employment status. NO_MATCH (and unknown answers) reject before anyone is asked.
   */
  bankChange: async (ctx, raw) => {
    const a = raw as unknown as BankInput;
    const today = ctx.today();
    const dateCheck = checkEffectiveDate(a.effectiveDate, today);
    const e = await employee(ctx, a.employee);
    const statusCheck = activeOrReject(e, 'Employee');
    const subject = subjectOf(ctx, e);

    const clearText = (v: string) => (ctx.pii.isPlaceholder(v) ? s(ctx.pii.clearOf(v)) : v.trim());
    const iban = normaliseIban(clearText(a.newIban));
    const ibanIssue = ibanProblem(iban);
    if (ibanIssue) throw new ProposalRejected(ibanIssue);
    const bic = clearText(a.newBic).toUpperCase();
    const bicIssue = bicProblem(bic);
    if (bicIssue) throw new ProposalRejected(bicIssue);
    const holder =
      a.newAccountHolder === undefined ? s(e.clear.bankDetails.accountHolder) : clearText(a.newAccountHolder);
    if (!holder || holder.length > 35)
      throw new ProposalRejected(
        'The account holder must have 1 to 35 characters (the length of NEW-ACCOUNT-HOLDER in the change record). Shorten it as the bank prints it.',
      );
    if (iban === s(e.clear.bankDetails.iban))
      throw new ProposalRejected('The new IBAN is already the account on record for this employee. Nothing to change.');

    const ibanPh = ctx.pii.protect(iban, 'BANK', subject);
    const bicPh = ctx.pii.protect(bic, 'BANK', subject);
    const holderPh =
      a.newAccountHolder !== undefined && ctx.pii.isPlaceholder(a.newAccountHolder)
        ? a.newAccountHolder
        : a.newAccountHolder === undefined
          ? s(e.masked.bankDetails.accountHolder)
          : ctx.pii.protect(holder, 'BANK', subject);

    const vop = await ctx.tryRead(PAYEE_CHECK, 'payee_check_verify_payee', {
      iban: ibanPh,
      accountHolderName: holderPh,
    });
    if (!vop.ok)
      throw new ProposalRejected(
        `The verification of payee could not run, so nothing was proposed: ${vop.problem} Try again later.`,
      );
    const answer = vop.data as { result?: unknown; checkId?: unknown; suggestedName?: unknown };
    const payeeCheck = {
      result: s(answer.result),
      checkId: s(answer.checkId),
      ...(answer.suggestedName ? { suggestedName: s(answer.suggestedName) } : {}),
    };
    const verdict = payeeVerdict(payeeCheck, holderPh);
    const recent = recentChange(Number(e.clear.lastChangeDate), today, settingsOf(ctx).recentChangeDays);
    // A genuine MATCH for someone else's account is still a redirected salary: compare with the employee.
    const owner = accountHolderCheck(
      holder,
      [nameOf(e.clear), s(e.clear.bankDetails.accountHolder)],
      holderPh,
      nameOf(e.masked),
    );
    const checks: Check[] = [
      verdict.check,
      owner.check,
      {
        id: 'iban-format',
        label: 'IBAN format',
        status: 'green',
        reason: `${ibanPh} has a valid format and mod-97 check digits`,
      },
      dateCheck,
      recent.check,
      ...(statusCheck ? [statusCheck] : []),
    ];
    const record = {
      changeType: 'B',
      employeeId: e.masked.employeeId,
      effectiveDate: isoToYmd(a.effectiveDate),
      bankChange: { newAccountHolder: holderPh, newIban: ibanPh, newBic: bicPh },
      reasonCode: a.reasonCode,
    };
    const oldBank = `${s(e.masked.bankDetails.iban)} · ${s(e.masked.bankDetails.bic)} · holder ${s(e.masked.bankDetails.accountHolder)}`;
    const newBank = `${ibanPh} · ${bicPh} · holder ${holderPh}`;
    return {
      params: { records: [record] },
      checks,
      requiresSecondApproval:
        verdict.requiresSecondApproval || owner.requiresSecondApproval || recent.requiresSecondApproval,
      evidence: {
        checks,
        payeeCheck,
        // Business view for the approval screen, computed here from the target systems, never from the agent.
        summary: {
          title: 'Change of bank details (one batch-input record)',
          rows: [
            {
              position: position(e),
              oldValue: oldBank,
              newValue: newBank,
              change: `from ${a.effectiveDate}, reason ${a.reasonCode}`,
              status: [verdict.check, owner.check].some((c) => c.status === 'amber') ? 'amber' : 'green',
            },
          ],
        },
      },
      agentLines: [`Employee ${s(e.masked.employeeId)}: ${s(e.masked.bankDetails.iban)} -> ${newBank}`],
      agentView: { employee: e.masked.employeeId, newIban: ibanPh, newBic: bicPh, newAccountHolder: holderPh },
    };
  },

  // -----------------------------------------------------------------------------------------------------------------
  // payroll_propose_salary_changes
  // -----------------------------------------------------------------------------------------------------------------

  /**
   * Salary-change records for one request: one per employee, by amount or percent, one currency, limits per
   * employee (settings.salaryLimitPercent) and per request (settings.salaryTotalDeltaLimit).
   */
  salaryChanges: async (ctx, raw) => {
    const a = raw as unknown as SalaryInput;
    const settings = settingsOf(ctx);
    const maxRecords = ctx.maxItems(PAYROLL, APPEND);
    if (maxRecords !== undefined && settings.maxChanges > maxRecords)
      throw new Error(
        `settings.maxChanges (${settings.maxChanges}) is above the ${maxRecords} records one batch-input write takes. Lower it in app.json.`,
      );
    const dateCheck = checkEffectiveDate(a.effectiveDate, ctx.today());
    const seen = new Set<string>();
    const lines: Array<{ e: EmployeeView; oldCents: number; newCents: number; byPercent: boolean; status?: Check }> =
      [];
    for (const [i, c] of a.changes.entries()) {
      const label = `Change ${i + 1}:`;
      if ((c.newMonthlySalary === undefined) === (c.percent === undefined))
        throw new ProposalRejected(`${label} give either newMonthlySalary or percent, not both and not neither.`);
      const e = await employee(ctx, c.employee);
      const id = s(e.clear.employeeId);
      if (seen.has(id))
        throw new ProposalRejected(
          `${label} employee ${s(e.masked.employeeId)} appears twice. Put one change per employee in a request.`,
        );
      seen.add(id);
      const status = activeOrReject(e, `${label} employee`);
      const oldCents = toCents(s(e.clear.monthlySalary));
      const newCents =
        c.percent !== undefined ? applyPercent(oldCents, c.percent) : toCents(s(clearOrSelf(ctx, c.newMonthlySalary!)));
      if (!(newCents > 0 && newCents <= MAX_SALARY_CENTS))
        throw new ProposalRejected(
          `${label} the new monthly salary must be above 0 and at most ${formatCents(MAX_SALARY_CENTS)} (PIC S9(7)V99).`,
        );
      if (newCents === oldCents && c.percent !== undefined)
        throw new ProposalRejected(
          `${label} a change of ${c.percent} % leaves the salary unchanged. Leave this employee out.`,
        );
      lines.push({ e, oldCents, newCents, byPercent: c.percent !== undefined, ...(status ? { status } : {}) });
    }
    const currencies = new Set(lines.map((l) => s(l.e.clear.salaryCurrency)));
    if (currencies.size > 1)
      throw new ProposalRejected(
        'The employees are paid in different currencies. Put the changes of each currency in a separate request.',
      );

    const assessment = assessSalaries(lines, settings.salaryLimitPercent / 100, settings.salaryTotalDeltaLimit);
    const limit = `${settings.salaryLimitPercent} %`;
    const totalLimit = formatCents(Math.round(settings.salaryTotalDeltaLimit * 100));
    const totalPh = ctx.pii.pseudonymise(formatCents(assessment.totalDeltaCents), 'SALARY');
    // With an absolute amount every verdict about it (percentage, limit, approver count, "unchanged", even the
    // placeholder of the new amount, which equals the old salary's placeholder when nothing changes) would tell
    // the agent something about the current salary it only sees as a placeholder. Only the approver gets them.
    const withhold = lines.some((l) => !l.byPercent);
    const checks: Check[] = [dateCheck];
    const agentChecks: Check[] = [dateCheck];
    const agentLines: string[] = [];
    const records: Array<Record<string, unknown>> = [];
    const rows: Array<Record<string, unknown>> = [];
    const agentChanges: Array<Record<string, unknown>> = [];
    lines.forEach((l, i) => {
      const idPh = s(l.e.masked.employeeId);
      const currencyPh = s(l.e.masked.salaryCurrency);
      const newPh = ctx.pii.pseudonymise(formatCents(l.newCents), 'SALARY', subjectOf(ctx, l.e));
      const ratio = assessment.ratios[i]!;
      const above = assessment.above[i]!;
      const unchanged = l.newCents === l.oldCents;
      const verdict = unchanged
        ? 'the new salary equals the current salary, so nothing would change; reject it unless this is intended'
        : above
          ? `above the ${limit} limit, so a second approver is required`
          : `within the ${limit} limit`;
      const check: Check = {
        id: `salary-${i + 1}`,
        label: `Change ${i + 1}`,
        status: above || unchanged ? 'amber' : 'green',
        reason: `employee ${idPh}: ${s(l.e.masked.monthlySalary)} -> ${newPh} (${signedPercent(ratio)}); ${verdict}`,
      };
      checks.push(check);
      if (l.byPercent) agentChecks.push(check);
      if (l.status) {
        checks.push(l.status);
        agentChecks.push(l.status);
      }
      const who = `employee ${idPh} ${s(l.e.masked.employeeName.firstName)} ${s(l.e.masked.employeeName.lastName)}`;
      agentLines.push(
        l.byPercent
          ? `Change ${i + 1}: ${who} -> ${newPh} (${signedPercent(ratio)}); ${above ? `above the ${limit} limit` : `within the ${limit} limit`}`
          : `Change ${i + 1}: ${who} -> the amount you gave; the limit check is shown to the approver only`,
      );
      agentChanges.push({
        employee: l.e.masked.employeeId,
        ...(l.byPercent
          ? { newMonthlySalary: newPh, percent: Number((ratio * 100).toFixed(2)), aboveLimit: above }
          : {}),
      });
      records.push({
        changeType: 'S',
        employeeId: l.e.masked.employeeId,
        effectiveDate: isoToYmd(a.effectiveDate),
        salaryChange: { newMonthlySalary: newPh, newSalaryCurrency: currencyPh },
        reasonCode: a.reasonCode,
      });
      rows.push({
        position: [...position(l.e), { label: 'Pay grade', value: s(l.e.masked.payGrade) }],
        oldValue: `${s(l.e.masked.monthlySalary)} ${currencyPh} per month`,
        newValue: `${newPh} ${currencyPh} per month`,
        change: signedPercent(ratio),
        status: above || unchanged ? 'amber' : 'green',
      });
    });
    const totalCheck: Check = {
      id: 'total-delta',
      label: 'Total monthly change',
      status: assessment.totalAbove ? 'amber' : 'green',
      reason: `${totalPh} per month for ${lines.length} employee(s); ${assessment.totalAbove ? `above the limit of ${totalLimit} per request, so a second approver is required` : `within the limit of ${totalLimit} per request`}`,
    };
    checks.push(totalCheck);
    if (withhold) {
      agentLines.push(
        'The limit checks and the total monthly change are shown on the approval screen only, because you gave at least one new salary as an amount.',
      );
    } else {
      agentChecks.push(totalCheck);
      agentLines.push(
        `Total monthly change ${totalPh}: ${assessment.totalAbove ? 'above' : 'within'} the limit of ${totalLimit} per request.`,
      );
    }
    return {
      params: { records },
      checks,
      requiresSecondApproval: assessment.requiresSecondApproval,
      withholdApproverCount: withhold,
      evidence: {
        checks,
        summary: {
          title: `Salary changes for ${lines.length} employee(s) from ${a.effectiveDate}, reason ${a.reasonCode} (one approval for the whole request)`,
          rows,
          total: { label: 'Total monthly change', value: totalPh },
        },
      },
      agentChecks,
      agentLines,
      agentView: { changes: agentChanges, ...(withhold ? {} : { totalMonthlyChange: totalPh }) },
    };
  },
});
