<div align="center">

# Legacy Bridge

**Any legacy interface. One command. Every call on the record.**

_We bring COBOL and SAP back from the dead — without waking your Data Protection Officer._

<p>
  <a href="https://kiroween.devpost.com/"><img src="https://img.shields.io/badge/Kiroween_2026-Skeleton_Crew-111827?style=for-the-badge" alt="Kiroween 2026 Skeleton Crew" /></a>
  <a href="https://github.com/felixjaehn/legacy_bridge/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/felixjaehn/legacy_bridge/ci.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=CI" alt="GitHub Actions CI" /></a>
  <a href="#testing-instructions"><img src="https://img.shields.io/badge/Tests-1%2C337_passing_%C2%B7_79_PBT-16a34a?style=for-the-badge&logo=vitest&logoColor=white" alt="1,337 Tests passing, 79 PBT assertions" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-2563eb?style=for-the-badge&logo=apache&logoColor=white" alt="Apache-2.0 License" /></a>
</p>

<p>
  <img src="https://img.shields.io/badge/Node-%3E%3D22-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node >= 22" />
  <img src="https://img.shields.io/badge/TypeScript-Strict-3178c6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/MCP-SDK_v2-0f172a?style=for-the-badge" alt="MCP SDK v2" />
  <img src="https://img.shields.io/badge/Policy-Cedar_WASM-d97706?style=for-the-badge" alt="Cedar Policies" />
  <img src="https://img.shields.io/badge/Server-Hono-e36002?style=for-the-badge&logo=hono&logoColor=white" alt="Hono" />
  <img src="https://img.shields.io/badge/Container-Docker_Ready-2496ed?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Ready" />
</p>

<p>
  <a href="https://legacy-bridge.quietdayventures.com/demo"><img src="https://img.shields.io/badge/Try_the_Live_Demo-%E2%86%92-000000?style=for-the-badge" alt="Try the Live Demo" /></a>
  <a href="docs/write-up.md"><img src="https://img.shields.io/badge/How_We_Built_It_with_Kiro-Read_Write--up-4f46e5?style=for-the-badge" alt="How We Built It with Kiro" /></a>
  <a href="#quickstart"><img src="https://img.shields.io/badge/Quickstart-3_Commands-374151?style=for-the-badge" alt="Quickstart" /></a>
</p>

<p>
  <a href="#the-spooky-backstory">Backstory</a> ·
  <a href="#visual-tour">Screenshots</a> ·
  <a href="#why-legacy-bridge">Why Legacy Bridge</a> ·
  <a href="#the-template-in-60-seconds">Architecture</a> ·
  <a href="#two-apps-on-one-skeleton">Two Apps</a> ·
  <a href="#built-with-kiro">Built with Kiro</a> ·
  <a href="#testing-instructions">Testing</a>
</p>

<a href="https://legacy-bridge.quietdayventures.com/demo">
  <img src="docs/demo/screens/40-demo-landing.png" alt="Legacy Bridge landing page — Any legacy interface. One command. Every call on the record." width="100%" />
</a>

</div>

---

> **Live demo:** <https://legacy-bridge.quietdayventures.com/demo> _(no install, no sign-up — Render Free tier may take ~30 s on cold start)_
> **Category:** Kiroween 2026 · **Skeleton Crew** · **Two apps:** [`apps/procurement`](apps/procurement) (SAP OData + RFC/BAPI) and [`apps/payroll`](apps/payroll) (COBOL copybook + SOAP WSDL) · **Kiro Crew app:** [`crew/legacy-bridge-crew`](crew/legacy-bridge-crew)

## Quickstart

Requires **Node.js 22+** (`.nvmrc`) and **pnpm 10**. Everything runs offline against local mocks — no SAP system, GnuCOBOL or Docker required.

```bash
git clone https://github.com/felixjaehn/legacy_bridge.git && cd legacy_bridge
pnpm install          # requires Node >= 22 (check: node -v)
pnpm bridge web       # open http://localhost:4747/demo
```

> Legacy Bridge is an independent open-source project and is not affiliated with, endorsed by or sponsored by SAP SE.
> "SAP", "S/4HANA" and related names are used descriptively only. All data in this repository is invented test data.

---

## The spooky backstory

> **Two things genuinely terrify Germans: bad data privacy (_Datenschutz_) — and letting an AI agent touch production.**

Ghosts, zombies, vampires? Fine. An LLM reading a 1987 COBOL payroll file, seeing real IBANs and salaries in plain text, and happily committing a purchase order to SAP with zero oversight? **Pure corporate horror.**

