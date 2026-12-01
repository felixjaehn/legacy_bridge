# Legacy Bridge

> **Live demo:** _[deployment pending — URL to be added after hosting on quiet-day-ventures domain]_
> **Category:** Kiroween 2026 · Skeleton Crew | **Repo:** <https://github.com/felixjaehn/legacy_bridge>

**Any legacy interface. One command. Every call on the record.**

## Quickstart (Node 22 required)

```bash
git clone https://github.com/felixjaehn/legacy_bridge.git && cd legacy_bridge
pnpm install          # requires Node ≥ 22 — check: node -v
pnpm bridge web       # open http://localhost:4747/demo
```

Two example apps: [`apps/procurement`](apps/procurement) (purchasing over SAP OData + RFC/BAPI) and [`apps/payroll`](apps/payroll) (payroll changes over COBOL + SOAP).

---

Legacy Bridge is a template for building AI apps on top of legacy systems. It turns an interface description (SAP
OData `$metadata`, SOAP WSDL, RFC/BAPI signatures or a COBOL copybook) into a typed MCP server that any MCP client
can use. Every call goes through the same guarded path:

- **Gatekeeper:** Cedar policies with default deny. Reads pass when a policy allows them. Every write waits for a
  second person, unless an explicit Cedar rule allows that low-risk write to run automatically.
- **PII Guard:** names, IBANs, salaries and ids reach the model only as session-bound placeholders such as
  `[[IBAN_20c2]]`. Clear values appear only where a policy allows it, and every reveal is recorded. This is
  pseudonymisation, not anonymisation.
- **Audit log:** a hash-chained, append-only log of who asked, on whose behalf, what, why and with which result.
  `bridge verify` names the first broken entry.

On top of this skeleton, an app is a declarative `app.json` plus a small rules module. The two example apps,
procurement and payroll, are built this way and only this way.

