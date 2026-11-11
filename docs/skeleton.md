# The skeleton

Legacy Bridge is a skeleton: lean packages that turn a legacy interface description into a guarded, audited MCP
server, plus a small set of extension points that apps use to add their own rules. Apps never reach into package
internals. They import package indexes (`@legacy-bridge/<package>`) only, and the runtime wraps every call they make in the
Gatekeeper, the PII Guard and the audit log.

## The core path: two commands

```bash
bridge generate legacy/<file> --system <id>                          # writes generated/<id>/
BRIDGE_PRINCIPAL=alice BRIDGE_GROUPS=<id>-readers bridge serve generated/<id>    # MCP over stdio (or --http)
```

`generate` parses the description (OData `$metadata`, WSDL, `*.rfc.json`, COBOL copybook) into the Bridge IR and writes
`ir.json`, `bridge.config.json`, `policies/<id>.cedar` (starter permits), `README.md` (tools and data categories),
`tests/contract.test.ts` and `mcp.json`. Human-owned files (`bridge.config.json`, `policies/`) are never overwritten.

`serve` loads the target and serves one MCP tool per IR operation. The same wiring is available as `prepareServe(dir,
{ policyFiles, adapter })` from `@legacy-bridge/cli`, and `packages/cli/test/generate-serve.e2e.test.ts` runs both steps
against the in-process SAP mock: the agent sees placeholders for personal fields, an unknown group is denied, a
write waits for a second person, and every call leaves an `intent` and an `outcome` entry with the same
`correlationId` in a chain that verifies.

`docs/auditability.md` maps every audit rule to the test that proves it on every call path
(`packages/cli/test/auditability.test.ts`).

Optional steps between the two commands:

| Command                                                       | Purpose                                                                                                     |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `bridge enrich show generated/<id>`                           | operations and fields that still need a human decision                                                      |
| `bridge enrich apply` / `bridge enrich field … --by <person>` | a person confirms classifications and field sensitivity ("agent proposed X, human set Y")                   |
| `bridge data map [generated/<id> …] [--json]`                 | which tool touches which data category, which fields are sensitive or unconfirmed, who may see clear values |
| `bridge verify`, `bridge anchor`                              | recompute the hash chain, sign the daily anchor                                                             |
| `bridge block <tool>` / `--writes`, `bridge release`          | kill switch for one tool or all writes                                                                      |
| `bridge web [--policies reveal.cedar]`                        | approval screen and auditor view                                                                            |

## Extension points

### 1. Adapter contract (`@legacy-bridge/runtime`, `Adapter`)

A new legacy system type needs three functions and one optional hook:

| Function                  | Purpose                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `describe()`              | parse the description and return Bridge IR                                                                                     |
| `invoke(op, input, ctx)`  | call the legacy system with the adapter's own credentials, return `{ data, documentNumber?, nextCursor? }`                     |
| `dryRun?(op, input, ctx)` | side-effect-free check run (OData function import, BAPI `TESTRUN`), shown on the approval screen                               |
| `knownValues?()`          | personal values per data subject (e.g. names in a master file); the PII Guard pseudonymises them everywhere, also in free text |

Register a factory with `registerAdapter(kind, (ir, config, dir) => adapter)`; `@legacy-bridge/adapters` does this for
`odata`, `soap`, `rfc` and `copybook`. `ctx.approval` is set only for writes whose approval was consumed, so an adapter
that commits (`BAPI_TRANSACTION_COMMIT`) can refuse without it. Adapters never talk to Cedar, the PII Guard or the
Audit log.

