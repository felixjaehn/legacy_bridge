# The skeleton

Necro-Bridge is a skeleton: lean packages that turn a legacy interface description into a guarded, audited MCP
server, plus a small set of extension points that apps use to add their own rules. Apps never reach into package
internals. They import package indexes (`@necro/<package>`) only, and the runtime wraps every call they make in the
Gatekeeper, the PII Guard and the Book of the Dead.

## The core path: two commands

```bash
necro summon legacy/<file> --system <id>                          # writes generated/<id>/
NECRO_PRINCIPAL=alice NECRO_GROUPS=<id>-readers necro haunt generated/<id>    # MCP over stdio (or --http)
```

`summon` parses the description (OData `$metadata`, WSDL, `*.rfc.json`, COBOL copybook) into the Necro-IR and writes
`ir.json`, `necro.config.json`, `policies/<id>.cedar` (starter permits), `README.md` (tools and data categories),
`tests/contract.test.ts` and `mcp.json`. Human-owned files (`necro.config.json`, `policies/`) are never overwritten.

`haunt` loads the target and serves one MCP tool per IR operation. The same wiring is available as `prepareHaunt(dir,
{ policyFiles, adapter })` from `@necro/cli`, and `packages/cli/test/summon-haunt.e2e.test.ts` runs both steps
against the in-process Ghost SAP mock: the agent sees placeholders for personal fields, an unknown group is denied, a
write waits for a second person, and every call leaves an `intent` and an `outcome` entry with the same
`correlationId` in a chain that verifies.

`docs/auditability.md` maps every audit rule to the test that proves it on every call path
(`packages/cli/test/auditability.test.ts`).

Optional steps between the two commands:

| Command                                                     | Purpose                                                                                                     |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `necro enrich show generated/<id>`                          | operations and fields that still need a human decision                                                      |
| `necro enrich apply` / `necro enrich field … --by <person>` | a person confirms classifications and field sensitivity ("agent proposed X, human set Y")                   |
| `necro data map [generated/<id> …] [--json]`                | which tool touches which data category, which fields are sensitive or unconfirmed, who may see clear values |
| `necro verify`, `necro anchor`                              | recompute the hash chain, sign the daily anchor                                                             |
| `necro exorcise <tool>` / `--writes`, `necro release`       | kill switch for one tool or all writes                                                                      |
| `necro web [--policies reveal.cedar]`                       | approval screen and auditor view                                                                            |

## Extension points

### 1. Adapter contract (`@necro/runtime`, `Adapter`)

A new legacy system type needs three functions and one optional hook:

| Function                  | Purpose                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `describe()`              | parse the description and return Necro-IR                                                                                      |
| `invoke(op, input, ctx)`  | call the legacy system with the adapter's own credentials, return `{ data, documentNumber?, nextCursor? }`                     |
| `dryRun?(op, input, ctx)` | side-effect-free check run (OData function import, BAPI `TESTRUN`), shown on the approval screen                               |
| `knownValues?()`          | personal values per data subject (e.g. names in a master file); the PII Guard pseudonymises them everywhere, also in free text |

Register a factory with `registerAdapter(kind, (ir, config, dir) => adapter)`; `@necro/adapters` does this for
`odata`, `soap`, `rfc` and `copybook`. `ctx.approval` is set only for writes whose approval was consumed, so an adapter
that commits (`BAPI_TRANSACTION_COMMIT`) can refuse without it. Adapters never talk to Cedar, the PII Guard or the
Book of the Dead.

### 2. Policies (`*.cedar`)

- **Default deny.** Nothing is allowed until a permit says so. Starter permits per system are in
  `generated/<id>/policies/<id>.cedar`; apps add their own files.
- **Base forbids** (`packages/gatekeeper/policies/base.cedar`) always apply and cannot be lifted by a permit:
  `base-write-needs-other-approver`, `base-second-approver-above-threshold`, `base-kill-switch-tool`,
  `base-kill-switch-writes`.
- **Actions** (`schema.cedarschema`): `read`, `write`, `critical`, `readSensitive` (receive clear values instead of
  placeholders) and `revealSensitive` (reveal one masked value on the approval screen, recorded). Neither implies
  the other.

```cedar
@id("payroll-clerks-write")
permit (principal in Group::"payroll-clerks", action == Action::"write", resource in System::"payroll");
@id("payroll-approvers-reveal")
permit (principal in Group::"payroll-approvers", action == Action::"revealSensitive", resource in System::"payroll");
```

### 3. Runtime hooks (`@necro/runtime`)

`createNecroServerFactory({ ir, adapter, env, ...hooks })` builds one MCP server per identity:

