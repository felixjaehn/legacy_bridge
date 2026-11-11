# Design: Payroll app

## Overview

```
agent ──payroll_find_employee──────▶ runner reads (Gatekeeper → CopybookFileAdapter → PAYMAST.DAT)
                                      names, IBANs, salaries come back as placeholders

agent ──payroll_propose_bank_change──▶ runner: payee_check_verify_payee (SoapAdapter → Payee Check mock)
                                        │ MATCH / CLOSE_MATCH / NOT_POSSIBLE        NO_MATCH → refused, recorded
                                        ▼
                                       runner → Gatekeeper: pending approval for payroll_append_pay_changes,
                                       dry run = encode + check the change record (preview of what PAYUPD reads)
                                        ▼ approval screen: bob [+ carol for CLOSE_MATCH / NOT_POSSIBLE]
agent ──payroll_apply_change────────▶ runner (approvedParams) → append to PAYCHG.DAT under a lock
                                       → document number PAYCHG-<time>/<first>-<last> in the outcome entry

nightly: PAYUPD.cbl reads PAYMAST.DAT + PAYCHG.DAT → PAYMAST.NEW + PAYCHG.REJ (not run here)
```

## Components

| Where                                        | Purpose                                                                                      |
| -------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `legacy/payroll.cpy`                         | employee master, 200 bytes                                                                   |
| `legacy/payroll-change.cpy`                  | change record `PAY-CHANGE-RECORD`, 200 bytes, bank view REDEFINES salary view                |
| `legacy/payee-check.wsdl`                    | `VerifyPayee`, SOAP 1.1 document/literal                                                     |
| `packages/adapter-copybook/src/batch.ts`     | generic batch input: checks, preview, stamps, locked atomic append                           |
| `mocks/cobol-batch/src/employees.ts`         | eight invented employees                                                                     |
| `mocks/cobol-batch/src/payroll.ts`           | `buildPayrollMaster`, `readPayChanges`, contract mock (`@legacy-bridge/cobol-batch/payroll`) |
| `mocks/cobol-batch/cobol/PAYUPD.cbl`         | nightly batch that applies the change records (written, not run)                             |
| `mocks/payee-check`                          | Hono SOAP mock with name matching and faults                                                 |
| `generated/payroll`, `generated/payee-check` | generated targets with human confirmations (`enrichment.confirmed.json`)                     |
| `apps/payroll`                               | `app.json` + `src/rules.ts` on the template, pure checks, policies, demo                     |

## Decisions

- **Batch input instead of writing the master.** Mainframe payroll is changed by change records that a batch job
  validates and applies; writing the master would bypass those checks. The adapter appends, the batch applies.
- **One layout with two views.** Bank and salary changes share one 200-byte record; `CHANGE-TYPE` (88-levels `B`,
  `S`) says which REDEFINES view is filled. One tool (`payroll_append_pay_changes`) takes 1 to 20 records, so a
  salary round for several employees is one change with one approval.
- **Stamps by the adapter.** `APPROVAL-REF` and `CORRELATION-ID` are not part of the tool input; the adapter fills
  them after the approval. `PAYUPD` rejects records without an approval reference, and the audit log can be joined
  to the batch file by approval id and correlation id.
- **Human confirmations are part of the target.** The generator marks the append write and `VerifyPayee` as
  `critical` (unknown). carol confirmed them as `write` and `read` and confirmed every inferred sensitive field;
  `VerifyPayee`'s `result` and `checkId` were inferred as bank data and set to `internal` by carol, so the approver
  and the agent see the outcome in clear.
- **Invented IBANs that still look real to the detector.** Country code `XX` never exists, but the check digits are
  valid, so the PII Guard pseudonymises the IBANs in free text as it would real ones. Bank code `TBNK` takes part in
  verification of payee, `NOVP` does not.
- **Name matching in the mock.** Case, accents, punctuation and spaces are ignored; swapped words or up to two typing
  differences are `CLOSE_MATCH` with the name on record; names shorter than four characters are never close.
- **The batch-input file is not committed.** `generated/payroll` points at `mocks/cobol-batch/data/PAYCHG.DAT`, which
  is gitignored; the demo uses its own copy in the demo state directory.

## Built on the template

Since app version 1.0.0 the Payroll app has no server code. `app.json` declares the targets (`payroll`: copybook,
generated reads exposed; `payee-check`: SOAP, nothing exposed), `knownValues: ["payroll"]`, the settings and the four
tools; `src/rules.ts` computes what the spec cannot say declaratively:

| Tool                             | Kind    | Rules                           | Template features used                                                                                                                     |
| -------------------------------- | ------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `payroll_find_employee`          | query   | `findEmployees`, `employeeText` | local read on `payroll-app`, `query` input `sensitivity: personal`, `respond.rule`                                                         |
| `payroll_propose_bank_change`    | propose | `bankChange`                    | `action.kind payroll-bank-change`, `requireValidDryRun`, `agent.lines/view`, `checksDetail: summary`, `dryRun.passed`, `texts.pending`     |
| `payroll_propose_salary_changes` | propose | `salaryChanges`                 | as above with `payroll-salary-changes`, plus `agent.checks` and `agent.withholdApproverCount` from the rule, `max: "$settings.maxChanges"` |
| `payroll_apply_change`           | apply   | none                            | `accepts` both kinds, `done` text with `{$data.recordCount}`, `structured.recordCount`                                                     |

Settings (`app.json`, validated by `settingsSchema` in `src/rules.ts`): `salaryLimitPercent` (10, percent per
employee), `salaryTotalDeltaLimit` (2000 per request), `recentChangeDays` (30) and `maxChanges` (20, at most the
`maxItems` of the change-record operation). The payroll master and batch-input paths come from
`generated/payroll/bridge.config.json`; tests and the demo override `dataFile` and `batchInput.file`, which the
template merges deeply over the generated settings.

### Deviations from the hand-written server

- `salaryPercentLimit: 0.1` became `salaryLimitPercent: 10`, because the tool description shows the number as it
  is (`{$settings.salaryLimitPercent} %`). Texts are unchanged for the default values.
- The token audience of the MCP endpoint is `bridge:payroll-app` (template: `bridge:<app system>`), not
  `bridge:payroll`.
- Template-owned: every agent-facing text passes the caller's PII session once more; `payroll_apply_change` also
  waits for the known-values registration; approvals record `app: { id: "payroll", version: "1.0.0" }` next to the
  evidence kind.