**Writes to file-based systems: batch input.** The copybook adapter never writes a master file. With
`adapter.batchInput` (a second copybook with change records, the batch-input file, stamp fields, `maxRecords`) it
adds one `append` write per change layout: `dryRun` encodes and checks every record and returns the decoded preview
for the approver, `invoke` refuses without `ctx.approval`, writes the approval id and correlation id into the record
and appends all records of the call atomically under an exclusive lock; the batch job applies them later. The
document number is `<FILE>-<yyyymmddhhmmss>/<first>-<last>`. First run:
`bridge generate legacy/x.cpy --data-file <master> --batch-input <change.cpy> --batch-file <file> --approval-field
<COBOL name> --correlation-field <COBOL name>`; the append stays `critical` until a person confirms it with
`bridge enrich apply`. Details: `.kiro/specs/copybook-adapter/design.md`.

### 2. Policies (`*.cedar`)

- **Default deny.** Nothing is allowed until a permit says so. Starter permits per system are in
  `generated/<id>/policies/<id>.cedar`; apps add their own files.
- **Base forbids** (`packages/gatekeeper/policies/base.cedar`) always apply and cannot be lifted by a permit:
  `base-critical-needs-other-approver`, `base-write-needs-other-approver`, `base-second-approver-above-threshold`,
  `base-auto-approve-writes-only`, `base-auto-approve-not-above-threshold`, `base-kill-switch-tool`,
  `base-kill-switch-writes`.
- **Actions** (`schema.cedarschema`): `read`, `write`, `critical`, `readSensitive` (receive clear values instead of
  placeholders), `revealSensitive` (reveal one masked value on the approval screen, recorded) and `autoApprove`
  (let a low-risk `write` run without a human). None implies another.
- **Rules for writes without a human (`autoApprove`).** Nothing is auto-approved by default. For a `write` without an
  approval, the Gatekeeper asks Cedar for `autoApprove` on the same tool. If a permit matches, it asks for the write
  again with `context.autoApproved = true`, runs the target's dry run and executes only when the dry run passes. A
  dry run passes only when it reports success (`wouldSucceed: true`, `valid: true` or `ok: true`) and no failure
  (`error`, or `false` in one of those fields); any other result counts as failed. The same check applies to
  `requireValidDryRun` below. A
  target without a dry run is never auto-approved; the write takes the normal approval route. The outcome entry
  records the pseudonymised dry-run result. Never for `critical` operations, never above the four-eyes threshold (`requiresSecondApproval`), never
  while a kill switch is on. The intent entry names the auto-approving policy and records the facts. Apps pass
  business facts in `context.facts`: `amount` (minor units, e.g. cents), `currency`, `counterparty` and `labels`. Compute
  them from target-system data, never from the agent's text. The optional facts need a `has` guard, or the policy
  fails schema validation on load. To exclude a system for good, add a `forbid` for `autoApprove` (the Payroll app
  does this).

```cedar
@id("payroll-clerks-write")
permit (principal in Group::"payroll-clerks", action == Action::"write", resource in System::"payroll");
@id("payroll-approvers-reveal")
permit (principal in Group::"payroll-approvers", action == Action::"revealSensitive", resource in System::"payroll");

// A purchase order below 500.00 EUR from a known supplier runs without a second person.
@id("procurement-auto-approve-small-orders")
permit (
  principal in Group::"procurement-buyers",
  action == Action::"autoApprove",
  resource == Tool::"purchasing/purchasing_create_purchase_order"
)
when {
  context.facts has amount && context.facts.amount < 50000 &&
  context.facts has currency && context.facts.currency == "EUR" &&
  context.facts has counterparty && ["17300001", "17300002"].contains(context.facts.counterparty)
};
```

### 3. Runtime hooks (`@legacy-bridge/runtime`)

`createBridgeServerFactory({ ir, adapter, env, ...hooks })` builds one MCP server per identity:

| Hook                                 | Purpose                                                                                                                                |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `requiresSecondApproval(op, params)` | four-eyes threshold of the app (e.g. price deviation, salary change above a limit)                                                     |
| `evidence(op, params)`               | server-computed data for the approval screen (`evidence.summary`, `evidence.checks`, `evidence.source`); data only, never instructions |
| `facts(op, params)`                  | business facts of a write for `autoApprove` rules (`amount` in minor units, `currency`, `counterparty`, `labels`), from target data    |
| `knownValues`                        | personal values per data subject, in addition to `Adapter.knownValues()`                                                               |
| `maxResults`                         | cap for list results (default 200)                                                                                                     |