| Hook                                 | Purpose                                                                                                                                |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `requiresSecondApproval(op, params)` | four-eyes threshold of the app (e.g. price deviation, salary change above a limit)                                                     |
| `evidence(op, params)`               | server-computed data for the approval screen (`evidence.summary`, `evidence.checks`, `evidence.source`); data only, never instructions |
| `knownValues`                        | personal values per data subject, in addition to `Adapter.knownValues()`                                                               |
| `maxResults`                         | cap for list results (default 200)                                                                                                     |

Apps that add their own tools (a composite "propose change" tool, for example) run IR operations through
`createOperationRunner({ ir, adapter, env })`. Each call still gets the policy check, the approval, the PII Guard and
both audit entries. `NecroEnvironment.open({ policies, approvalBaseUrl, home? })` wires the Book of the Dead,
approvals, kill switch, Cedar engine, Gatekeeper and PII Guard under `NECRO_HOME`.

### 4. PII Guard (`@necro/pii-guard`)

Personal data reaches the model only as session-bound placeholders like `[[IBAN_20c2]]` (pseudonymisation, not
anonymisation). The guard replaces values of `personal`/`secret` IR fields, registered known values and detector hits
(IBAN, e-mail, phone, card, ids, birth dates). Placeholders sent back by the agent are resolved inside the Gatekeeper
only after the approval was consumed. A foreign or unknown placeholder blocks the call. The mapping is encrypted in
the PII vault per data subject; `PiiGuard.shred(subject)` erases it and the chain stays verifiable.

Extension points: `Adapter.knownValues()` / `ServerOptions.knownValues` (`KnownValueSet { subject, values }`),
`PiiGuard({ detectors: { idPatterns } })` for local identifier formats, Cedar `readSensitive` for clear values.
The approach is inspired by [watt-mind/pii-guard](https://github.com/watt-mind/pii-guard).

### 5. Data understanding (`@necro/ir`, `@necro/generator`)

Every field carries a `category` (e.g. `person-name`, `bank-account`, `compensation`), a `sensitivity`, a
`confidence` and a `sensitivitySource` (`inferred`, `declared`, `confirmed`). `effectiveSensitivity(field)` never
weakens a stored value and treats low-confidence inferred fields as at least `personal` until a person confirms them
with `necro enrich field`. `buildDataMap(irs, { probe })` (CLI `necro data map`) shows the result per tool.

### 6. UI (`@necro/web`)

`createApprovalApp({ env, sources?, revealRateLimit? })` serves the approval screen and the auditor view:

- `evidence.summary` renders a write as one row (position, old/new, deviation, valid from, source, checks).
- `evidence.source = { kind, id, title?, from?, receivedAt?, sha256? }` names the document behind a case; a
  `SourceResolver` (`approval => SourceDocument | undefined`) lets the auditor view show the app's stored document as
  untrusted data. Source text never comes from the Book of the Dead.
- Sensitive values are masked; reveals need `revealSensitive` and are recorded.
- `console: { root, adapterOverrides?, hosts? }` adds the console (`/projects`) and hosted endpoints (`/mcp/<id>`)
  through `HostRegistry` and `prepareTarget` from `@necro/runtime` ([docs/hosted-console.md](hosted-console.md)).

## A minimal app

`necro new app <name>` writes this template to `apps/<name>/` (run `pnpm install` afterwards to link the workspace
packages). It refuses invalid names and existing folders.

```text
apps/<name>/
  package.json            @necro/<name>, depends on @necro/runtime and @necro/adapters
  README.md
  policies/<name>.cedar   comments only: default deny until you add permits
  src/index.ts            createApp(generatedDir, { home?, hooks? }) using public APIs only
  test/app.test.ts        checks that the app starts with default deny
```

```ts
import '@necro/adapters';
import { NecroEnvironment, createAdapter, createNecroServerFactory, loadTarget } from '@necro/runtime';

export async function createApp(generatedDir: string) {
  const target = loadTarget(generatedDir, [APP_POLICY_FILE]);
  const env = NecroEnvironment.open({ policies: target.policies, approvalBaseUrl: 'http://localhost:4747' });
  const adapter = await createAdapter(target);
  return createNecroServerFactory({ ir: target.ir, adapter, env, requiresSecondApproval, evidence });
}
```

## The two apps

| App                    | Systems                                                                                                                 | Extension points used                                                                                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/price-ghost`     | Ghost SAP OData (price validities, scales) and RFC (purchase order BAPI with `TESTRUN`, then `BAPI_TRANSACTION_COMMIT`) | own tools via `createOperationRunner` on two targets, `requiresSecondApproval` (price deviation), `evidence.summary`, `evidence.checks`, dry run (`TESTRUN`) |
| `apps/payroll-phantom` | COBOL copybook payroll master (changes as fixed-length batch-input records), SOAP verification of payee                 | `knownValues` (employee names), `readSensitive` / `revealSensitive`, `requiresSecondApproval` (salary limits), `evidence.checks`                             |

Price Ghost is built on this skeleton (direct MCP purchasing); Payroll Phantom follows. The packages contain no app-specific code or wording.