Yet those ancient systems still run the world. We wanted to stop being scared of connecting AI to legacy infrastructure — so for **Kiroween 2026** we built **Legacy Bridge**: a **Skeleton Crew** template that resurrects SAP OData, RFC/BAPI, SOAP and COBOL interfaces as typed MCP servers, wrapped in enough deterministic guardrails to let even the strictest German auditor sleep through Halloween night:

- **The model never sees real personal data** — only session-bound placeholders like `[[IBAN_20c2]]` (_Datenschutz_ preserved).
- **The agent can never approve its own writes** — every change waits for a second human (and a `TESTRUN` dry run).
- **Every single call leaves a hash-chained paper trail** — tamper with one character and `bridge verify` catches the ghost immediately.

---

## Why Legacy Bridge

Legacy Bridge is a **Skeleton Crew template** for building AI apps on top of legacy systems. Drop in an interface description (SAP OData `$metadata`, SOAP WSDL, RFC/BAPI signature JSON or a COBOL copybook) and `bridge generate` turns it into a typed MCP server where every tool call passes the same deterministic security core:

| Risk when an agent calls a legacy system directly   | How Legacy Bridge enforces it in code (not prompts)                                                                                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent modifies ERP or payroll data unchecked        | **Gatekeeper:** Cedar default-deny policies; every write waits for a **second person** (self-approval refused; `unknown` = `critical`).                                         |
| Names, IBANs and salaries leak to the LLM           | **PII Guard:** session-bound placeholders (`[[IBAN_20c2]]`) in every tool response; foreign placeholders rejected; reveals require Cedar `revealSensitive` and are audited.     |
| No proof of who asked, who approved or what changed | **Audit log:** append-only SHA-256 hash chain (intent before call, outcome after) with Ed25519 daily anchors and crypto-shredding. `bridge verify` pinpoints any tampered line. |
| Every new legacy app rebuilds security from scratch | **Thin-app template:** 30,941 lines in the shared skeleton; each app is ~1,200 lines (`~4%`) of `app.json` + pure rules, guarded by an architecture boundary test.              |

---

## Visual Tour

All screenshots below were captured from the running stack via `pnpm demo:screens` (45 screens, 0 console/CSP errors — full report in [`docs/demo/screens/report.md`](docs/demo/screens/report.md)).

<table>
  <tr>
    <td width="50%">
      <img src="docs/demo/screens/41-demo-step1-choose.png" alt="Interactive demo — Choose Purchasing or Pay data" /><br />
      <sub><strong>1. Interactive Demo (<code>/demo</code>):</strong> Pick Purchasing (SAP OData + RFC) or Pay data (COBOL + SOAP) — no sign-up, isolated temp session per visitor.</sub>
    </td>
    <td width="50%">
      <img src="docs/demo/screens/44-demo-step4-guarded.png" alt="Guarded call timeline with PII Guard placeholders" /><br />
      <sub><strong>2. Guarded Call &amp; PII Guard:</strong> The agent sees only session-bound placeholders (<code>[[IBAN_...]]</code>, <code>[[SALARY_...]]</code>); writes wait for Bob after Alice's self-approval is refused.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/demo/screens/07-datenschutz-approval-masked-iban.png" alt="Approval screen showing masked IBAN and four-eyes controls" /><br />
      <sub><strong>3. Four-Eyes Approval Screen:</strong> Concrete parameters, SOAP payee-check verdict, dry-run output and masked sensitive fields with audited on-demand reveal.</sub>
    </td>
    <td width="50%">
      <img src="docs/demo/screens/14-traceability-audit-home.png" alt="Auditor home showing hash-chain integrity and case list" /><br />
      <sub><strong>4. Tamper-Evident Audit Log:</strong> Live chain integrity check, daily anchor status, document-number search and CSV/PDF export.</sub>
    </td>
  </tr>
</table>

---

## The template in 60 seconds

A description becomes a generated server once (`bridge generate`). After that, every tool call takes the same path.
An app plugs into the runtime as configuration plus rules; it never reaches an adapter, Cedar or the audit log itself.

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

Counted by [`scripts/app-size.ts`](scripts/app-size.ts) (`pnpm app:size`; lines as `wc -l` counts them; tests,
`package.json`, READMEs and `node_modules` excluded). Template-rendered files (`src/index.ts`, `src/main.ts`,
`test/package.test.ts`) come from `bridge new app`; generated targets come from `bridge generate` and leave out
the human-owned `bridge.config.json`, policies and confirmations. `scripts/test/app-size.test.ts` fails when this
table and the script disagree.

