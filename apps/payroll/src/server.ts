/**
 * Payroll MCP server: payroll master changes over MCP. An agent finds employees in a COBOL copybook payroll master,
 * proposes a change of bank details (checked by a SOAP verification of payee) or salary changes for several
 * employees, and applies them after a different person approved: the change records are appended to a fixed-length
 * batch-input file that the nightly COBOL batch applies.
 *
 * Names, IBANs and salaries reach the agent only as PII Guard placeholders. The generated read tools of the
 * payroll master are exposed as they are; the raw append tool is not. Every change goes through
 * payroll_propose_bank_change / payroll_propose_salary_changes and payroll_apply_change, so no batch record is
 * written without the payee check and the limits of this app. Writes run only through the runtime's operation
 * runner, and execution uses the approved parameters, never anything the agent sends afterwards.
 */
import type { CallToolResult, McpServer, ServerContext } from '@modelcontextprotocol/server';
import { CopybookFileAdapter, type CopybookAdapterConfig } from '@legacy-bridge/adapter-copybook';
import { SoapAdapter, type SoapAdapterConfig } from '@legacy-bridge/adapter-soap';
import type { FieldSensitivity } from '@legacy-bridge/audit-log';
import type { GateResult } from '@legacy-bridge/gatekeeper';
import { effectiveClassification, type BridgeIR, type Operation } from '@legacy-bridge/ir';
import { PlaceholderError, parsePlaceholder, wholeValueLabel, type PseudonymSession } from '@legacy-bridge/pii-guard';
import {
  BridgeEnvironment,
  clientOf,
  createBridgeServerFactory,
  createOperationRunner,
  PLACEHOLDER_NOTE,
  type Adapter,
  type Identity,
} from '@legacy-bridge/runtime';
import * as z from 'zod/v4';
import {
  MAX_SALARY_CENTS,
  ProposalRejected,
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
  pct,
  recentChange,
  toCents,
  ymdToIso,
  type Check,
} from './checks.ts';
import { loadConfig, type PayrollConfig } from './config.ts';

/** System of the app's own tools in Cedar and the Audit log. */
export const APP_SYSTEM = 'payroll-app';
export const APPEND_TOOL = 'payroll_append_pay_changes';
const LIST_EMPLOYEES = 'payroll_list_employees';
const GET_EMPLOYEE = 'payroll_get_employee';
const VERIFY_PAYEE = 'payee_check_verify_payee';

/** Marks approvals opened by this app's proposal tools; payroll_apply_change executes no other approval. */
export const EVIDENCE_KINDS = { bank: 'payroll-bank-change', salary: 'payroll-salary-changes' } as const;

/** One target system: its IR and the adapter the runtime wraps. */
export interface TargetSystem {
  ir: BridgeIR;
  adapter: Adapter;
}

export interface PayrollServerOptions {
  payroll: TargetSystem;
  payeeCheck: TargetSystem;
  env: BridgeEnvironment;
  config: PayrollConfig;
  /** "Today" as YYYY-MM-DD (UTC). Injected for deterministic tests. */
  today?: () => string;
}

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

/** One employee: what the agent may see (`masked`) and what only this server uses for its checks (`clear`). */
interface EmployeeView {
  masked: EmployeeRecord;
  clear: EmployeeRecord;
}

/** Everything a proposal computed; becomes the approval's parameters and evidence. */
interface PreparedProposal {
  params: Record<string, unknown>;
  checks: Check[];
  requiresSecondApproval: boolean;
  evidence: Record<string, unknown>;
  /** The checks as the agent is told them (default: `checks`); never more than the approver sees. */
  agentChecks?: Check[];
  /**
   * The agent is not told whether one or two approvers are needed (the answer would reveal a value it only sees as a
   * placeholder, such as the current salary). The approver still sees it.
   */
  withholdApproverCount?: boolean;
  /** What the agent is told: placeholders and check results only. */
  agentLines: string[];
  agentView: Record<string, unknown>;
}

const ok = (text: string, structured?: Record<string, unknown>): CallToolResult => ({
  content: [{ type: 'text', text }],
  ...(structured ? { structuredContent: structured } : {}),
});
const fail = (text: string, structured?: Record<string, unknown>): CallToolResult => ({
  content: [{ type: 'text', text }],
  isError: true,
  ...(structured ? { structuredContent: structured } : {}),
});

