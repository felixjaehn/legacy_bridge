# The Procurement app and the Payroll app

Legacy Bridge ships two example apps. Both are built on the same base and use only its public package APIs:

- The **Procurement app** (`apps/procurement`) lets an agent compare prices and prepare purchase orders and new
  price validities in a mock for SAP systems.
- The **Payroll app** (`apps/payroll`) lets an agent prepare bank detail changes and salary changes for a COBOL
  payroll master file.

Both apps run on test data only. Every supplier, material, price, employee, salary, IBAN and bank is invented. The
Procurement app works with a mock for SAP systems and is not affiliated with SAP SE.

Both apps are built on exactly the same template and nothing else: each is an `app.json` (targets, settings,
policies and tools as steps, conditions and actions), a rules module `src/rules.ts` for the computations, Cedar
policies and two files the template renders. [Build your own app](#build-your-own-app) shows how to make a third one.

This guide explains the apps in business terms. The technical reference (tool parameters, ports, configuration
keys) is in [apps/procurement/README.md](../apps/procurement/README.md) and
[apps/payroll/README.md](../apps/payroll/README.md).

## What is the same in both apps

These rules come from the Legacy Bridge base. Neither app had to build them.

- **Reads run on their own.** The agent may look things up (prices, purchase orders, employees) without asking
  anyone, as long as a policy allows the user to read that system.
- **Writes wait for a different person.** Anything that changes data in the legacy system stops and waits on the
  approval screen. The person who approves must be someone other than the person who asked. The only exception is
  a write that an explicit rule allows to run automatically (see [Rules you can change](#rules-you-can-change)).
- **Everything else is refused.** If no policy allows an action, the Gatekeeper refuses it (default deny).
- **Personal data stays hidden from the agent.** Names, IBANs, salaries and user ids reach the agent only as
  placeholders such as `[[IBAN_20c2]]`. The PII Guard swaps the real value back in right before an approved write.
  This is pseudonymisation, not anonymisation.
- **Every call is on the record.** The audit log writes one entry before each call (what was asked, which policy
  decided) and one after it (result, document number). The entries form a hash chain, so later changes to the file
  are detected by `bridge verify`.
- **Kill switch.** `bridge block <tool>` stops one tool at once. A global switch stops all writes while reads keep
  working. While a kill switch is on, nothing is approved automatically.

## Procurement app

### The business problem

A buyer wants to know which purchasing organization and plant has the best price for a material, including quantity
scales. The buyer also wants to maintain a new price and order material without typing everything into the SAP
system by hand. A second person must still check every change that costs money, except for small routine orders.

### The flow

1. The buyer asks the agent, for example: "Compare the prices of RM-1000 across all plants for 1000 pieces."
2. The agent calls `procurement_compare_prices`. It shows the price in force today per purchasing organization and
   plant, the scale lines, and the price for the requested quantity. The cheapest price per currency is marked.
3. To order, the agent calls `procurement_propose_purchase_order` with supplier, purchasing organization and items.
   The app prices every item from the info record and its scale. The agent cannot set the price.
4. The app runs the SAP test run (`BAPI_PO_CREATE1` with `TESTRUN`). Nothing is created yet.
5. If the order is small and from a known supplier, it is created and committed at once (see the table below).
   Otherwise an approval request opens.
6. The approver opens the approval screen, checks the order and approves or rejects it.
7. After approval the agent calls `procurement_commit_purchase_order`. The app creates the purchase order and sends
   `BAPI_TRANSACTION_COMMIT`. The purchase order number goes into the audit log.
8. A new price works the same way: `procurement_propose_validity` checks it and opens an approval, and
   `procurement_apply_validity` posts it after approval. The old validity is ended the day before the new one starts,
   so the price history stays intact.

### Who decides

| Case                                                                                                                                                                      | Decision                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Comparing prices, reading info records and purchase orders                                                                                                                | Runs alone                      |
| Purchase order below 500.00 EUR from supplier `17300001` or `17300002`, test run passed                                                                                   | Runs alone (automatic approval) |
| Any other purchase order (500.00 EUR or more, another supplier, another currency)                                                                                         | Needs one approver              |
| New price validity with a price per unit within 10 % of the current price                                                                                                 | Needs one approver              |
| New price validity with a price per unit more than 10 % above or below the current price                                                                                  | Needs two different approvers   |
| Valid-from date in the past, other currency than the existing price, org/plant not maintained for the info record, unknown info record, more than two decimals            | Refused before any approval     |
| Plant of another purchasing organization, no info record of the supplier for the material, no price valid today, delivery date in the past, items in different currencies | Refused before any approval     |
| Test run fails (for example a quantity below the minimum order quantity)                                                                                                  | Not committed, even if approved |
| User not in the group `procurement-buyers` (members of `procurement-readers` may only read)                                                                               | Writes refused                  |

A price validity is never approved automatically. The approver is always a person other than the buyer.

### What the approver sees

- The concrete values: supplier, purchasing organization, plant, material, quantity, delivery date.
- The price per item with the scale line that was used, and the total order value.
- The result of the test run, with the messages from the SAP mock.
- For a new price: the change per unit against the current price as a traffic light, and scale lines that the new
  validity would drop.
- Item short texts that the agent wrote. They are shown as data, never as instructions.

### What is recorded

For every call the audit log holds who asked, on whose behalf, which tool, the parameters, the policy decision and
the result. For an approved write it adds who approved and when, and the test run result. For an automatic approval
the intent entry names the policy `procurement-auto-approve-small-orders`, and the outcome entry holds the test run
result that let the order run. The purchase order number goes into the
outcome entry, so an auditor can trace a document in the SAP system back to the agent request.

## Payroll app

### The business problem

Payroll clerks change bank details and salaries. A wrong IBAN sends a salary to the wrong person, and a wrong salary
costs money every month. These changes must always be checked by a second person, and the agent must never see the
real names, IBANs or salaries.

### The flow

1. The clerk asks the agent, for example: "Jane Example has a new account: IBAN XX41TBNK000020000001, BIC
   TBNKXXP1XXX, from 2026-12-01."
2. The agent calls `payroll_find_employee`. It gets the employee back with placeholders instead of the name, IBAN
   and salary.
3. The agent calls `payroll_propose_bank_change`. The app checks the IBAN format and check digits, asks the payee's
   bank whether the account belongs to the holder (verification of payee over SOAP), and does a dry run of the
   change record.
4. For salaries the agent calls `payroll_propose_salary_changes` with up to 20 employees, one effective date and one
   reason. The new salary is given as an amount or a percent. The whole request opens one approval.
5. The approver opens the approval screen, checks every row and approves or rejects. If the request needs two
   approvers, a second, different person confirms.
6. After approval the agent calls `payroll_apply_change`. The app appends the change records to the batch-input file
   of the payroll master. The document number (`PAYCHG-<timestamp>/<first>-<last>`) goes into the audit log.

### Who decides

| Case                                                                                                                                     | Decision                      |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| Finding and reading employees (pseudonymised)                                                                                            | Runs alone                    |
| Any bank or salary change                                                                                                                | Never runs alone              |
| Bank change with verification of payee `MATCH`, holder is the employee or the holder on record                                           | Needs one approver            |
| Salary change of at most 10 % per employee and at most 2000.00 total monthly change for the request                                      | Needs one approver            |
| Verification of payee `CLOSE_MATCH` (the bank knows a similar name) or `NOT_POSSIBLE` (the bank does not take part)                      | Needs two different approvers |
| Account holder is neither the employee nor the holder on record (even with `MATCH`)                                                      | Needs two different approvers |
| Master record changed in the last 30 days                                                                                                | Needs two different approvers |
| Salary change above 10 % for one employee, or total monthly change above 2000.00 for the request                                         | Needs two different approvers |
| Verification of payee `NO_MATCH` (the bank says the holder does not own the IBAN)                                                        | Refused before any approval   |
| Malformed IBAN or BIC, IBAN already on record, employee who left, effective date in the past, dry run fails                              | Refused before any approval   |
| Same employee twice, both or neither of amount and percent, unchanged salary by percent, salary outside the field size, mixed currencies | Refused before any approval   |

### What the approver sees

- One row per employee with old and new values masked. An approver may reveal a single value. Each reveal is rate
  limited and recorded, whether it is allowed or refused.
- The verification of payee result as a traffic light. For `CLOSE_MATCH` the name the bank has on record is shown as
  a placeholder.
- Amber warnings for an unexpected account holder, employees on leave and a new salary equal to the current one.
- The effective date and the dry run of the change records.

### What is recorded

The audit log holds the same fields as in the Procurement app, but parameters and results contain only placeholders
or keyed fingerprints, never clear names, IBANs or salaries. The clear values are stored encrypted next to the chain,
one key per employee. Destroying that key erases the data (crypto-shredding) and the chain stays verifiable. Every
reveal is an event of its own (`pii-revealed` or `pii-reveal-denied`).

## Rules you can change

Rules are Cedar policies in plain text files. Each app has one file: `apps/procurement/policies/procurement.cedar`
and `apps/payroll/policies/payroll.cedar`. The base rules in `packages/gatekeeper/policies/base.cedar` always apply
on top.

### Small purchase orders run automatically

```cedar
@id("procurement-auto-approve-small-orders")
permit (
  principal in Group::"procurement-buyers",
  action == Action::"autoApprove",
  resource == Tool::"purchasing/purchasing_create_purchase_order"
)
when {
  context.facts has amount &&
  context.facts.amount < 50000 &&
  context.facts has currency &&
  context.facts.currency == "EUR" &&
  context.facts has counterparty &&
  ["17300001", "17300002"].contains(context.facts.counterparty)
};
```

Line by line:

- `@id(...)` is the name of the rule. The audit log records this name for every order it approved.
- `permit` means the rule allows something.
- `principal in Group::"procurement-buyers"`: only for users in the buyers group.
- `action == Action::"autoApprove"`: what is allowed is skipping the second person.
- `resource == Tool::"purchasing/purchasing_create_purchase_order"`: only for purchase orders, not for price
  validities.
- `context.facts.amount < 50000`: the order value is below 50000 cents, which is 500.00 EUR.
- `context.facts.currency == "EUR"`: the order is in euros.
- `["17300001", "17300002"].contains(context.facts.counterparty)`: the supplier is one of these two.
- `has ...`: the rule only applies when the fact is present. A missing fact means no automatic approval.

The facts come from the app, priced from the info records in the SAP mock. The agent cannot set them. Even when this
rule matches, the base rules still block automatic approval for critical operations, above the four-eyes threshold
and while a kill switch is on. The bridge also runs the test run first and stops the order unless the test run clearly
reports success. An
operation that offers no test run is never approved automatically: it waits for a person.

To change the limit, edit `50000`. To add a supplier, add its number to the list. To send every purchase order to a
person again, delete the rule.

### Payroll never runs automatically

```cedar
@id("payroll-never-auto-approve")
forbid (
  principal,
  action == Action::"autoApprove",
  resource in System::"payroll"
);
```

Line by line:

- `forbid` means the rule refuses something. In Cedar a refusal always wins over a permission.
- `principal` with no condition: for every user.
- `action == Action::"autoApprove"`: skipping the second person is refused.
- `resource in System::"payroll"`: for every tool of the payroll system.

So even if someone adds an `autoApprove` permit for payroll in another file, bank and salary changes still wait for
a person.

### Who may do what

The other rules in the two files list which group may read which system and request which write. For example,
`payroll-clerks` may read `payroll` and `payee-check` and request `payroll/payroll_append_pay_changes`. Approvers
(role `approver` or group `payroll-approvers`) may reveal masked values (`revealSensitive`). Nobody has
`readSensitive`, so the agent never gets clear values.

### Thresholds

Limits that decide between one and two approvers are settings, not code: `settings` in `apps/procurement/app.json`
and `settings` in `apps/payroll/app.json`:

| App         | Setting                 | Value | Meaning                                                               |
| ----------- | ----------------------- | ----- | --------------------------------------------------------------------- |
| Procurement | `deviationThreshold`    | 0.1   | A new price more than 10 % from the current price needs two approvers |
| Procurement | `maxOrderItems`         | 20    | Most items in one purchase order                                      |
| Payroll     | `salaryLimitPercent`    | 10    | A salary change above 10 % for one employee needs two approvers       |
| Payroll     | `salaryTotalDeltaLimit` | 2000  | A total monthly change above 2000.00 needs two approvers              |
| Payroll     | `recentChangeDays`      | 30    | A master record changed within 30 days needs two approvers            |

## Base vs custom work

### Procurement app

| From the interface description (generated)                                                                    | Written by hand for the app                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `generated/inforecord` from the OData `$metadata`: reads of info records, validities, scales, the price check | Policies in `procurement.cedar`, including the automatic approval rule                                                                                                                                                   |
| `generated/purchasing` from the RFC/BAPI signatures: purchase order create, read, commit                      | Pricing from validity and scale, checks for org/plant, supplier, dates and currencies                                                                                                                                    |
| Gatekeeper, audit log, PII Guard, approval screen (base)                                                      | Combined tools: `procurement_compare_prices`, `procurement_propose_validity`, `procurement_apply_validity`, `procurement_propose_purchase_order`, `procurement_commit_purchase_order`, `procurement_read_purchase_order` |
|                                                                                                               | Facts for the automatic approval rule (order value, currency, supplier)                                                                                                                                                  |
|                                                                                                               | (tools declared in `apps/procurement/app.json`; the computations behind them in `apps/procurement/src/rules.ts`, `pricing.ts` and `checks.ts`)                                                                           |

### Payroll app

| From the interface description (generated)                                                                              | Written by hand for the app                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `generated/payroll` from the COBOL copybooks: `payroll_list_employees`, `payroll_get_employee`, the change record write | Policies in `payroll.cedar`, including the rule that forbids automatic approval                                                  |
| `generated/payee-check` from the SOAP WSDL: verification of payee                                                       | Checks: IBAN check digits, verification of payee outcomes, salary limits, recent master changes                                  |
| Gatekeeper, audit log, PII Guard, approval screen (base)                                                                | Combined tools: `payroll_find_employee`, `payroll_propose_bank_change`, `payroll_propose_salary_changes`, `payroll_apply_change` |
|                                                                                                                         | (declared in `apps/payroll/app.json`; the computations behind them in `apps/payroll/src/rules.ts`)                               |

## Build your own app

A third app needs no change to the template. It follows the same steps as the two example apps. The template lives
in `packages/`; the app gets its own folder `apps/<name>/`. Every command below was run once on this repository; the
outcome is shown next to it.

1. **Generate the targets.** Each legacy system the app talks to is a generated server:
   `pnpm bridge generate legacy/<file> --system <id>` writes `generated/<id>/` (see the
   [README quickstart](../README.md#five-minute-quick-start)).
2. **Write the spec.** Copy [.kiro/specs/app-template/requirements.md](../.kiro/specs/app-template/requirements.md) to
   `.kiro/specs/<name>/requirements.md` and answer its ten sections (purpose, users and groups, targets, tools,
   approval rules, auto-approval facts, personal data, profile, settings, demo data). Then write
   `.kiro/specs/<name>/app.json`; [the example app.json](../.kiro/specs/app-template/app.json) (the Parcel desk on
   `generated/parcel-tracking`) shows every tool kind. The format is in [docs/skeleton.md](skeleton.md#7-app-kit-legacy-bridgeruntime-packagesruntimesrcapp).
3. **Create the app.**

   ```sh
   pnpm bridge new app <name> --spec .kiro/specs/<name>/app.json
   ```

   Outcome: `✔ apps/<name>: app.json, package.json, README.md, src/rules.ts, test/app.test.ts, policies/<name>.cedar,
src/index.ts, src/main.ts, test/package.test.ts` and exit code 0. The spec's `app.id` must equal `<name>`, otherwise the command
   refuses with exit code 1 and says which name the spec describes. Without `--spec` the command starts from the
   example. Add `--profile read-only` for an app that must never write: the command reports the left-out write tools
   (`read-only profile: left out the write tools …`) and the template adds a Cedar forbid that no permit or approval
   can lift. Then run `pnpm install` once to link the workspace packages.

4. **Write the rules.** `src/rules.ts` has one stub per rule the spec names; each refuses with
   `Rule <name> is not implemented yet.` until you implement it. A rule gets reads through the Gatekeeper, the
   settings, today's date and placeholder helpers, and never an adapter, the audit log or Cedar.
5. **Add permits.** `policies/<name>.cedar` starts with comments only, so everything is refused (default deny). Add
   a `read` permit on the app system for every role that uses the app's tools, `read` permits on the targets and
   `write` permits for the writes your proposals open. Approvals by a second person and the base forbids apply
   anyway.
6. **Test.** `pnpm vitest run apps/<name>` runs the starter test (the spec loads, default deny) and the
   template-owned architecture test. Outcome in a scratch copy: 2 test files, 3 tests passed. Add end-to-end tests
   against the mock like `apps/procurement/test/procurement.test.ts`.
7. **Check that the template-owned files are unchanged.**

   ```sh
   pnpm bridge new app --check <name>
   ```

   Outcome: `✔ apps/<name>: template-owned files match app.json (src/index.ts, src/main.ts, test/package.test.ts)`, exit code 0.
   After an edit of `src/index.ts`: exit code 1 with
   `src/index.ts: move your change into app.json or src/rules.ts, then run bridge new app --update <name>`.
   `pnpm bridge new app --update <name>` re-renders both files (exit code 0) and adds missing starter files; it never
   overwrites your files. CI runs `--check` for both example apps.

`pnpm bridge new app --help` lists every option and the exit codes (0 done, 1 refused or files differ, 2 usage error,
for example `--profile nope`).

## Try it

```sh
pnpm demo:procurement
pnpm demo:payroll
```

Each command starts the mock legacy system, the approval screen and the app's MCP server on your machine. It prints a
bearer token for `alice` and example prompts. Put the MCP URL and `Authorization: Bearer <token>` into your MCP client.

Sign-in users on the approval screen (all invented):

| User    | Role                                    |
| ------- | --------------------------------------- |
| `alice` | Requester; the agent acts on her behalf |
| `bob`   | Approver                                |
| `carol` | Second approver                         |
| `erin`  | Internal audit, read-only, at `/audit`  |

To see both approval paths in the Procurement app, order 1000 PC of RM-1000 from supplier 17300001 (115.00 EUR,
committed automatically), then 5000 PC (575.00 EUR, waits for bob). In the Payroll app, change Jane Example's bank
details, approve as bob, and open the auditor view as erin.