Apps that add their own tools (a composite "propose change" tool, for example) run IR operations through
`createOperationRunner({ ir, adapter, env })`. Each call still gets the policy check, the approval, the PII Guard and
both audit entries. A write call can set `requireValidDryRun: true`: then no approval is opened when the dry run
fails, so nobody approves a change that cannot be written (the Payroll app does this for its batch-input records).
A write call can also pass `facts` for `autoApprove` rules; the Procurement app computes the order value from the
info record prices. When a rule matched, the result has `status: 'ok'` and `autoApprovedBy` (the policy ids), and the
adapter receives `autoApproval: { policies }` instead of `approval`.
`BridgeEnvironment.open({ policies, approvalBaseUrl, home? })` wires the audit log,
approvals, kill switch, Cedar engine, Gatekeeper and PII Guard under `BRIDGE_HOME`.

### 4. PII Guard (`@legacy-bridge/pii-guard`)

Personal data reaches the model only as session-bound placeholders like `[[IBAN_20c2]]` (pseudonymisation, not
anonymisation). The guard replaces values of `personal`/`secret` IR fields, registered known values and detector hits
(IBAN, e-mail, phone, card, ids, birth dates). Placeholders sent back by the agent are resolved inside the Gatekeeper
only after the approval was consumed. A foreign or unknown placeholder blocks the call. The mapping is encrypted in
the PII vault per data subject; `PiiGuard.shred(subject)` erases it and the chain stays verifiable.