<!-- app-size:start -->

| App                | `app.json` | Policies | `src/rules.ts` | Other hand-written `src/`             | Hand-written total | Template-rendered | Generated targets                     |
| ------------------ | ---------: | -------: | -------------: | ------------------------------------- | -----------------: | ----------------: | ------------------------------------- |
| `apps/payroll`     |        232 |       66 |            504 | 365 (checks 238, demo 127)            |           **1167** |                77 | 1157 (payroll) + 265 (payee-check)    |
| `apps/procurement` |        427 |       87 |            484 | 252 (checks 55, demo 116, pricing 81) |           **1250** |                77 | 2038 (inforecord) + 1790 (purchasing) |

Template packages (`packages/*/src` and `packages/*/policies`, without tests): **30941** lines in 145 files across 14 packages.

<!-- app-size:end -->

Each app is about **4 %** of the template it runs on. Before the app kit, each app had a hand-written MCP server of
more than 900 lines; now neither app registers a tool.

---

## Two apps on one skeleton

|                       | [`apps/procurement`](apps/procurement/README.md)                                                       | [`apps/payroll`](apps/payroll/README.md)                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Domain**            | Purchasing price conditions & purchase orders                                                          | Payroll master changes (IBAN & salaries)                                                                                                                          |
| **Legacy protocols**  | SAP OData V2 `$metadata` + SAP RFC/BAPI (`BAPI_PO_CREATE1`)                                            | COBOL fixed-length copybook (`COMP-3`) + SOAP 1.1 WSDL                                                                                                            |
| **Safety pattern**    | Price scales & validities, BAPI `TESTRUN` dry run, auto-approve small orders, four-eyes for larger POs | Full PII pseudonymisation (`[[IBAN_...]]`, `[[SALARY_...]]`), SOAP Verification of Payee (`MATCH` / `CLOSE_MATCH` / `NO_MATCH`), lockfile-safe batch-input append |
| **Hand-written code** | 1,250 lines (`app.json` + rules + policies)                                                            | 1,167 lines (`app.json` + rules + policies)                                                                                                                       |
| **Run standalone**    | `pnpm demo:procurement`                                                                                | `pnpm demo:payroll`                                                                                                                                               |

---

## Built with Kiro

<p>
  <img src="https://img.shields.io/badge/Kiro_Specs-21_(655_SHALL)-6366f1?style=for-the-badge" alt="21 Kiro Specs" />
  <img src="https://img.shields.io/badge/Steering_Docs-6_(1_fileMatch)-8b5cf6?style=for-the-badge" alt="6 Steering Docs" />
  <img src="https://img.shields.io/badge/Agent_Hooks-6_(5_cmd_%2B_1_prompt)-ec4899?style=for-the-badge" alt="6 Agent Hooks" />
  <img src="https://img.shields.io/badge/Custom_Agents-3-0ea5e9?style=for-the-badge" alt="3 Custom Agents" />
  <img src="https://img.shields.io/badge/Workflow-onboard--legacy--system-14b8a6?style=for-the-badge" alt="Workflow" />
</p>

Every component started as a Kiro spec in [`.kiro/specs/`](.kiro/specs) (EARS requirements → failing tests → implementation) and was verified by property-based tests and multi-agent review loops.

- **Kiro Power** [`power/legacy-bridge`](power/legacy-bridge/README.md) (Agent Plugins format): bundles the generated info-record MCP server plus five skills (`generate`, `connect-mcp-client`, `new-app`, `operate`, `security-rules`). Install with `kiro-cli powers install ./power/legacy-bridge`.
- **Kiro Crew app** [`crew/legacy-bridge-crew`](crew/legacy-bridge-crew/README.md): packages the `interface-analyst`, `auditor` and `bridge-operator` agents with three team skills (`onboard-legacy-system`, `review-pending-approval`, `verify-audit-log`). Validated by `scripts/test/crew.test.ts`.
- **Full evidence:** [`docs/write-up.md`](docs/write-up.md) (including real Kiro surprises and PBT counterexamples) and day-by-day [`KIRO_LOG.md`](KIRO_LOG.md).

---

## Demo mode

Try it live at <https://legacy-bridge.quietdayventures.com/demo>, or run locally with no sign-up and no MCP client:

```bash
pnpm bridge web --port 4747   # open http://localhost:4747/demo
```