Built with [Kiro](https://kiro.dev) for Kiroween 2026, category _Skeleton Crew_.

> Legacy Bridge is an independent open-source project and is not affiliated with, endorsed by or sponsored by SAP SE.
> "SAP", "S/4HANA" and related names are used descriptively only. All data in this repository is invented test data.

## Demo mode

The fastest way to see it: a guided demo in the browser, with no sign-up and no MCP client.

```bash
pnpm bridge web --port 4747   # or: node --import tsx packages/cli/src/bin.ts web --port 4747
```

Open <http://localhost:4747/demo>, or click **Try the demo** on <http://localhost:4747/>. `pnpm demo:stack` serves the
same demo on the console port: <http://localhost:4749/demo>.

1. **Example:** pick one of the two reference examples: purchasing over SAP OData `$metadata` and an RFC/BAPI
   signature, or pay data over a COBOL copybook with a SOAP verification of payee.
2. **Input:** the description files you start from, as excerpts with file name and line count.
3. **Result:** **Generate** runs the real generator on them (into a temporary folder of your demo session, never into
   `generated/`) and lists the MCP tools with their read/write class, the personal fields from the data map and the
   client config.
4. **Guarded call:** a scripted agent runs one read (personal values come back as placeholders like `[[IBAN_9b88]]`),
   one write that waits for approval, a refused self-approval, the approval by "Bob (demo)", the commit with its
   document number and the audit log entries with an intact chain. Everything goes through the real Gatekeeper, PII
   Guard and Audit log against in-process mocks.

**Reset demo** deletes the temporary state of your demo session. Demo mode is on by default when `bridge web` runs
with dev login (the default); `--no-demo` turns it off and `--demo <module>` loads other examples. The two examples
are defined in [`scripts/demo-examples.ts`](scripts/demo-examples.ts). The limits of the public demo surface are in
[docs/threat-model.md](docs/threat-model.md#demo-mode-packagesweb-demo).

`pnpm demo:walkthrough` walks the same path without a browser, both examples from the landing page to the reset,
and checks every link, asset and form on the way ([scripts/demo-walkthrough.ts](scripts/demo-walkthrough.ts)).

## The template in 60 seconds

A description becomes a generated server once (`bridge generate`). After that, every tool call takes the same path.
An app plugs into the runtime as configuration plus rules; it never reaches an adapter, Cedar or the audit log
itself.

```mermaid
flowchart TB
  desc["Interface description in legacy/<br/>OData $metadata, WSDL, RFC/BAPI JSON, COBOL copybook"]
  gen["bridge generate<br/>packages/generator + packages/adapter-*"]
  out["generated/id/<br/>ir.json, starter Cedar policies, contract tests"]
  app["App in apps/name/<br/>app.json + src/rules.ts + policies"]
  client["MCP client<br/>Kiro or any agent"]
  runtime["Runtime: MCP tools from the Bridge IR and app.json<br/>packages/runtime"]
  gate["Gatekeeper: Cedar default deny, kill switch,<br/>rate limit, approvals<br/>packages/gatekeeper"]
  human["Second person on the approval screen<br/>packages/web"]
  pii["PII Guard: resolve placeholders after approval,<br/>pseudonymise results<br/>packages/pii-guard"]
  adapter["Adapter: describe, invoke, dryRun<br/>packages/adapter-*"]
  legacy["Legacy system or mock<br/>SAP OData, SOAP, RFC/BAPI, COBOL files"]
  audit[("Audit log: SHA-256 hash chain<br/>packages/audit-log")]

  desc --> gen --> out --> runtime
  app -. "tools as steps, rules, permits" .-> runtime
  client -- "1 tool call with bridge_intent" --> runtime
  runtime --> gate
  gate -- "2 intent entry, before the call" --> audit
  gate -- "write: approval link" --> human
  human -- "approve or reject" --> gate
  gate --> pii --> adapter --> legacy
  legacy -- "result" --> adapter
  adapter -- "typed data" --> pii
  gate -- "3 outcome entry, after the call" --> audit
  runtime -- "4 result with placeholders" --> client
```

If the intent entry cannot be written, the call is blocked. A read passes when a Cedar policy permits it; a write
waits for a different person unless an explicit Cedar `autoApprove` rule permits that low-risk write.

| The template gives you (`packages/`)                                                 | An app writes (`apps/<name>/`)                                        |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Generator and four adapters: OData, SOAP, RFC/BAPI, COBOL copybook                   | `app.json`: targets, settings, tools as steps, conditions and actions |
| MCP server, tool registration, input schemas, stdio and HTTP with audience tokens    | `src/rules.ts`: domain rules, e.g. price scales or salary limits      |
| Gatekeeper: Cedar base policies, four-eyes approvals, kill switch, rate limits       | `policies/<name>.cedar`: who may read, request writes, see clear data |
| PII Guard: placeholders, detectors, session binding, audited reveals                 | Optional pure helpers and the demo wiring (`src/demo.ts`)             |
| Audit log: intent and outcome per call, hash chain, signed anchors, crypto-shredding |                                                                       |
| Approval screen, auditor view, console; `bridge new app`, `--check`, `--update`      |                                                                       |

### How much code an app needs

Counted by [scripts/app-size.ts](scripts/app-size.ts) (`pnpm app:size`; lines as `wc -l` counts them; tests,
`package.json`, READMEs and `node_modules` excluded). Template-rendered files (`src/index.ts`, `src/main.ts`,
`test/package.test.ts`) come from `bridge new app`; generated targets come from `bridge generate` and leave out
the human-owned `bridge.config.json`, policies and confirmations. `scripts/test/app-size.test.ts` fails when this
table and the script disagree.

<!-- app-size:start -->

| App                | `app.json` | Policies | `src/rules.ts` | Other hand-written `src/`             | Hand-written total | Template-rendered | Generated targets                     |
| ------------------ | ---------: | -------: | -------------: | ------------------------------------- | -----------------: | ----------------: | ------------------------------------- |
| `apps/payroll`     |        232 |       66 |            504 | 365 (checks 238, demo 127)            |           **1167** |                77 | 1157 (payroll) + 265 (payee-check)    |
| `apps/procurement` |        423 |       87 |            459 | 252 (checks 55, demo 116, pricing 81) |           **1221** |                77 | 2038 (inforecord) + 1790 (purchasing) |

Template packages (`packages/*/src` and `packages/*/policies`, without tests): **30130** lines in 145 files across 14 packages.

<!-- app-size:end -->

Each app is about 4 % of the template it runs on. Before the app kit, each app had a hand-written MCP server of
more than 900 lines; now neither app registers a tool.

## Contents

- [Demo mode](#demo-mode)
- [The template in 60 seconds](#the-template-in-60-seconds)
- [Requirements](#requirements)
- [Install](#install)
- [Five-minute quick start](#five-minute-quick-start)
- [Run the full demo](#run-the-full-demo)
- [Connect your own legacy system](#connect-your-own-legacy-system)
- [Build your own app](#build-your-own-app)
- [Use it from an MCP client](#use-it-from-an-mcp-client)
- [Kiro Power and Kiro Crew app](#kiro-power-and-kiro-crew-app)
- [Operate it](#operate-it)
- [Testing instructions](#testing-instructions)
- [Repository layout](#repository-layout)
- [Documentation](#documentation)
- [Limits](#limits)
- [License](#license)

## Requirements

- Node.js 22 or newer (see `.nvmrc`)
- pnpm 10 (`corepack enable` installs the version pinned in `package.json`)
- macOS or Linux. No SAP system, Docker or GnuCOBOL is needed; everything runs against the mocks in `mocks/`.

## Install

```bash
git clone https://github.com/felixjaehn/legacy_bridge.git
cd legacy_bridge
corepack enable
pnpm install
pnpm bootstrap   # creates the local state directory .bridge/ and checks the Node version
pnpm check       # typecheck, lint, tests, submission guard, security scan
```

## Five-minute quick start

Turn an OData description into a guarded MCP server and look at it:

```bash
# 1. Description -> Bridge IR, typed tools, contract tests and a README in generated/inforecord/
pnpm bridge generate legacy/inforecord.edmx --system inforecord

# 2. Which tool touches which data category, and who may see it in clear
pnpm bridge data map generated/inforecord

# 3. Serve it over stdio as user alice with read permission
BRIDGE_PRINCIPAL=alice BRIDGE_GROUPS=inforecord-readers pnpm bridge serve generated/inforecord

# 4. After some calls: recompute the hash chain of the audit log
pnpm bridge verify
```

Write operations start as `critical` until a person confirms their classification (`bridge enrich apply`), so a
freshly generated server never writes without approval.

## Run the full demo

```bash
pnpm demo:stack
```

This starts both example apps, their mocks and the console on 127.0.0.1 and prints every URL. With the default
ports:

| What                                         | URL                                 |
| -------------------------------------------- | ----------------------------------- |
| Demo mode (start here)                       | http://localhost:4749/demo          |
| Procurement: approval screen                 | http://localhost:4747/approvals     |
| Procurement: auditor view                    | http://localhost:4747/audit         |
| Payroll: approval screen                     | http://localhost:4748/approvals     |
| Payroll: auditor view                        | http://localhost:4748/audit         |
| Console: projects (upload, build flow, host) | http://localhost:4749/projects      |
| Console: generator assistant                 | http://localhost:4749/assistant     |
| SAP mock UI                                  | http://localhost:4710/ui            |
| Design system showcase                       | http://localhost:4747/design-system |

If a port is taken, run `DEMO_PORTS=0 pnpm demo:stack` to use free ports.

Sign in with one of the demo users (dev login, no password):

| User    | Role            | Can do                                                       |
| ------- | --------------- | ------------------------------------------------------------ |
| `alice` | requester       | asks the agent for changes; cannot approve her own requests  |
| `bob`   | approver        | approves or rejects writes, reveals masked values (recorded) |
| `carol` | second approver | the second signature where four eyes are not enough          |
| `erin`  | auditor         | reads the audit log, follows cases, exports reports          |

A typical walk-through:

1. Connect an MCP client to the procurement endpoint (see [below](#use-it-from-an-mcp-client)) and ask:
   "Compare the prices of RM-1000 across all plants for 1000 pieces." The read runs on its own.
2. Ask for a purchase order. The app prices it from the info record, runs the SAP test run and opens an approval.
3. Sign in as `alice` and try to approve: refused, because the requester cannot approve. Sign in as `bob` and
   approve. The agent commits and gets the purchase order number.
4. In payroll, ask for an IBAN change. The agent only sees placeholders. The new IBAN is checked by the SOAP
   verification of payee, and `bob` approves.
5. Sign in as `erin` and open the auditor view. Every step is there, with intent and outcome entries.

Scene-by-scene script with prompts: [docs/demo/storyboard.md](docs/demo/storyboard.md).

Each app also runs on its own: `pnpm demo:procurement` or `pnpm demo:payroll`.

## Connect your own legacy system

Drop a description into `legacy/` and generate:

```bash
pnpm bridge generate legacy/<file> --system <id> [--base-url <url>]
```

| Input           | File type                     | Adapter                     |
| --------------- | ----------------------------- | --------------------------- |
| SAP OData V2/V4 | `$metadata` (`.edmx`, `.xml`) | `packages/adapter-odata`    |
| SOAP            | WSDL 1.1 with XSD (`.wsdl`)   | `packages/adapter-soap`     |
| SAP RFC/BAPI    | signature JSON (`.rfc.json`)  | `packages/adapter-rfc`      |
| COBOL           | copybook (`.cpy`)             | `packages/adapter-copybook` |

The output in `generated/<id>/` is readable and meant to be reviewed and committed: `ir.json`, tool definitions,
contract tests, a README and an `mcp.json` client snippet. Then:

1. Review what the Interface Analyst proposed and confirm classifications and field sensitivity with
   `bridge enrich apply` or `bridge enrich field`. Unconfirmed operations stay `critical`; unconfirmed fields count
   as at least `personal`.
2. Write or adjust Cedar policies. Nothing is allowed until a policy permits it.
3. Credentials for the target system come from environment variables or the OS keychain, never from the repo. The
   agent's token is never forwarded to the legacy system.

A new system type needs an adapter with three functions, `describe()`, `invoke()` and `dryRun()`, registered with
`registerAdapter`. Guide: [docs/skeleton.md](docs/skeleton.md).

## Build your own app

An app is an `app.json` (targets, settings, policies, and tools as steps, conditions and actions) plus a rules
module for domain logic. The template registers the tools and runs every step through the Gatekeeper, the PII Guard
and the audit log. Apps cannot call adapters directly; an architecture test enforces this.

```bash
pnpm bridge new app parcel-desk --spec .kiro/specs/app-template/app.json   # apps/parcel-desk/ from a spec
pnpm install                                                               # link the workspace packages
pnpm vitest run apps/parcel-desk                                           # starter test + architecture test
pnpm bridge new app --check parcel-desk                                    # template-owned files unchanged?
```

- `--profile read-only` creates an app that can never write, even with a permit and an approval.
- `--update` re-renders the template-owned files after you change the spec.
- Tools come in four kinds: `operation` and `query` for reads, `propose` and `apply` for writes. A write is always
  proposed, approved by a different person and then applied with exactly the approved parameters.

The format is described by [packages/runtime/app.schema.json](packages/runtime/app.schema.json). Step-by-step
guide: [docs/apps.md](docs/apps.md#build-your-own-app). Spec template:
[.kiro/specs/app-template/requirements.md](.kiro/specs/app-template/requirements.md).

The two example apps show how different apps on the same template can be:

- [apps/procurement](apps/procurement/README.md): price comparison across plants with quantity scales, new price
  validities, and purchase orders via `BAPI_PO_CREATE1` with test run, approval and commit. OData and RFC.
- [apps/payroll](apps/payroll/README.md): bank detail and salary changes in a COBOL payroll master as batch-input
  records, new IBANs verified over SOAP, names, IBANs and salaries only as placeholders. Copybook and SOAP.

## Use it from an MCP client

**Local (stdio):** `bridge generate` writes an `mcp.json` snippet into `generated/<id>/`. Add it to your MCP
client, for example in Kiro under `.kiro/settings/mcp.json`:

```json
{
  "mcpServers": {
    "inforecord": {
      "command": "pnpm",
      "args": ["--dir", "/path/to/legacy_bridge", "bridge", "serve", "generated/inforecord"],
      "env": { "BRIDGE_PRINCIPAL": "alice", "BRIDGE_GROUPS": "inforecord-readers" }
    }
  }
}
```

**Remote (HTTP):** `bridge serve --http` or a hosted endpoint from the console (`/mcp/<project>`). The endpoint only
accepts bearer tokens issued for its own audience. Issue one with `bridge token issue`, or get a personal token
in the console.

Any MCP client works. Legacy Bridge has no model or agent of its own.

## Kiro Power and Kiro Crew app

- **Kiro Power** [power/legacy-bridge](power/legacy-bridge/README.md) (Agent Plugins format): the generated
  info-record server as an MCP server plus skills for generating a server, connecting a client, building an app with
  `bridge new app`, operating it and the security and audit rules. Install with
  `kiro-cli powers install ./power/legacy-bridge`, or in the IDE with **Add Custom Power**.
- **Kiro Crew app** [crew/legacy-bridge-crew](crew/legacy-bridge-crew/README.md): the Interface Analyst, Auditor and
  bridge operator agents with skills to onboard a legacy system, review a pending approval as an auditor and verify
  the audit log. It has no UI bundle.

Both work against a checkout of this repository (`LEGACY_BRIDGE_HOME`). `scripts/test/power.test.ts` and
`scripts/test/crew.test.ts` validate them. How Kiro was used to build Legacy Bridge: [docs/write-up.md](docs/write-up.md).

## Operate it

| Task                              | Command                                                             |
| --------------------------------- | ------------------------------------------------------------------- |
| Block one tool at once            | `pnpm bridge block <tool>`                                          |
| Block all writes, keep reads      | `pnpm bridge block --writes`                                        |
| Lift a block                      | `pnpm bridge release <tool>` or `--writes`                          |
| Issue a token for an HTTP server  | `pnpm bridge token issue --audience bridge:<id> --principal <user>` |
| Show time-to-MCP                  | `pnpm bridge stopwatch`                                             |
| Check the audit chain and anchors | `pnpm bridge verify`                                                |
| Show the data map of a server     | `pnpm bridge data map generated/<id>`                               |
| Start the web screens             | `pnpm web --port 4747`                                              |
| Start the console                 | `pnpm web --console .bridge/console`                                |

State lives in `.bridge/` (or `BRIDGE_HOME`). Retention periods are configuration. Erasing a person's data destroys
their key in the PII vault; the audit chain stays verifiable.

## Testing instructions

For a quick evaluation: run the [Install](#install) steps, then [Run the full demo](#run-the-full-demo) and follow
the walk-through. Everything runs offline against the mocks.

Every check below runs in CI on each push to `main` and each pull request (`.github/workflows/ci.yml`):

| Check             | Command                                                                      |
| ----------------- | ---------------------------------------------------------------------------- |
| Type check        | `pnpm typecheck`                                                             |
| Lint              | `pnpm lint`                                                                  |
| Format            | `pnpm format:check`                                                          |
| Tests             | `pnpm test` (unit, property-based, end-to-end against mocks, architecture)   |
| MCP conformance   | `pnpm test:conformance` ([docs/mcp-conformance.md](docs/mcp-conformance.md)) |
| Submission guard  | `pnpm guard` (no secrets or real data in the repo)                           |
| Security scan     | `pnpm security`; `pnpm audit --prod --audit-level high` in CI                |
| Reproducible apps | `pnpm bridge new app --check procurement` and `--check payroll`              |
| Demo walkthrough  | `pnpm demo:walkthrough` (also part of `pnpm test`)                           |

`pnpm check` runs type check, lint, tests, submission guard and security scan in one go.

## Repository layout

```
packages/         the template
  ir/               Bridge IR, the shared model of every interface
  adapter-*/        OData, SOAP, RFC/BAPI and COBOL copybook adapters
  generator/        bridge generate
  runtime/          generic MCP server and the app kit (app.json engine)
  gatekeeper/       Cedar evaluation, approvals, kill switch
  pii-guard/        placeholders, detectors, session-bound mapping
  audit-log/        hash chain, verify, signed daily anchor, PII vault
  web/              approval screen, auditor view, console, generator assistant
  ui-kit/           design tokens and shared components
  cli/              the bridge command
apps/             procurement and payroll, built only on the template
crew/             Kiro Crew app legacy-bridge-crew (agents and skills, no UI bundle)
power/            Kiro Power legacy-bridge (Agent Plugins format: MCP server and skills)
mocks/            SAP mock (OData + RFC), parcel tracking and payee check (SOAP), COBOL batch files
legacy/           drop folder for interface descriptions
generated/        output of bridge generate, committed and reviewed
docs/             architecture, threat model, guides, demo script
.kiro/            specs, steering, hooks, agents and workflows used to build it with Kiro
```

## Documentation

- [docs/skeleton.md](docs/skeleton.md): architecture, data and control flow, every extension point
- [docs/apps.md](docs/apps.md): both apps in plain English, rules you can change, building your own
- [docs/threat-model.md](docs/threat-model.md): security boundaries and what is deliberately not supported
- [docs/auditability.md](docs/auditability.md): what the audit log records and how to verify it
- [docs/hosted-console.md](docs/hosted-console.md): the console and the hosting roadmap
- [docs/design-system.md](docs/design-system.md): tokens, components and the `/design-system` page
- [docs/mvp-status.md](docs/mvp-status.md): what was run end to end, with the exact commands
- [.kiro/specs/template-requirements/status.md](.kiro/specs/template-requirements/status.md): every requirement
  of the template specification with its status and evidence
- [KIRO_LOG.md](KIRO_LOG.md): how Kiro was used to build this, day by day
- [docs/write-up.md](docs/write-up.md): the Kiro write-up (IDE/CLI, agents, hooks, specs, steering, MCP, PBT,
  powers)

## Limits

- Tested against mocks only. There is no real SAP system, GnuCOBOL or SAP NW RFC SDK in the repository; the RFC
  adapter uses a mock transport.
- Remote MCP uses Legacy Bridge's own bearer tokens. External identity providers (OIDC) are not supported yet.
- The audit log is file-based. There is no S3 backend yet.
- Nothing is hosted. Everything runs on 127.0.0.1; a hosted service is a roadmap item.

The full list of open requirements is in
[status.md](.kiro/specs/template-requirements/status.md#open-per-the-specification-not-blocking-an-acceptance-criterion).

## License

[Apache-2.0](LICENSE). Third-party notices: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
