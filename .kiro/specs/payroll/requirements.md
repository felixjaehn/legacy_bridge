# Requirements: Payroll app

## Introduction

The Payroll app is the second Skeleton Crew application. A payroll clerk asks an agent in any MCP client to change
an employee's bank details or to raise the salaries of several employees. The payroll master is a fixed-length COBOL
file (`legacy/payroll.cpy`); changes are never written into it directly but appended as change records to a
batch-input file (`legacy/payroll-change.cpy`) that the nightly batch `PAYUPD` applies. Before a new IBAN is used, a
SOAP verification-of-payee service (`legacy/payee-check.wsdl`) checks the account holder name. Names, IBANs and
salaries reach the model only as PII Guard placeholders, and every change waits for a different person. All data is
invented. The app uses only the public APIs of the Legacy Bridge packages; nothing payroll-specific goes into
`packages/`.

## Requirement 1 – Legacy descriptions and mocks

1. `legacy/payroll.cpy` SHALL describe the employee master (employee id, name, cost center, pay grade, monthly salary
   `S9(7)V99 COMP-3`, currency, account holder, IBAN, BIC, status with 88-levels, last change date) and
   `legacy/payroll-change.cpy` the change record (record type `B` bank change / `S` salary change as 88-levels,
   employee id, effective date, new IBAN/BIC/holder or new salary and currency, reason code with 88-levels,
   approval reference, correlation id). Field names SHALL let the generator infer `person-name`, `bank-account`
   and `compensation`.
2. `mocks/cobol-batch` SHALL contain eight invented employees, `data/PAYMAST.DAT` built by the TypeScript codec,
   copies of both copybooks and `cobol/PAYUPD.cbl` (written, not run); `write-sample.ts --check` and a test SHALL
   fail on drift. IBANs SHALL use the non-existent country code `XX` with valid mod-97 check digits, so the PII
   Guard's IBAN detector finds them.
3. `mocks/payee-check` SHALL answer `VerifyPayee(iban, accountHolderName)` over SOAP 1.1 with `MATCH`,
   `CLOSE_MATCH` (with `suggestedName`), `NO_MATCH` or `NOT_POSSIBLE` (bank does not take part), and SHALL answer
   malformed IBANs with a plain-English SOAP fault that does not quote the value.
4. `generated/payroll` and `generated/payee-check` SHALL be produced by `bridge generate`; the batch-input write
   SHALL stay `critical` until a person confirmed it as `write`, and `VerifyPayee` (unknown verb) until a person
   confirmed it as `read`. `bridge data map` SHALL list the bank, name and salary fields as sensitive.

## Requirement 2 – Batch input in the skeleton (generic)

1. THE copybook adapter SHALL support change records from a second copybook as approved writes, generically
   (copybook-adapter Requirement 5): dry run with decoded preview, append only with a consumed approval, stamp
   fields filled by the adapter, atomic append under an exclusive lock, document number with the record range.
2. `packages/` SHALL contain no payroll wording.

## Requirement 3 – Bank change with verification of payee

1. WHEN the agent calls `payroll_propose_bank_change` THE app SHALL call `VerifyPayee` through the runner (audited),
   then dry-run the change record and create one pending approval with the result as a check.
2. `MATCH` SHALL need one approver; `CLOSE_MATCH` and `NOT_POSSIBLE` SHALL need a second approver and show an amber
   check; `NO_MATCH` SHALL be refused with a plain-English message and recorded, without an approval.
3. A change for an IBAN that was changed within the configured number of days SHALL show an amber check.
4. IF the account holder of the new IBAN is neither the employee nor the holder on record THEN the approval SHALL
   need a second approver and show an amber "Account holder" check, even when verification of payee answers `MATCH`.
5. IF the dry run of the change record fails THEN no approval SHALL be opened; the agent SHALL get the plain-English
   problem and the failure SHALL be recorded.

## Requirement 4 – Salary changes

1. `payroll_propose_salary_changes` SHALL take several employees (new salary or percent), an effective date and a
   reason code and SHALL create ONE approval for the whole batch with one summary row per employee.
2. IF one change exceeds the percent limit or the total monthly delta exceeds the amount limit (both in
   `bridge.config.json`) THEN the approval SHALL need a second approver.
3. WHEN a request gives a new salary as an amount THE agent SHALL get no limit verdict, no approver count and no
   placeholder of the new amount (each would reveal something about the current salary); the approver SHALL see them,
   including an amber check for an amount equal to the current salary.

## Requirement 5 – Execution, privacy and audit

1. `payroll_apply_change` SHALL execute only the approved parameters, only after approval by a person other than the
   principal, and SHALL return the batch document number; nothing SHALL be in the batch file before.
2. Names, IBANs and salaries from the master SHALL reach agent-visible results and the audit log chain only as
   placeholders or keyed fingerprints; master names and account holders SHALL be known values for free text.
3. Reveals on the approval screen SHALL need `revealSensitive` and SHALL be recorded before the value is sent.

## Requirement 6 – Demo

1. `pnpm demo:payroll` SHALL start the Payee Check mock, the approval screen with the auditor view and the Payroll
   MCP server on configurable ports (0 = free port), with the batch-input file in the demo's state directory, and
   SHALL print the URLs and English example prompts.