1. **Example:** pick Purchasing (SAP OData `$metadata` + RFC/BAPI) or Pay data (COBOL copybook + SOAP WSDL).
2. **Input:** inspect the real legacy interface descriptions with file names and line counts.
3. **Result:** **Generate** runs the real generator into a temporary per-visitor folder and lists every generated MCP tool, data-map personal fields and the `mcp.json` snippet.
4. **Guarded call:** a scripted agent runs one read (personal values arrive as placeholders like `[[IBAN_9b88]]`), one write that waits for approval, a refused early commit, a refused self-approval by Alice, Bob's approval, the real commit with document number, and the hash-chain verification (`Chain intact`).

`pnpm demo:walkthrough` verifies the full path headlessly ([`scripts/demo-walkthrough.ts`](scripts/demo-walkthrough.ts)); add `--public-demo` to test the hardened public surface. Limits are documented in [`docs/threat-model.md`](docs/threat-model.md#demo-mode-packagesweb-demo).

### Run the full local stack (with Approval Screen, Auditor View & Console)

```bash
pnpm demo:stack
```

Starts both example apps, all mocks and the console on `127.0.0.1` (`DEMO_PORTS=0 pnpm demo:stack` for free ports):

| Surface                      | Default URL                                                        | Demo personas (dev login, no password)                                             |
| ---------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Demo mode (start here)       | `http://localhost:4749/demo`                                       | No sign-in required                                                                |
| Procurement approval & audit | `http://localhost:4747/approvals` · `/audit`                       | `alice` (requester) · `bob` (approver) · `carol` (2nd approver) · `erin` (auditor) |
| Payroll approval & audit     | `http://localhost:4748/approvals` · `/audit`                       | Same personas; `bob` can reveal masked IBANs (audited)                             |
| Console & build flow         | `http://localhost:4749/projects` · `/assistant`                    | Upload a description, watch 8 build stages, host `/mcp/<project>`                  |
| SAP mock UI & Design system  | `http://localhost:4710/ui` · `http://localhost:4747/design-system` | Retro SAP table viewer + token/component gallery                                   |

Scene-by-scene script with prompts: [`docs/demo/storyboard.md`](docs/demo/storyboard.md).

---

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

1. Review Interface Analyst proposals and confirm classifications/field sensitivity with `bridge enrich apply` or `bridge enrich field`. Unconfirmed operations stay `critical`; unconfirmed fields count as at least `personal`.
2. Adjust Cedar policies — nothing is allowed until a policy permits it.
3. Target credentials come from env vars or the OS keychain, never from the repo.

Extending the skeleton with a new adapter (`describe`, `invoke`, `dryRun`): [`docs/skeleton.md`](docs/skeleton.md).

## Build your own app

```bash
pnpm bridge new app parcel-desk --spec .kiro/specs/app-template/app.json   # scaffold apps/parcel-desk/
pnpm install                                                               # link workspace packages
pnpm vitest run apps/parcel-desk                                           # starter + boundary test
pnpm bridge new app --check parcel-desk                                    # verify template-owned files
```

- `--profile read-only` creates an app that can never write, even with a permit and an approval.
- `--update` re-renders template-owned files after editing `app.json`.
- Schema: [`packages/runtime/app.schema.json`](packages/runtime/app.schema.json) · Guide: [`docs/apps.md`](docs/apps.md#build-your-own-app) · Spec template: [`.kiro/specs/app-template/requirements.md`](.kiro/specs/app-template/requirements.md).

## Use it from an MCP client

**Local (stdio):** add the `mcp.json` snippet generated into `generated/<id>/` to any MCP client (for example `.kiro/settings/mcp.json`):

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

**Remote (HTTP):** `bridge serve --http` or a hosted endpoint from the console (`/mcp/<project>`), secured by audience-bound bearer tokens (`bridge token issue`). Legacy Bridge has no model or agent of its own — any MCP client works.

---

## Testing instructions

Requires **Node.js 22+** (`.nvmrc`) and **pnpm 10** (`corepack enable`).

```bash
git clone https://github.com/felixjaehn/legacy_bridge.git && cd legacy_bridge
corepack enable && pnpm install
pnpm bootstrap          # creates local .bridge/ state dir and verifies Node >= 22
pnpm check              # typecheck, lint, 1,337 tests, submission guard, security scan
pnpm format:check       # Prettier check
pnpm test:conformance   # 35 MCP protocol conformance tests
```

Every check runs in GitHub Actions on every push and pull request ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)):