const items = (data: unknown): unknown[] =>
  Array.isArray(data) ? data : ((data as { items?: unknown[] } | undefined)?.items ?? []);

const gateProblem = (r: GateResult): string =>
  r.status === 'blocked'
    ? `Blocked by the Gatekeeper: ${r.reason}${r.policies.length ? ` (policies: ${r.policies.join(', ')})` : ''}.`
    : r.status === 'error'
      ? r.message
      : r.status === 'pending'
        ? 'unexpected approval request'
        : '';

const light = (c: Check) => `[${c.status.toUpperCase()}] ${c.label}: ${c.reason}`;
const s = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());
const STATUS_TEXT: Record<string, string> = { A: 'active', L: 'on leave', X: 'left the company' };
const statusText = (v: unknown) => STATUS_TEXT[s(v)] ?? `unknown status ${s(v)}`;
const nameOf = (e: EmployeeRecord) => `${s(e.employeeName.firstName)} ${s(e.employeeName.lastName)}`.trim();
const isPlaceholder = (v: unknown): boolean => typeof v === 'string' && !!parsePlaceholder(v);

const IntentSchema = z.string().max(500).optional().describe('Why you make this call, in one sentence.');
const DateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const EmployeeRefSchema = z
  .string()
  .min(1)
  .max(40)
  .describe('The employee placeholder from payroll_find_employee (e.g. [[PERSONID_1a2b]]) or the 8-digit employee id');
const ApprovalIdSchema = z.string().min(1).max(100).describe('Approval id returned by the proposal');