Extension points: `Adapter.knownValues()` / `ServerOptions.knownValues` (`KnownValueSet { subject, values }`),
`PiiGuard({ detectors: { idPatterns } })` for local identifier formats, Cedar `readSensitive` for clear values.
The approach is inspired by [watt-mind/pii-guard](https://github.com/watt-mind/pii-guard).

### 5. Data understanding (`@legacy-bridge/ir`, `@legacy-bridge/generator`)

Every field carries a `category` (e.g. `person-name`, `bank-account`, `compensation`), a `sensitivity`, a
`confidence` and a `sensitivitySource` (`inferred`, `declared`, `confirmed`). `effectiveSensitivity(field)` never
weakens a stored value and treats low-confidence inferred fields as at least `personal` until a person confirms them
with `bridge enrich field`. `buildDataMap(irs, { probe })` (CLI `bridge data map`) shows the result per tool.

### 6. UI (`@legacy-bridge/web`)

`createApprovalApp({ env, sources?, revealRateLimit? })` serves the approval screen and the auditor view:

- `evidence.summary = { position: [{ label, value }], oldValue?, fields: [{ field, label, unit?, correctable?, kind? }],
comparison?: { label, field, reference?, threshold?, per? } }` renders a write as one row: position, old/new (the
  first field), the comparison, one column per further field, source and checks. Every label comes from the app.
  Fields with `correctable: true` get a correction input (`kind` `number`, `date` or `text`); a correction is recorded
  as "agent proposed X, human set Y". The comparison is `params[field] / params[per] / reference - 1`; a
  single-approver correction above `threshold` is refused.
- `evidence.summary = { title?, rows: [{ position, oldValue?, newValue, change?, status? }], total? }` renders a
  batch as one row per position. Values are text; placeholders in them are masked and
  revealable; nothing in it can be corrected on the screen.
- `evidence.source = { kind, id, title?, from?, receivedAt?, sha256? }` names the document behind a case; a
  `SourceResolver` (`approval => SourceDocument | undefined`) lets the auditor view show the app's stored document as
  untrusted data. Source text never comes from the audit log.
- Sensitive values are masked; reveals need `revealSensitive` and are recorded.
- `console: { root, adapterOverrides?, hosts? }` adds the console (`/projects`) and hosted endpoints (`/mcp/<id>`)
  through `HostRegistry` and `prepareTarget` from `@legacy-bridge/runtime` ([docs/hosted-console.md](hosted-console.md)).

## A new app from a spec

An app is one declarative file (`app.json`: targets, policies, settings, profile and tools as steps, conditions and
actions) plus a small rules module (`src/rules.ts`). Describe the app with the spec template
[.kiro/specs/app-template/requirements.md](../.kiro/specs/app-template/requirements.md) (example:
[app.json](../.kiro/specs/app-template/app.json)), then create it:

```sh
bridge new app <name> --spec <app.json> [--profile read-only|read-write]   # without --spec: start from the example
bridge new app --check <name>    # exit 0 when the template-owned files match, 1 naming each file that differs
bridge new app --update <name>   # re-render the template-owned files, add missing starter files
```

Run `pnpm install` afterwards to link the workspace packages. The command refuses invalid names, existing folders and
a spec whose `app.id` differs from `<name>`; exit code 2 means a usage error. `--profile read-only` writes that
profile into `app.json` and leaves out `propose` and `apply` tools.

```text
apps/<name>/
  app.json                the app spec (yours), validated by AppSpecSchema of @legacy-bridge/runtime
  policies/<name>.cedar   comments only: default deny until you add permits (yours)
  src/rules.ts            defineRules({...}): one stub per rule the spec names, each refuses until implemented (yours)
  package.json            @legacy-bridge/<name>, depends on @legacy-bridge/runtime and @legacy-bridge/adapters (yours)
  README.md               (yours)
  test/app.test.ts        the spec loads, default deny (yours)
  src/index.ts            template-owned: createApp(options) = createAppFromSpec(app.json, rules)
  test/package.test.ts    template-owned: checkAppBoundary(appDir, { indexSha256 }) must report nothing
```

The architecture test `checkAppBoundary` (from `@legacy-bridge/runtime`) fails when the app imports a deep path or
leaves its folder, uses the MCP SDK v1, pins a skeleton package to anything but `workspace:*`, or when a file under
`src/` registers tools by hand, builds an MCP server, calls the Gatekeeper or an adapter directly or constructs an
adapter, and when `src/index.ts` differs from the rendered file. The render functions (`renderTemplateFiles`,
`renderStarterFiles`) are exported by `@legacy-bridge/cli` and deterministic.

## The two apps

| App                | Systems                                                                                                                | Extension points used                                                                                                                                                                                                                                      |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/procurement` | SAP mock OData (price validities, scales) and RFC (purchase order BAPI with `TESTRUN`, then `BAPI_TRANSACTION_COMMIT`) | own tools via `createOperationRunner` on two targets, `requiresSecondApproval` (price deviation), `evidence.summary`, `evidence.checks`, dry run (`TESTRUN`), `facts` + `autoApprove` (small orders)                                                       |
| `apps/payroll`     | COBOL copybook payroll master (changes as fixed-length batch-input records), SOAP verification of payee                | own tools via `createOperationRunner` on two targets, adapter `knownValues` (employee names, account holders), `revealSensitive`, `requiresSecondApproval` (payee check, salary limits), `evidence.summary.rows`, `evidence.checks`, dry run (batch input) |

Both apps are built on this skeleton and only on its public package APIs. The Procurement app does direct MCP
purchasing over OData and RFC ([apps/procurement](../apps/procurement/README.md)); the Payroll app changes bank
details and salaries in a COBOL payroll master over batch-input records, checks new IBANs with a SOAP verification
of payee and shows the agent only placeholders ([apps/payroll](../apps/payroll/README.md)). Both hide the raw
write tools of their targets and expose proposal and apply tools instead. The packages contain no app-specific code
or wording.