| Check             | Command                                                                        |
| ----------------- | ------------------------------------------------------------------------------ |
| Type check        | `pnpm typecheck`                                                               |
| Lint              | `pnpm lint`                                                                    |
| Format            | `pnpm format:check`                                                            |
| Full test suite   | `pnpm test` (121 files, 1,337 tests incl. 79 `fast-check` PBT assertions)      |
| MCP conformance   | `pnpm test:conformance` ([`docs/mcp-conformance.md`](docs/mcp-conformance.md)) |
| Submission guard  | `pnpm guard` (no secrets, SAP originals or ignored `.kiro/`)                   |
| Security scan     | `pnpm security` + `pnpm audit --prod --audit-level high` in CI                 |
| Reproducible apps | `pnpm bridge new app --check procurement` and `--check payroll`                |
| Demo walkthrough  | `pnpm demo:walkthrough` (also runs in `pnpm test` for standard & public modes) |

---

<details>
<summary><strong>Operate it (CLI cheat sheet)</strong></summary>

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
| Start the hardened public demo    | `pnpm bridge web --public-demo`                                     |
| Start the console                 | `pnpm web --console .bridge/console`                                |

State lives in `.bridge/` (or `BRIDGE_HOME`). Erasing a person's data destroys their key in the PII vault; the audit chain stays verifiable.

</details>

<details>
<summary><strong>Repository layout</strong></summary>

```text
packages/         the template (30,941 lines across 14 packages)
  ir/               Bridge IR, the shared model of every interface
  adapter-*/        OData, SOAP, RFC/BAPI and COBOL copybook adapters
  generator/        bridge generate
  runtime/          generic MCP server and the app kit (app.json engine)
  gatekeeper/       Cedar evaluation, approvals, kill switch
  pii-guard/        placeholders, detectors, session-bound mapping
  audit-log/        hash chain, verify, signed daily anchor, PII vault
  web/              approval screen, auditor view, console, generator assistant, /demo
  ui-kit/           design tokens and shared components
  cli/              the bridge command
apps/             procurement and payroll, built only on the template (~4% each)
crew/             Kiro Crew app legacy-bridge-crew (3 agents, 3 skills)
power/            Kiro Power legacy-bridge (Agent Plugins format: MCP server + 5 skills)
mocks/            SAP mock (OData + RFC), parcel tracking and payee check (SOAP), COBOL batch
legacy/           drop folder for interface descriptions
generated/        output of bridge generate, committed and reviewed
deploy/           Render Free Tier & AWS container deployment guides
docs/             architecture, threat model, guides, demo storyboard & 45 screenshots
.kiro/            21 specs, 6 steering docs, 6 hooks, 3 agents and 1 workflow
```

</details>

<details>
<summary><strong>Documentation index &amp; limits</strong></summary>

- [`docs/skeleton.md`](docs/skeleton.md): architecture, data and control flow, extension points
- [`docs/apps.md`](docs/apps.md): both apps in plain English, rules you can change, building your own
- [`docs/threat-model.md`](docs/threat-model.md): security boundaries, public-demo hardening and non-goals
- [`docs/auditability.md`](docs/auditability.md): what the audit log records and how to verify it
- [`docs/hosted-console.md`](docs/hosted-console.md): the console and the hosting roadmap
- [`docs/design-system.md`](docs/design-system.md): tokens, components and `/design-system`
- [`docs/mvp-status.md`](docs/mvp-status.md): end-to-end verification commands and results
- [`.kiro/specs/template-requirements/status.md`](.kiro/specs/template-requirements/status.md): all 139 requirements & 10/10 acceptance criteria with evidence
- [`KIRO_LOG.md`](KIRO_LOG.md): day-by-day build log
- [`docs/write-up.md`](docs/write-up.md): Kiro write-up (CLI, agents, hooks, specs, steering, MCP, PBT, powers, surprises)
- [`deploy/render/README.md`](deploy/render/README.md) & [`deploy/aws/README.md`](deploy/aws/README.md): public demo deployment guides

**Current limits:** tested against local mocks only (no real SAP system, GnuCOBOL or SAP NW RFC SDK in the repo); remote MCP uses Legacy Bridge bearer tokens (no OIDC yet); file-based audit log (no S3 backend yet). Full list in [`status.md`](.kiro/specs/template-requirements/status.md#open-per-the-specification-not-blocking-an-acceptance-criterion).

</details>

---

## License

[Apache-2.0](LICENSE) · Third-party notices: [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)