export function createPayrollServerFactory(o: PayrollServerOptions): (identity: Identity) => McpServer {
  const { payroll, payeeCheck, env, config } = o;
  const today = o.today ?? (() => new Date().toISOString().slice(0, 10));
  // The raw append tool stays hidden: the base server only gets the read operations of the payroll master.
  const readOnly: BridgeIR = {
    ...payroll.ir,
    operations: payroll.ir.operations.filter((op) => effectiveClassification(op) === 'read'),
  };
  const base = createBridgeServerFactory({ ir: readOnly, adapter: payroll.adapter, env, serverName: 'payroll' });
  const runPayroll = createOperationRunner({ ir: payroll.ir, adapter: payroll.adapter, env });
  const runPayeeCheck = createOperationRunner({ ir: payeeCheck.ir, adapter: payeeCheck.adapter, env });
  const opIn = (ir: BridgeIR, name: string): Operation => {
    const op = ir.operations.find((x) => x.toolName === name);
    if (!op) throw new Error(`The target IR has no operation ${name}. Regenerate it with bridge generate.`);
    return op;
  };
  const appendOp = opIn(payroll.ir, APPEND_TOOL);
  const listOp = opIn(payroll.ir, LIST_EMPLOYEES);
  const getOp = opIn(payroll.ir, GET_EMPLOYEE);
  const verifyOp = opIn(payeeCheck.ir, VERIFY_PAYEE);
  // One request is one batch: at most as many records as the change-record operation takes (maxRecords).
  const maxRecords = (appendOp.input[0]?.type as { maxItems?: number } | undefined)?.maxItems ?? 20;

  // Names and account holders of the master are registered once, so the PII Guard also finds them in free text
  // (an intent such as "Jane Example moved to a new bank"). Every tool waits for it (fail-closed).
  const knownValuesReady = (async () => {
    for (const set of (await payroll.adapter.knownValues?.()) ?? [])
      env.piiGuard.registerKnownValues(set.subject, set.values);
  })();
  knownValuesReady.catch(() => undefined);

  return (identity: Identity) => {
    const server = base(identity);
    const principal = identity.principal;
    const pii: PseudonymSession = env.piiGuard.session(principal.id);

    /** Runs a local Payroll app step through the Gatekeeper, so it is permitted by Cedar and on the record. */
    async function local<T>(
      ctx: ServerContext,
      tool: string,
      params: Record<string, unknown>,
      sensitivity: Record<string, FieldSensitivity>,
      intent: string | undefined,
      fn: () => Promise<T>,
    ): Promise<{ result: GateResult; value?: T }> {
      try {
        await knownValuesReady;
      } catch (e) {
        return {
          result: {
            status: 'error',
            correlationId: '',
            message: `Not executed: the known personal values of the payroll master could not be registered (${(e as Error).message}). Ask an administrator to check the payroll data file and restart the server.`,
          },
        };
      }
      let value: T | undefined;
      const result = await env.gatekeeper.execute(
        {
          principal,
          agent: { client: clientOf(server, ctx).info },
          ...(intent ? { intent } : {}),
          system: APP_SYSTEM,
          tool,
          classification: 'read',
          params,
          sensitivity,
          pii,
        },
        {
          invoke: async () => {
            value = await fn();
            return { data: value };
          },
        },
      );
      return { result, ...(value !== undefined ? { value } : {}) };
    }

    /** The clear value behind a placeholder of this session (foreign or unknown placeholders are refused). */
    function clearOf(v: string): unknown {
      try {
        return pii.resolve(v).data;
      } catch (e) {
        if (e instanceof PlaceholderError) throw new ProposalRejected(e.message);
        throw e;
      }
    }

    /** A value for a change record: the placeholder the agent passed, or a new placeholder for a clear value. */
    function protect(value: string, fallbackLabel: string, subject: string): string {
      if (isPlaceholder(value)) return value;
      const known = pii.pseudonymise(value).data;
      if (isPlaceholder(known)) return known;
      return pii.pseudonymiseValue(value, wholeValueLabel(value) ?? fallbackLabel, subject);
    }

    const asEmployee = (data: unknown): EmployeeView => {
      const masked = data as EmployeeRecord;
      return { masked, clear: pii.resolve(masked).data };
    };

    async function employees(client: string): Promise<EmployeeView[]> {
      const r = await runPayroll({ op: listOp, principal, client, params: { pageSize: 500 }, pii });
      if (r.status !== 'ok') throw new Error(`Could not read the payroll master: ${gateProblem(r)}`);
      return items(r.data).map(asEmployee);
    }

    async function employee(client: string, ref: string): Promise<EmployeeView> {
      const id = isPlaceholder(ref) ? ref : /^\d{8}$/.test(ref.trim()) ? Number(ref.trim()) : undefined;
      if (id === undefined)
        throw new ProposalRejected(
          'Pass the employee as the placeholder returned by payroll_find_employee (e.g. [[PERSONID_1a2b]]) or as the 8-digit employee id.',
        );
      if (typeof id === 'string') clearOf(id); // a foreign placeholder is refused before anything is read
      const r = await runPayroll({ op: getOp, principal, client, params: { employeeId: id }, pii });
      if (r.status === 'ok') return asEmployee(r.data);
      const problem = gateProblem(r);
      if (/has no EMPLOYEE-RECORD/i.test(problem))
        throw new ProposalRejected(
          'No employee with this id in the payroll master. Use payroll_find_employee to look the employee up.',
        );
      throw new ProposalRejected(`Could not read the employee: ${problem}`);
    }

    /** The agent's view of one employee: placeholders for every personal value. */
    const agentEmployee = (e: EmployeeView) => ({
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

    const position = (e: EmployeeView) => [
      { label: 'Employee', value: nameOf(e.masked) },
      { label: 'Employee id', value: s(e.masked.employeeId) },
      { label: 'Cost center', value: s(e.masked.costCenter) },
      { label: 'Status', value: statusText(e.clear.employmentStatus) },
    ];

    const subjectOf = (e: EmployeeView) => `${payroll.ir.system.id}-${s(e.clear.employeeId)}`.slice(0, 80);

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

    // ---------------------------------------------------------------------------------------------------------
    // Find employees
    // ---------------------------------------------------------------------------------------------------------
    server.registerTool(
      'payroll_find_employee',
      {
        title: 'Find employees in the payroll master',
        description:
          'Finds employees by name, employee id or a placeholder you got earlier, optionally within a cost center (leavers only on request). Names, employee ids, IBANs and salaries come back as placeholders; pass them back unchanged to the proposal tools. Read only.\n\n' +
          PLACEHOLDER_NOTE,
        inputSchema: z.object({
          query: z
            .string()
            .min(1)
            .max(80)
            .optional()
            .describe('Part of the name, the 8-digit employee id or a placeholder; leave out to list everyone'),
          costCenter: z.string().min(1).max(10).optional().describe('Cost center, e.g. CC1000'),
          includeLeavers: z.boolean().optional().describe('Also list employees who left (status X); default false'),
          bridge_intent: IntentSchema,
        }),
        annotations: { readOnlyHint: true, openWorldHint: true },
      },
      async (args, ctx) => {
        const client = clientOf(server, ctx).info;
        const { bridge_intent, ...params } = args;
        const { result } = await local(
          ctx,
          'payroll_find_employee',
          params,
          { query: 'personal' },
          bridge_intent,
          async () => {
            const all = await employees(client);
            const q = args.query?.trim();
            const wanted = q && isPlaceholder(q) ? s(clearOf(q)) : q;
            const needle = wanted?.toLowerCase();
            const hits = all.filter((e) => {
              if (args.costCenter && s(e.clear.costCenter) !== args.costCenter) return false;
              if (!args.includeLeavers && s(e.clear.employmentStatus) === 'X') return false;
              if (!needle) return true;
              if (/^\d{8}$/.test(needle)) return s(e.clear.employeeId) === needle;
              const texts = [nameOf(e.clear), s(e.clear.bankDetails.accountHolder), s(e.clear.employeeId)];
              return texts.some((t) => t.toLowerCase().includes(needle));
            });
            return { count: hits.length, employees: hits.map(agentEmployee) };
          },
        );
        if (result.status !== 'ok') return fail(gateProblem(result));
        // The Gatekeeper's result (pseudonymised once more), never the raw value.
        const data = result.data as { count: number; employees: Array<ReturnType<typeof agentEmployee>> };
        const lines = data.employees.map(
          (e) =>
            `  ${s(e.employee)} ${s(e.firstName)} ${s(e.lastName)} · cost center ${e.costCenter} · ${e.status} · salary ${s(e.monthlySalary)} ${s(e.salaryCurrency)} per month · IBAN ${s(e.iban)} (holder ${s(e.accountHolder)}) · last change ${e.lastChangeDate}`,
        );
        return ok(
          [
            `${data.count} employee(s) found. Values in [[…]] are placeholders; pass them back unchanged.`,
            ...(lines.length ? lines : ['  nobody matches; try part of the last name or the cost center']),
          ].join('\n'),
          data,
        );
      },
    );

    // ---------------------------------------------------------------------------------------------------------
    // Bank details: propose (verification of payee, dry run) -> approval -> apply
    // ---------------------------------------------------------------------------------------------------------
    async function prepareBankChange(
      client: string,
      a: {
        employee: string;
        newIban: string;
        newBic: string;
        newAccountHolder?: string | undefined;
        effectiveDate: string;
        reasonCode: string;
      },
    ): Promise<PreparedProposal> {
      const dateCheck = checkEffectiveDate(a.effectiveDate, today());
      const e = await employee(client, a.employee);
      const statusCheck = activeOrReject(e, 'Employee');
      const subject = subjectOf(e);

      const clearText = (v: string) => (isPlaceholder(v) ? s(clearOf(v)) : v.trim());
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
        throw new ProposalRejected(
          'The new IBAN is already the account on record for this employee. Nothing to change.',
        );

      const ibanPh = protect(iban, 'BANK', subject);
      const bicPh = protect(bic, 'BANK', subject);
      const holderPh = isPlaceholder(a.newAccountHolder ?? '')
        ? a.newAccountHolder!
        : a.newAccountHolder === undefined
          ? s(e.masked.bankDetails.accountHolder)
          : protect(holder, 'BANK', subject);

      const vop = await runPayeeCheck({
        op: verifyOp,
        principal,
        client,
        params: { iban: ibanPh, accountHolderName: holderPh },
        pii,
      });
      if (vop.status !== 'ok')
        throw new ProposalRejected(
          `The verification of payee could not run, so nothing was proposed: ${gateProblem(vop)} Try again later.`,
        );
      const answer = vop.data as { result?: unknown; checkId?: unknown; suggestedName?: unknown };
      const verdict = payeeVerdict(
        {
          result: s(answer.result),
          checkId: s(answer.checkId),
          ...(answer.suggestedName ? { suggestedName: s(answer.suggestedName) } : {}),
        },
        holderPh,
      );
      const recent = recentChange(Number(e.clear.lastChangeDate), today(), config.recentChangeDays);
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
      const requiresSecondApproval =
        verdict.requiresSecondApproval || owner.requiresSecondApproval || recent.requiresSecondApproval;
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
        requiresSecondApproval,
        evidence: {
          kind: EVIDENCE_KINDS.bank,
          checks,
          payeeCheck: {
            result: s(answer.result),
            checkId: s(answer.checkId),
            ...(answer.suggestedName ? { suggestedName: s(answer.suggestedName) } : {}),
          },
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
    }

    /**
     * Opens the approval for prepared change records. The Gatekeeper runs the dry run of the batch-input write first
     * and opens no approval if it fails, so nobody is asked to approve records that cannot be written.
     */
    async function openApproval(
      client: string,
      intent: string | undefined,
      value: PreparedProposal,
      next: string,
    ): Promise<CallToolResult> {
      const gate = await runPayroll({
        op: appendOp,
        principal,
        client,
        ...(intent ? { intent } : {}),
        params: value.params,
        requiresSecondApproval: value.requiresSecondApproval,
        evidence: value.evidence,
        requireValidDryRun: true,
        pii,
      });
      if (gate.status === 'error') return fail(`Proposal not opened: ${gate.message}`);
      if (gate.status !== 'pending') return fail(`Proposal not opened: ${gateProblem(gate) || gate.status}`);
      const agentChecks = value.agentChecks ?? value.checks;
      const structured = {
        status: 'pending',
        approvalId: gate.approvalId,
        approvalUrl: gate.approvalUrl,
        ...(value.withholdApproverCount ? {} : { requiresSecondApproval: value.requiresSecondApproval }),
        dryRun: 'ok',
        checks: agentChecks.map((c) => ({ id: c.id, label: c.label, status: c.status })),
        ...value.agentView,
      };
      return ok(
        [
          'Not written yet: a different person must approve this change.',
          value.withholdApproverCount
            ? 'Whether one or two approvers are needed is shown on the approval screen only.'
            : value.requiresSecondApproval
              ? 'Two different approvers are required.'
              : '',
          ...value.agentLines,
          'Dry run of the batch-input write: passed (nothing written)',
          'Checks:',
          ...agentChecks.map(light),
          `Approval screen: ${gate.approvalUrl}`,
          `approval id: ${gate.approvalId}`,
          `When it is approved, call ${next} with approvalId="${gate.approvalId}". Do not approve it yourself.`,
        ]
          .filter(Boolean)
          .join('\n'),
        structured,
      );
    }

    server.registerTool(
      'payroll_propose_bank_change',
      {
        title: 'Propose a change of bank details',
        description:
          "Checks a new IBAN for one employee with the payee's bank (verification of payee), runs a dry run of the batch-input change record and opens an approval request for a different person. NO_MATCH is refused; CLOSE_MATCH, a bank that does not take part, an account holder who is not the employee, or a master record changed recently need two approvers. It never writes by itself.\n\n" +
          PLACEHOLDER_NOTE,
        inputSchema: z.object({
          employee: EmployeeRefSchema,
          newIban: z.string().min(1).max(80).describe('New IBAN (or its placeholder)'),
          newBic: z.string().min(1).max(40).describe('BIC of the new account (or its placeholder)'),
          newAccountHolder: z
            .string()
            .min(1)
            .max(80)
            .optional()
            .describe('Account holder of the new account (default: the holder on record)'),
          effectiveDate: DateSchema.describe('First payday the new account is used for, YYYY-MM-DD'),
          reasonCode: z.enum(['ACCT', 'CORR']).default('ACCT').describe('ACCT new account, CORR correction'),
          bridge_intent: IntentSchema,
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      },
      async (args, ctx) => {
        const client = clientOf(server, ctx).info;
        const { bridge_intent, ...params } = args;
        const { result, value } = await local(
          ctx,
          'payroll_propose_bank_change',
          params,
          { employee: 'personal', newIban: 'personal', newBic: 'personal', newAccountHolder: 'personal' },
          bridge_intent,
          () => prepareBankChange(client, args),
        );
        if (result.status !== 'ok' || !value) return fail(`Proposal rejected: ${gateProblem(result)}`);
        return openApproval(client, bridge_intent, value, 'payroll_apply_change');
      },
    );

    // ---------------------------------------------------------------------------------------------------------
    // Salaries: propose (limits, dry run) -> one approval for the batch -> apply
    // ---------------------------------------------------------------------------------------------------------
    async function prepareSalaryChanges(
      client: string,
      a: {
        changes: Array<{ employee: string; newMonthlySalary?: string | undefined; percent?: number | undefined }>;
        effectiveDate: string;
        reasonCode: string;
      },
    ): Promise<PreparedProposal> {
      const dateCheck = checkEffectiveDate(a.effectiveDate, today());
      const seen = new Set<string>();
      const lines: Array<{
        e: EmployeeView;
        oldCents: number;
        newCents: number;
        byPercent: boolean;
        status?: Check;
      }> = [];
      for (const [i, c] of a.changes.entries()) {
        const label = `Change ${i + 1}:`;
        if ((c.newMonthlySalary === undefined) === (c.percent === undefined))
          throw new ProposalRejected(`${label} give either newMonthlySalary or percent, not both and not neither.`);
        const e = await employee(client, c.employee);
        const id = s(e.clear.employeeId);
        if (seen.has(id))
          throw new ProposalRejected(
            `${label} employee ${s(e.masked.employeeId)} appears twice. Put one change per employee in a request.`,
          );
        seen.add(id);
        const status = activeOrReject(e, `${label} employee`);
        const oldCents = toCents(s(e.clear.monthlySalary));
        const newCents =
          c.percent !== undefined ? applyPercent(oldCents, c.percent) : toCents(s(clearOrSelf(c.newMonthlySalary!)));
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

      const assessment = assessSalaries(lines, config.salaryPercentLimit, config.salaryTotalDeltaLimit);
      const limit = `${(config.salaryPercentLimit * 100).toFixed(0)} %`;
      const totalLimit = formatCents(Math.round(config.salaryTotalDeltaLimit * 100));
      const totalPh = pii.pseudonymiseValue(formatCents(assessment.totalDeltaCents), 'SALARY');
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
        const newPh = pii.pseudonymiseValue(formatCents(l.newCents), 'SALARY', subjectOf(l.e));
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
          reason: `employee ${idPh}: ${s(l.e.masked.monthlySalary)} -> ${newPh} (${pct(ratio)}); ${verdict}`,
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
            ? `Change ${i + 1}: ${who} -> ${newPh} (${pct(ratio)}); ${above ? `above the ${limit} limit` : `within the ${limit} limit`}`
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
          change: pct(ratio),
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
          kind: EVIDENCE_KINDS.salary,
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
    }

    /** A placeholder's clear text, or the value itself. */
    function clearOrSelf(v: string): unknown {
      return isPlaceholder(v) ? clearOf(v) : v;
    }

    server.registerTool(
      'payroll_propose_salary_changes',
      {
        title: 'Propose salary changes',
        description: `Proposes new monthly salaries for up to ${maxRecords} employees as ONE request: each as a new amount or a percent change, with one effective date and reason. Runs a dry run of the batch-input change records and opens one approval request for a different person. A change above ${(config.salaryPercentLimit * 100).toFixed(0)} % for one employee, or a total monthly change above ${config.salaryTotalDeltaLimit} for the request, needs two approvers. It never writes by itself.\n\n${PLACEHOLDER_NOTE}`,
        inputSchema: z.object({
          changes: z
            .array(
              z.object({
                employee: EmployeeRefSchema,
                newMonthlySalary: z
                  .string()
                  .regex(/^\d{1,7}(\.\d{1,2})?$/)
                  .optional()
                  .describe('New monthly salary, e.g. 5100.00 (or give percent instead)'),
                percent: z.number().min(-50).max(100).optional().describe('Change in percent, e.g. 3 for +3 %'),
              }),
            )
            .min(1)
            .max(maxRecords),
          effectiveDate: DateSchema.describe('First month of the new salary, YYYY-MM-DD'),
          reasonCode: z.enum(['PROM', 'ANRV', 'CORR']).describe('PROM promotion, ANRV annual review, CORR correction'),
          bridge_intent: IntentSchema,
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      },
      async (args, ctx) => {
        const client = clientOf(server, ctx).info;
        const { bridge_intent, ...params } = args;
        const { result, value } = await local(
          ctx,
          'payroll_propose_salary_changes',
          params,
          { changes: 'personal' },
          bridge_intent,
          () => prepareSalaryChanges(client, args),
        );
        if (result.status !== 'ok' || !value) return fail(`Proposal rejected: ${gateProblem(result)}`);
        return openApproval(client, bridge_intent, value, 'payroll_apply_change');
      },
    );

    // ---------------------------------------------------------------------------------------------------------
    // Apply an approved change
    // ---------------------------------------------------------------------------------------------------------
    server.registerTool(
      'payroll_apply_change',
      {
        title: 'Apply an approved payroll change',
        description:
          'Appends the approved change records to the batch-input file of the payroll master; the nightly batch applies them. Only works after a different person approved the request; the approved values are used, not anything you send.',
        inputSchema: z.object({ approvalId: ApprovalIdSchema, bridge_intent: IntentSchema }),
        annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
      },
      async ({ approvalId, bridge_intent }, ctx) => {
        const a = env.approvals.get(approvalId);
        const kinds: readonly unknown[] = Object.values(EVIDENCE_KINDS);
        // Only approvals opened by the proposal tools (with their payee check and limits) are executed here.
        if (a && a.principal === principal.id && a.tool === APPEND_TOOL && !kinds.includes(a.evidence?.kind))
          return fail(
            `Approval ${approvalId} was not opened by payroll_propose_bank_change or payroll_propose_salary_changes, so it is not executed. Propose the change with one of these tools.`,
          );
        const r = await runPayroll({
          op: appendOp,
          principal,
          client: clientOf(server, ctx).info,
          ...(bridge_intent ? { intent: bridge_intent } : {}),
          params: {},
          approvalId,
          pii,
        });
        switch (r.status) {
          case 'ok': {
            const data = (r.data ?? {}) as { recordCount?: unknown; batchId?: unknown };
            return ok(
              `Change records appended to the batch-input file; the nightly payroll batch applies them. Document number: ${r.documentNumber ?? 'none'} (${s(data.recordCount)} record(s)).\n\n[audit ${r.correlationId}]`,
              {
                status: 'ok',
                documentNumber: r.documentNumber ?? '',
                recordCount: Number(data.recordCount ?? 0),
                correlationId: r.correlationId,
              },
            );
          }
          case 'pending':
            return ok(`Still waiting for approval. Approval screen: ${r.approvalUrl}`, {
              status: 'pending',
              approvalId: r.approvalId,
              approvalUrl: r.approvalUrl,
            });
          default:
            return fail(`${gateProblem(r)} Do not retry with different wording; ask a human to review the approval.`);
        }
      },
    );

    return server;
  };
}

export interface PayrollSetup {
  home?: string;
  configFile?: string;
  approvalBaseUrl?: string;
  /** Overrides the payee check base URL from the config (e.g. a mock on a random port). */
  payeeCheckUrl?: string;
  /** In-process fetch for the payee check (tests). */
  fetch?: typeof fetch;
  /** Absolute path of the payroll master file (e.g. a copy in BRIDGE_HOME). */
  masterFile?: string;
  /** Absolute path of the batch-input file the approved change records are appended to. */
  batchFile?: string;
  today?: () => string;
}

/** Loads config, policies and state, and returns a ready server factory. */
export function createPayrollApp(s: PayrollSetup = {}) {
  const loaded = loadConfig(s.configFile);
  const { config, policies } = loaded;
  const env = BridgeEnvironment.open({
    ...(s.home ? { home: s.home } : {}),
    policies,
    approvalBaseUrl: s.approvalBaseUrl ?? process.env.BRIDGE_APPROVAL_URL ?? 'http://localhost:4748',
  });
  const copybookCfg = loaded.payrollAdapter as CopybookAdapterConfig;
  const masterFile = s.masterFile ?? copybookCfg.dataFile;
  const batchFile = s.batchFile ?? copybookCfg.batchInput?.file;
  const copybook = new CopybookFileAdapter(loaded.payroll.ir, {
    ...copybookCfg,
    ...(masterFile ? { dataFile: masterFile } : {}),
    ...(batchFile ? { batchInput: { ...copybookCfg.batchInput, file: batchFile } } : {}),
    baseDir: loaded.payroll.dir,
  });
  const soap = new SoapAdapter(loaded.payeeCheck.ir, {
    ...(loaded.payeeCheckAdapter as SoapAdapterConfig),
    ...(s.payeeCheckUrl ? { baseUrl: s.payeeCheckUrl } : {}),
    ...(s.fetch ? { fetch: s.fetch } : {}),
  });
  const factory = createPayrollServerFactory({
    payroll: { ir: loaded.payroll.ir, adapter: copybook },
    payeeCheck: { ir: loaded.payeeCheck.ir, adapter: soap },
    env,
    config,
    ...(s.today ? { today: s.today } : {}),
  });
  return {
    factory,
    env,
    config,
    payroll: loaded.payroll.ir,
    payeeCheck: loaded.payeeCheck.ir,
    files: { master: masterFile ?? '', batch: batchFile ?? '' },
  };
}
