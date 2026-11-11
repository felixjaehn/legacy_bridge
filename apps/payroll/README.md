# Payroll app

Payroll master changes over MCP: change an employee's bank details after a verification of payee, or change the
monthly salaries of several employees in one request. Both are written as fixed-length change records to a
batch-input file of a COBOL payroll master, and only after a different person approved them. Built on Legacy Bridge
(generated servers `generated/payroll` (COBOL copybook `legacy/payroll.cpy` with the change copybook
`legacy/payroll-change.cpy`) and `generated/payee-check` (SOAP `legacy/payee-check.wsdl`), Gatekeeper, Audit log,
PII Guard) and only its public package APIs. All employees, salaries, IBANs and banks are invented.

A plain-English guide to both apps (who decides what, the rules, how to try it) is in [docs/apps.md](../../docs/apps.md).

Names, IBANs and salaries reach the model only as PII Guard placeholders such as `[[IBAN_20c2]]` or
`[[SALARY_7f3a]]`. This is pseudonymisation, not anonymisation: the placeholders stand for real values that the
Gatekeeper resolves right before the approved write.

## Run the demo

```sh
pnpm demo:payroll        # or: pnpm --filter @legacy-bridge/payroll demo
```

This starts three servers on 127.0.0.1, all sharing one state directory (`BRIDGE_HOME`, default `./.bridge`):

| Server          | URL                                                                    | Port variable              |
| --------------- | ---------------------------------------------------------------------- | -------------------------- |
| Payee Check     | http://localhost:4730/payee-check/VerificationService (SOAP 1.1, WSDL) | `PAYROLL_PAYEE_CHECK_PORT` |
| Approval screen | http://localhost:4748/approvals (sign in as `bob` or `carol`)          | `PAYROLL_WEB_PORT`         |
| Payroll MCP     | http://localhost:4761/mcp (audience `bridge:payroll-app`)              | `PAYROLL_MCP_PORT`         |

Port `0` picks a free port. The demo copies the payroll master (`mocks/cobol-batch/data/PAYMAST.DAT`) to
`$BRIDGE_HOME/payroll/PAYMAST.DAT` and appends approved change records to `$BRIDGE_HOME/payroll/PAYCHG.DAT`, so
it never edits committed data. The script prints a bearer token for `alice` (group `payroll-clerks`) and example
prompts. Configure your MCP client with the URL and `Authorization: Bearer <token>`. The auditor view is at
`/audit` (sign in as `erin`).

For stdio clients (e.g. Kiro) start the Payee Check mock (`pnpm --filter @legacy-bridge/payee-check start`) and the
approval screen (`pnpm web`), then run
`BRIDGE_PRINCIPAL=alice BRIDGE_GROUPS=payroll-clerks pnpm --filter @legacy-bridge/payroll start`. That appends to the
batch-input file configured in `generated/payroll/bridge.config.json` (`mocks/cobol-batch/data/PAYCHG.DAT`,
gitignored).

## Tools

| Tool                                                               | What it does                                                                                                                                                                        |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `payroll_find_employee`                                            | Finds employees by part of the name, the employee id or a placeholder, optionally per cost center (leavers only on request). Everything personal comes back as placeholders         |
| `payroll_propose_bank_change`                                      | New IBAN, BIC and account holder for one employee: format and mod-97 check, verification of payee (SOAP), dry run of the change record, one approval request                        |
| `payroll_propose_salary_changes`                                   | New monthly salary (amount or percent) for up to 20 employees with one effective date and reason: limits, dry run of the change records, ONE approval request for the whole request |
| `payroll_apply_change`                                             | After approval: appends the approved change records to the batch-input file; the document number (`PAYCHG-<timestamp>/<first>-<last>`) goes into the outcome entry of the audit log |
| `payroll_list_employees`, `payroll_get_employee` (generated reads) | The payroll master as the copybook describes it, pseudonymised. The raw append tool `payroll_append_pay_changes` is not exposed.                                                    |

Rejected before any approval, with a plain-English error and recorded in the audit log:

- bank change: verification of payee `NO_MATCH` (the payee's bank says the holder does not own the IBAN), a
  malformed IBAN or BIC, the IBAN already on record, an employee who left, an effective date in the past, change
  records that fail the dry run of the batch-input write (no approval is opened);
- salary change: the same employee twice, both or neither of amount and percent, an employee who left, a percent
  that leaves the salary unchanged, a salary outside PIC S9(7)V99, mixed currencies.

Shown as traffic lights to the approver, with a table of one row per employee (old and new values masked, revealable
with a recorded reveal):

- verification of payee `MATCH` (green), `CLOSE_MATCH` with the name the bank has on record as a placeholder, or
  `NOT_POSSIBLE` (bank does not take part): the last two need a second, different approver;
- an account holder who is neither the employee nor the holder on record (amber, even with `MATCH`): second
  approver, who should confirm the account with the employee in writing;
- a master record changed within `recentChangeDays` (30) days: second approver;
- a salary change above `salaryLimitPercent` (10 %) for one employee, or a total monthly change above
  `salaryTotalDeltaLimit` (2000.00) for the request: second approver;
- a new salary amount equal to the current salary (amber);
- employees on leave (amber), the effective date, the dry run of the batch-input write.

All limits are `settings` in `app.json`, not in code (see below).

## How it is built

The app is `app.json` plus `src/rules.ts` on the Legacy Bridge template (`@legacy-bridge/runtime`); there is no
server code. `app.json` declares the two targets, the Cedar policy file, the settings, `knownValues: ["payroll"]`
(names and account holders of the master are registered with the PII Guard before any tool runs) and the four
tools with their inputs, sensitivities, approval action (`requireValidDryRun`, evidence kinds
`payroll-bank-change` and `payroll-salary-changes`) and texts. `src/rules.ts` holds the computations (employee
search, verification of payee, account-holder and recent-change checks, salary limits and what the agent may be
told); `src/checks.ts` the pure helpers. `src/index.ts`, `src/main.ts` (stdio entry point, approval screen
from `app.approvalUrl`, default http://localhost:4748) and `test/package.test.ts` are rendered by the template:

```sh
node --import tsx packages/cli/src/bin.ts new app --check payroll    # exit 0 when they match app.json
node --import tsx packages/cli/src/bin.ts new app --update payroll   # re-render them
```

| Setting                 | Default | Meaning                                                                  |
| ----------------------- | ------- | ------------------------------------------------------------------------ |
| `salaryLimitPercent`    | 10      | A salary change above this percent for one employee needs two approvers  |
| `salaryTotalDeltaLimit` | 2000    | A total monthly change above this amount per request needs two approvers |
| `recentChangeDays`      | 30      | A master record changed within this many days makes a bank change amber  |
| `maxChanges`            | 20      | Most salary changes in one request (at most the 20 records of one write) |

To change a limit, edit `settings` in `app.json` and restart; the tool descriptions and checks follow.

## Example session

```
user:  Jane Example has a new account: IBAN XX41TBNK000020000001, BIC TBNKXXP1XXX, from 2026-12-01.
agent: payroll_find_employee { query: "Jane Example" }
  1 employee(s) found. [[PERSONID_1a2b]] [[PERSON_3c4d]] [[PERSON_5e6f]] · cost center CC1000 · active ·
  salary [[SALARY_7a8b]] [[SALARY_9c0d]] per month · IBAN [[IBAN_e1f2]] (holder [[BANK_a3b4]]) …
agent: payroll_propose_bank_change { employee: "[[PERSONID_1a2b]]", newIban: "XX41TBNK000020000001",
         newBic: "TBNKXXP1XXX", effectiveDate: "2026-12-01" }
  Not written yet: a different person must approve this change.
  [GREEN] Verification of payee: MATCH: the payee's bank confirms that the account belongs to [[BANK_a3b4]] …
bob approves on the approval screen
agent: payroll_apply_change { approvalId: "…" }
  Change records appended to the batch-input file … Document number: PAYCHG-20261106101500/000001-000001
```

A salary review for a team works the same way: `payroll_propose_salary_changes` with three employees and
`percent: 3` opens one approval; above the limits bob approves first and carol confirms.

## Policies

`policies/payroll.cedar`: `payroll-clerks` may read `payroll`, `payee-check` and the app's own tools (system
`payroll-app`) and request the one write `payroll/payroll_append_pay_changes`. Approvers (`approver` role on the
approval screen, or a `payroll-approvers` group) may reveal masked values (`revealSensitive`, rate limited, every
attempt recorded as `pii-revealed` or `pii-reveal-denied`). Nobody has `readSensitive`, so the agent never gets clear
values. Everything else is denied. The base policies of the Gatekeeper always apply: no write without an approval by
a different person, and above the limits two different approvers. `payroll-never-auto-approve` forbids `autoApprove`
for the whole payroll system, so bank and salary changes always keep four eyes, even if another policy file permits
automatic approval.

## Limits

- Pseudonymisation, not anonymisation. Placeholders are bound to the session that minted them; a placeholder from
  another session blocks the call.
- A new IBAN or name the user types into the chat is seen by the model in the chat itself. The app never echoes it
  back and records only placeholders or keyed fingerprints, but it cannot take it out of the conversation.
- With an absolute new salary the agent is told no percentage, no limit verdict, no approver count and no
  placeholder of the new amount (each would reveal something about the old salary); the approver sees them. With a
  percent it is told the percent it sent and the verdicts. One signal remains: after the first approval, "Still
  waiting" shows that a second approver was needed. Each such probe needs a human decision and is on the record.
- The salary limits apply per request. Splitting one raise into several requests stays below them unless an
  aggregation over requests is added; every request is still approved by a different person and on the record.
- The GnuCOBOL batch program `mocks/cobol-batch/cobol/PAYUPD.cbl` that would apply the change records is written but
  not run here; the master file is never changed by Legacy Bridge.
- `lastChangeDate` is the date of the last change of the whole master record, not only of the bank details.
