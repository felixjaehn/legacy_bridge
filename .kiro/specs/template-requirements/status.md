# Status: Legacy Bridge application template (version 1.0)

Checked on 2026-11-08 at commit `dcb3ebd` against [requirements.md](requirements.md). Every status comes from reading
or grepping the code at that commit. `met` means the repository does what the requirement says and a test or file
shows it; `partial` means part of it exists; `missing` means nothing in the repository does it yet. LEG-01 and
acceptance criterion 3 were re-rated from `met` to `partial` in review round 1, because their own gap column names a
missing part.

## Summary

| Group                | Met | Partial | Missing | Total |
| -------------------- | --: | ------: | ------: | ----: |
| ARCH                 |   6 |       4 |       0 |    10 |
| LEG                  |  10 |       4 |       0 |    14 |
| MCP                  |   5 |       4 |       1 |    10 |
| SEC                  |   9 |       4 |       1 |    14 |
| WF                   |   8 |       2 |       2 |    12 |
| DATA                 |   6 |       4 |       0 |    10 |
| AUD                  |   6 |       3 |       1 |    10 |
| OPS                  |   1 |       7 |       3 |    11 |
| UI                   |   4 |       5 |       1 |    10 |
| KIRO                 |   7 |       1 |       2 |    10 |
| CLI                  |   3 |       3 |       2 |     8 |
| TEST                 |   6 |       6 |       0 |    12 |
| DOC                  |   4 |       2 |       2 |     8 |
| **All requirements** |  75 |      49 |      15 |   139 |
| Acceptance criteria  |   6 |       4 |       0 |    10 |

The security core is in place: Cedar default deny, approvals by a second person, the hash-chained audit log and the
PII Guard are met and covered by property-based tests. Most open items are about the "thin app" promise (apps are
still hand-written TypeScript), enterprise operations (OIDC, S3, metrics, health, circuit breaker) and tooling
around the CLI (`certify`, `doctor`, a wider `verify`).

### Gaps that block the mandatory acceptance criteria, in priority order

1. **Acceptance 8 (apps from specs and configurations).** The two apps are about 1,000 lines of TypeScript each
   (`apps/procurement/src/server.ts` 971 lines, `apps/payroll/src/server.ts` 915 lines). Proposal tools, checks and
   evidence are code, not configuration. Needs a declarative workflow description (WF-01, ARCH-02), a spec template
   for apps (KIRO-02) and `bridge new app` reading that spec (CLI 5).
2. **Acceptance 7 (only public template contracts).** Apps use public package indexes, but both re-implement the
   same general helpers (`ok`, `fail`, `items`, `gateProblem`, `light`, `IntentSchema`, `DateSchema` in
   `apps/*/src/server.ts`; HTTP and token wiring in `apps/*/src/demo.ts`), which the binding architecture principle
   and the closing rule forbid. Only `apps/payroll/test/package.test.ts` checks the import boundary; procurement
   and the `bridge new app` template have no such test (ARCH-05, TEST-12).
3. **Acceptance 10 (all mandatory checks in CI).** `.github/workflows/ci.yml` runs typecheck, lint, tests and the
   submission guard (secret patterns), but no dependency or code security scan (TEST-09) and no MCP conformance
   suite (TEST-06). The repository has no remote, so the workflow has never run on GitHub.
4. **Acceptance 3 (a read-only app cannot write).** Default deny and the reader-only starter permits already refuse
   writes, but no named read-only app profile exists (for example a policy template or a `bridge new app` option),
   and no test runs an app configured that way and shows that a write is refused even with an approval.
5. **Core wording (ARCH-01).** App terms in core packages: demo policies for group `procurement` in
   `packages/cli/src/gate.ts`, seed user "procurement clerk" in `packages/web/src/server/users.ts`, a payroll preview
   in `packages/web/src/server/landing.tsx`, and pricing column names ("Deviation", "Valid from") in
   `packages/web/src/server/pages.tsx` line 645.

Other high-value gaps that do not block an acceptance criterion: external OIDC/JWKS tokens (SEC-01, SEC-02), an
audit store contract with an S3 backend (AUD-05), policy version per entry (AUD-09), a cross-process lock in
`ApprovalStore.consume()` and idempotency keys (WF-10, WF-11), output validation (MCP-07), circuit breaker, metrics
and health endpoint (OPS-04, OPS-06, OPS-07).

## Acceptance criteria

| ID  | Status  | Evidence                                                                                                                                                                                                                                  | Gap / next step                                                                      |
| --- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | met     | `bridge generate legacy/inforecord.edmx --system inforecord` then `bridge serve` (README Quickstart); `packages/cli/test/generate-serve.e2e.test.ts`                                                                                      | None                                                                                 |
| 2   | met     | OData, SOAP, RFC and copybook adapters against `mocks/sap-mock`, `mocks/parcel-tracking`, `mocks/payee-check`, `mocks/cobol-batch`; `guarded.test.ts` in `packages/adapter-soap`, `adapter-rfc`, `adapter-copybook`; `docs/mvp-status.md` | None                                                                                 |
| 3   | partial | Default deny and reader-only starter permits (`packages/generator/src/generate.ts`); `packages/gatekeeper/test/hardening.test.ts` "a permit for one system and action grants nothing else"                                                | No named read-only app profile and no test that such an app cannot write (see gap 4) |
| 4   | met     | `packages/gatekeeper/policies/base.cedar`; `packages/gatekeeper/test/gatekeeper.test.ts` "never allows a write without a distinct approver" (PBT)                                                                                         | None                                                                                 |
| 5   | met     | `packages/audit-log/test/chain.test.ts` "detects any single-character change in any entry" (PBT); `packages/cli/test/verify.test.ts`                                                                                                      | None                                                                                 |
| 6   | met     | `packages/pii-guard/test/session.test.ts` PBT (c) foreign placeholders rejected; `packages/gatekeeper/test/hardening.test.ts` `revealSensitive` denied by default                                                                         | None                                                                                 |
| 7   | partial | `apps/payroll/test/package.test.ts` "imports only @legacy-bridge/<package> indexes"; `packages/cli/test/new-app.test.ts`                                                                                                                  | Duplicated helpers in both apps; import test for every app (see gap 2)               |
| 8   | partial | Targets regenerate deterministically (`packages/generator/test/generate.test.ts` "is deterministic"); `apps/*/bridge.config.json`                                                                                                         | App logic is code, not spec plus configuration (see gap 1)                           |
| 9   | met     | `pnpm demo:stack` (`scripts/demo-stack.ts`) on 127.0.0.1 with mocks only; `apps/*/test/demo.test.ts`                                                                                                                                      | None                                                                                 |
| 10  | partial | `.github/workflows/ci.yml` jobs `check`, `submission-guard`, `auditor-review`                                                                                                                                                             | Security scan and MCP conformance missing; never run on GitHub (see gap 3)           |

## Architecture principle and closing rule

| ID                | Status  | Evidence                                                                                             | Gap / next step                                                                                                       |
| ----------------- | ------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Binding principle | partial | Apps build on `createOperationRunner`, `BridgeEnvironment`, `createApprovalApp` (`docs/skeleton.md`) | Move result helpers and demo HTTP wiring from `apps/*/src/server.ts` and `apps/*/src/demo.ts` into `packages/runtime` |
| Closing rule      | partial | Composite proposal tools run through the shared runner                                               | Same as above; also a generic "propose, approve, apply" tool builder instead of per-app code                          |

These two rows are not counted in the summary.

## ARCH: Architecture and reuse

| ID      | Status  | Evidence                                                                                                                                                                                 | Gap / next step                                                                                                             |
| ------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| ARCH-01 | partial | `docs/skeleton.md` "The packages contain no app-specific code"; data categories such as `compensation` in `packages/ir/src/index.ts` are generic                                         | Remove app wording from `packages/cli/src/gate.ts`, `packages/web/src/server/users.ts`, `landing.tsx`, `pages.tsx` line 645 |
| ARCH-02 | partial | `apps/*/bridge.config.json` (targets, policies, thresholds), `apps/*/policies/*.cedar`                                                                                                   | Workflows, checks and evidence are TypeScript; needs a declarative app format (WF-01)                                       |
| ARCH-03 | partial | `registerAdapter` (`packages/runtime/src/adapter.ts`), Cedar files, `packages/ui-kit`; documented in `docs/skeleton.md`                                                                  | Audit store is the concrete class `AuditLog` (`packages/audit-log/src/log.ts`), no storage interface                        |
| ARCH-04 | met     | Apps hold only their own files; `apps/payroll/test/package.test.ts`                                                                                                                      | None                                                                                                                        |
| ARCH-05 | met     | Apps import `@legacy-bridge/<package>` indexes only; `apps/payroll/test/package.test.ts`                                                                                                 | Add the same import test for `apps/procurement` and the `bridge new app` template                                           |
| ARCH-06 | partial | `irVersion` in `generated/*/ir.json`, package versions in `package.json`                                                                                                                 | No version for tool definitions, policies or app configurations                                                             |
| ARCH-07 | met     | `packages/generator/test/generate.test.ts` "is deterministic"                                                                                                                            | None                                                                                                                        |
| ARCH-08 | met     | One `BRIDGE_HOME` per app (`scripts/demo-stack.ts` subfolder per surface); per-project audience, tokens and state (`packages/runtime/src/host.ts`); `packages/runtime/test/host.test.ts` | None                                                                                                                        |
| ARCH-09 | met     | `mocks/*`, `pnpm demo:stack`                                                                                                                                                             | None                                                                                                                        |
| ARCH-10 | met     | Each app has its own tests and state; the full suite (`pnpm test`) runs all apps on every change                                                                                         | None                                                                                                                        |

## LEG: Legacy system integration

| ID     | Status  | Evidence                                                                                                                                                                        | Gap / next step                                                                                                                                                    |
| ------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| LEG-01 | partial | `Adapter` in `packages/runtime/src/adapter.ts`; all four `packages/adapter-*/src/adapter.ts` implement `describe`, `invoke`, `dryRun`                                           | `dryRun` is optional in the interface, so a new adapter could omit it; make it required (an adapter without a test run returns an explicit "not supported" result) |
| LEG-02 | met     | `packages/adapter-odata/src/parse.ts`, `adapter.ts`; `packages/adapter-odata/test/*.test.ts`                                                                                    | None                                                                                                                                                               |
| LEG-03 | met     | `packages/adapter-soap/src/*`; `packages/adapter-soap/test/guarded.test.ts` "records a SOAP fault as a failed outcome"                                                          | None                                                                                                                                                               |
| LEG-04 | met     | `packages/adapter-rfc/src/signature.ts`, `transport.ts`; `packages/adapter-rfc/test/*.test.ts`                                                                                  | Real SAP NW RFC SDK transport is local only (mock transport in repo)                                                                                               |
| LEG-05 | met     | `packages/adapter-copybook/src/*` (codec, batch input); `packages/adapter-copybook/test/batch.test.ts`                                                                          | None                                                                                                                                                               |
| LEG-06 | met     | `registerAdapter` in `packages/runtime/src/adapter.ts`, used by `packages/adapters/src/index.ts`                                                                                | None                                                                                                                                                               |
| LEG-07 | met     | `packages/ir/src/index.ts` (`BridgeIRSchema`); `packages/ir/test/ir.test.ts`                                                                                                    | None                                                                                                                                                               |
| LEG-08 | partial | Inputs validated by Zod schemas from the IR (`toZodInput`, `packages/runtime/src/server.ts`)                                                                                    | Outputs are not validated against the IR types (see MCP-07)                                                                                                        |
| LEG-09 | met     | Parsers list every operation from `$metadata`, WSDL, RFC signature and copybook                                                                                                 | None                                                                                                                                                               |
| LEG-10 | met     | `enrichment.confirmed.json` via `bridge enrich apply` / `enrich field` (`packages/cli/src/enrich.ts`); `packages/generator/test/enrichment.test.ts`                             | None                                                                                                                                                               |
| LEG-11 | partial | `bridge.config.json` per target (`baseUrl`, `servicePath`, secret env names); secrets via `getSecret` (`packages/runtime/src/secrets.ts`)                                       | No named environments (dev, test, prod) per connection                                                                                                             |
| LEG-12 | partial | `timeoutMs` in OData and SOAP adapters; plain-English unreachable and fault messages (`packages/adapter-soap/test/adapter.test.ts`)                                             | No structured error kinds; invalid responses are not detected; no timeout in RFC/copybook                                                                          |
| LEG-13 | met     | Dry run on the approval screen; "The target system offers no dry run" (`packages/web/src/server/pages.tsx`, `packages/gatekeeper/src/gatekeeper.ts`)                            | None                                                                                                                                                               |
| LEG-14 | met     | Unconfirmed operations are `critical` (`effectiveClassification`, `packages/ir/src/index.ts`); `packages/generator/test/generate.test.ts` "critical until a person confirms it" | None                                                                                                                                                               |

## MCP: MCP generation and runtime

| ID     | Status  | Evidence                                                                                                                                                             | Gap / next step                                                                                                 |
| ------ | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| MCP-01 | met     | `toZodInput` / JSON Schema in `packages/ir/src/index.ts`; generated contract test "builds a JSON schema for every tool"                                              | None                                                                                                            |
| MCP-02 | met     | `createBridgeServerFactory` in `packages/runtime/src/server.ts`; `packages/runtime/test/server.test.ts`                                                              | None                                                                                                            |
| MCP-03 | met     | `tools/list` through the MCP SDK; `packages/runtime/test/server.test.ts` "lists IR tools plus helper tools"                                                          | None                                                                                                            |
| MCP-04 | partial | MCP TypeScript SDK v2 (`@modelcontextprotocol/server` 2.x); e2e tests with the SDK client                                                                            | Document the protocol version; add conformance tests                                                            |
| MCP-05 | met     | stdio and HTTP (`bridge serve --http`, `packages/runtime/src/http.ts`); bearer tokens per audience; `packages/runtime/test/server.test.ts` "requires a bearer token" | External identity providers: see SEC-01                                                                         |
| MCP-06 | partial | Register via `bridge generate`, disable via `bridge block` / `release` (`packages/gatekeeper/src/kill-switch.ts`), host start/stop in the console                    | No tool versions and no retire step                                                                             |
| MCP-07 | missing | Results are only pseudonymised, scrubbed and capped (`packages/runtime/src/server.ts`)                                                                               | Validate adapter results against the IR output type before returning them                                       |
| MCP-08 | partial | Every refusal is a tool error with a plain-English message (`fail()` in `packages/runtime/src/server.ts`)                                                            | No uniform error category or code for protocol, policy, connection and execution errors                         |
| MCP-09 | met     | No LLM vendor dependency; any MCP client (`product.md` out of scope)                                                                                                 | None                                                                                                            |
| MCP-10 | partial | Hints never enforce (`packages/runtime/test/threats.test.ts` "fake tool hints"); Interface Analyst proposals need a person                                           | Descriptions from external metadata go into tool descriptions unfiltered; add a check for instruction-like text |

## SEC: Authentication and authorisation

| ID     | Status  | Evidence                                                                                                                                                      | Gap / next step                                                                     |
| ------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| SEC-01 | missing | Own bearer tokens only (`TokenRegistry`, `packages/runtime/src/http.ts`)                                                                                      | OIDC/OAuth with an external identity provider                                       |
| SEC-02 | partial | Audience and SHA-256 hash checked in constant time (`TokenRegistry.verify`); `packages/runtime/test/host.test.ts` "refuses ... tokens of another audience"    | No signature, issuer, expiry or scope checks                                        |
| SEC-03 | met     | Adapters use their own credentials; `packages/runtime/test/threats.test.ts` "the agent's bearer token never reaches the adapter"                              | None                                                                                |
| SEC-04 | met     | Secrets by env var name only; scrubbed from logs and results; `threats.test.ts` "PBT: no audit log line ... contains a loaded secret"; `scripts/guard-lib.ts` | None                                                                                |
| SEC-05 | met     | `packages/gatekeeper/src/policy.ts` (`isAuthorized`); `packages/gatekeeper/test/gatekeeper.test.ts`                                                           | None                                                                                |
| SEC-06 | met     | Starter permits scoped to one action and system; `hardening.test.ts` "a permit for one system and action grants nothing else"                                 | None                                                                                |
| SEC-07 | met     | `gatekeeper.test.ts` "denies by default and names determining policies"                                                                                       | None                                                                                |
| SEC-08 | partial | Classification `read`, `write`, `critical` in `packages/ir/src/index.ts`, set by `bridge enrich apply`                                                        | No `DESTRUCTIVE` / `PRIVILEGED` distinction; decide a mapping or extend the IR enum |
| SEC-09 | met     | Cedar principal, `Tool`/`System` resource and context (`facts`, approval) in `packages/gatekeeper/policies/schema.cedarschema`                                | None                                                                                |
| SEC-10 | met     | Only `makeTarget()` calls adapters; `packages/runtime/test/server.test.ts` "architecture"                                                                     | Test covers `packages/runtime/src` only (see TEST-12)                               |
| SEC-11 | partial | Host/Origin allow-list (`hostProblem`, `packages/runtime/src/http.ts`); allowed target hosts for console uploads (`packages/web/src/server/upload.ts`)        | No allowed-host list for adapter targets, no TLS settings                           |
| SEC-12 | met     | `gatekeeper.test.ts` "denies when a policy errors", "fails closed when the audit log cannot be written"                                                       | None                                                                                |
| SEC-13 | met     | Untrusted-data blocks; `apps/procurement/test/procurement.test.ts` "prompt-injection text ... stays data"; `docs/threat-model.md`                             | None                                                                                |
| SEC-14 | partial | New writes stay `critical` until a person confirms (`bridge enrich apply`); `generate` reports tool changes                                                   | No explicit enablement step when an existing write tool changes                     |

## WF: Human in the loop and workflow engine

| ID    | Status  | Evidence                                                                                                                                         | Gap / next step                                                             |
| ----- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| WF-01 | missing | `.kiro/workflows/onboard-legacy-system.workflow.json` describes the build process only                                                           | A declarative engine for business steps, conditions and actions             |
| WF-02 | met     | `packages/gatekeeper/src/gatekeeper.ts`; `gatekeeper.test.ts` "turns an unapproved write into a pending approval"                                | None                                                                        |
| WF-03 | met     | `createApprovalApp` with `evidence.summary`, `checks`, `source` (`packages/web/src/server/app.tsx`); `packages/web/test/approval-screen.test.ts` | Branding: see UI-08                                                         |
| WF-04 | met     | Server-side `approvedParams`; `gatekeeper.test.ts` "only invokes the target after approval and with the approved params (PBT)"                   | None                                                                        |
| WF-05 | met     | `expiresAt`, `approvalTtlMs` (`packages/runtime/src/env.ts`); `gatekeeper.test.ts` "expires approvals"                                           | None                                                                        |
| WF-06 | met     | `ApprovalStore.consume()` before `invoke` (`packages/gatekeeper/src/gatekeeper.ts`); `gatekeeper.test.ts` "exactly once"                         | None                                                                        |
| WF-07 | met     | `approver != principal`, issuer rule; `packages/gatekeeper/test/approval-identity.test.ts`                                                       | None                                                                        |
| WF-08 | met     | File-based `ApprovalStore` (`packages/gatekeeper/src/approvals.ts`) shared by MCP server and web                                                 | None                                                                        |
| WF-09 | partial | Approval states `pending`, `approved`, `rejected`, `consumed` (+ expired); outcome `ok`, `error`, `blocked`, `pending`                           | No explicit execution state machine with `PROPOSED` ... `FAILED`            |
| WF-10 | partial | `consume()` runs synchronously in one process                                                                                                    | No cross-process lock: two server processes could consume the same approval |
| WF-11 | missing | Write tools are marked `idempotentHint: false` only                                                                                              | Idempotency keys passed to targets that support them                        |
| WF-12 | met     | No adapter retries; the approval is consumed before the write, so a repeat needs a new approval                                                  | None                                                                        |

## DATA: Data protection and pseudonymisation

| ID      | Status  | Evidence                                                                                                                         | Gap / next step                                                           |
| ------- | ------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| DATA-01 | met     | PII Guard inside the Gatekeeper (`packages/gatekeeper/src/gatekeeper.ts`, `packages/pii-guard`)                                  | None                                                                      |
| DATA-02 | met     | IR `sensitivity` and `category`, detectors and `idPatterns` (`packages/pii-guard/src/detectors.ts`); `detectors.test.ts`         | None                                                                      |
| DATA-03 | met     | Session-bound placeholders; `session.test.ts` "PBT (b): pseudonymise → resolve is exact"                                         | None                                                                      |
| DATA-04 | met     | AES-256-GCM vault per data subject (`packages/audit-log/src/vault.ts`); `session.test.ts` "stores no clear value on disk"        | None                                                                      |
| DATA-05 | met     | Cedar `readSensitive` and audited `revealSensitive` (`packages/web/src/server/sensitive.ts`); `packages/web/test/reveal.test.ts` | None                                                                      |
| DATA-06 | partial | Field sensitivity per IR field; unmasking per tool or system and group                                                           | Cedar context carries no field, so no per-field, per-role rule            |
| DATA-07 | partial | List results capped (`maxResults`, default 200)                                                                                  | No projection of only the fields an operation needs                       |
| DATA-08 | met     | Audit log filter refuses clear values; `chain.test.ts` "keeps PII out of the chain"                                              | None                                                                      |
| DATA-09 | partial | Crypto-shredding (`PiiGuard.shred`); `session.test.ts` "shredding a subject makes its placeholders unresolvable"                 | No configurable retention periods                                         |
| DATA-10 | partial | `apps/payroll/test/privacy.test.ts`                                                                                              | No privacy test in `apps/procurement` or in the `bridge new app` template |

## AUD: Audit and traceability

| ID     | Status  | Evidence                                                                                                                                  | Gap / next step                                                                   |
| ------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| AUD-01 | met     | `intent` and `outcome` per call; `packages/cli/test/auditability.test.ts`; `docs/auditability.md`                                         | None                                                                              |
| AUD-02 | met     | `EntryInput` (principal, agent, tool, decision, approval, result) in `packages/audit-log/src/log.ts`                                      | None                                                                              |
| AUD-03 | met     | SHA-256 chain; `chain.test.ts` "detects deleted and swapped entries (PBT)"                                                                | None                                                                              |
| AUD-04 | met     | `bridge verify` (`packages/cli/src/index.ts`); `packages/cli/test/verify.test.ts`                                                         | None                                                                              |
| AUD-05 | missing | File store only (`AuditLog`, `chain.jsonl`)                                                                                               | Storage contract plus an S3-compatible backend                                    |
| AUD-06 | partial | Ed25519-signed anchors (`bridge anchor`, `packages/audit-log/src/anchor.ts`); `chain.test.ts` "detects replacement of the whole file"     | Anchors live in `anchors.jsonl` next to the chain; no export to an outside store  |
| AUD-07 | met     | `/audit`, case and line pages (`packages/web/src/server/audit-pages.tsx`); `packages/web/test/audit.test.ts`                              | None                                                                              |
| AUD-08 | partial | `correlationId` links intent, approval and outcome; `GateCall.correlationId` can be passed in                                             | Apps do not link calls to several systems (e.g. payee check and append) by one id |
| AUD-09 | partial | `decision.policies` lists the determining policy ids                                                                                      | No policy version or policy-set hash per entry                                    |
| AUD-10 | met     | `gatekeeper.test.ts` "fails closed when the audit log cannot be written"; `auditability.test.ts` "a failed intent append blocks the call" | None                                                                              |

## OPS: Reliability and operations

| ID     | Status  | Evidence                                                                                                   | Gap / next step                                        |
| ------ | ------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| OPS-01 | met     | `mocks/*`; `docs/mvp-status.md`                                                                            | None                                                   |
| OPS-02 | partial | `timeoutMs` per OData and SOAP adapter                                                                     | Not per operation; none for RFC and copybook           |
| OPS-03 | partial | Token bucket per principal and tool (`packages/gatekeeper/src/rate-limit.ts`); `hardening.test.ts`         | Not per app or target system; in memory per process    |
| OPS-04 | missing | None                                                                                                       | Circuit breaker per target system                      |
| OPS-05 | partial | stderr lines with the audit correlation id (`log()` in `packages/runtime/src/secrets.ts`)                  | Plain text, not JSON                                   |
| OPS-06 | missing | None                                                                                                       | Counters for calls, errors, latency, approvals, blocks |
| OPS-07 | missing | None                                                                                                       | Health endpoint for runtime and dependencies           |
| OPS-08 | partial | `BRIDGE_HOME`, env vars and `bridge.config.json` per target                                                | No named deployment profiles                           |
| OPS-09 | partial | `mocks/cobol-batch/Dockerfile`                                                                             | No container start for the whole stack                 |
| OPS-10 | partial | Pending approvals survive restarts; open intents listed ("lists intents without outcome", `chain.test.ts`) | No resume flow for failed or interrupted operations    |
| OPS-11 | partial | `ir.json`, `bridge.config.json`, policies are files; `bridge ir validate`; audit CSV/PDF export            | No versioned export and import command                 |

## UI: Reusable user interface

| ID    | Status  | Evidence                                                                                                                          | Gap / next step                                                                |
| ----- | ------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| UI-01 | met     | `AppShell` (`packages/ui-kit/src/components/ui/app-shell.tsx`); `packages/ui-kit/test/ui.test.ts`                                 | None                                                                           |
| UI-02 | met     | Approval screen and API (`packages/web/src/server/pages.tsx`, `decide.ts`); `packages/web/test/approval-screen.test.ts`           | None                                                                           |
| UI-03 | met     | Audit home with filters, chain integrity card, case timeline; `packages/web/test/audit.test.ts`                                   | None                                                                           |
| UI-04 | partial | Console project page lists operations, classification and data map (`packages/web/src/server/console.tsx`)                        | Only for console projects; no inspector for served targets or app tools        |
| UI-05 | partial | `/approvals` (pending), case statuses on `/audit`                                                                                 | No single view of running, pending, completed and failed operations            |
| UI-06 | missing | None                                                                                                                              | Forms generated from tool input schemas                                        |
| UI-07 | partial | Plain-English messages with a next step, `Callout`, `EmptyState` (`packages/ui-kit`)                                              | No shared error page or `onError` handler in `packages/web/src/server/app.tsx` |
| UI-08 | partial | `AppShell` takes `brand` and nav sections                                                                                         | `createApprovalApp` has no brand, colour or navigation option                  |
| UI-09 | partial | Apps extend screens through data (`evidence.summary`, `SourceResolver`)                                                           | No slot for app-specific presentation components                               |
| UI-10 | met     | `checkHtml`, `focusOrder` (`packages/ui-kit/src/a11y.ts`); `approval-screen.test.ts` "every action is a native, labelled control" | Playwright and axe not installed (offline)                                     |

## KIRO: Kiro integration and developer experience

| ID      | Status  | Evidence                                                                                                                       | Gap / next step                                              |
| ------- | ------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| KIRO-01 | met     | `.kiro/steering/*.md`                                                                                                          | None                                                         |
| KIRO-02 | missing | None                                                                                                                           | Spec template for new apps under `.kiro/specs/`              |
| KIRO-03 | missing | `.kiro/agents/interface-analyst.json` explains descriptions only                                                               | Agent or command that scaffolds an adapter from the contract |
| KIRO-04 | met     | `.kiro/hooks/legacy-generate.json`; `scripts/test/workflow.test.ts`                                                            | None                                                         |
| KIRO-05 | met     | `bridge new app` (`packages/cli/src/new-app.ts`); `packages/cli/test/new-app.test.ts`                                          | None                                                         |
| KIRO-06 | met     | `generated/*/tests/contract.test.ts` written by `bridge generate`                                                              | None                                                         |
| KIRO-07 | met     | `bridge generate`, `enrich`, `data map`, `verify` without Kiro                                                                 | None                                                         |
| KIRO-08 | partial | Plain-English errors for unknown formats and missing files (`packages/generator/src/describe.ts`), Cedar schema errors on load | No report that names unsupported operations                  |
| KIRO-09 | met     | `docs/skeleton.md` (adapter contract, `registerAdapter`, minimal app)                                                          | None                                                         |
| KIRO-10 | met     | `.kiro/hooks/pre-commit-guard.json`; auditor agent is read-only (`.kiro/agents/auditor.json`)                                  | None                                                         |

## CLI

| ID    | Status  | Evidence                                                                               | Gap / next step                             |
| ----- | ------- | -------------------------------------------------------------------------------------- | ------------------------------------------- |
| CLI 1 | met     | `bridge generate` (`packages/cli/src/generate.ts`)                                     | None                                        |
| CLI 2 | met     | `bridge serve` (`packages/cli/src/serve.ts`)                                           | None                                        |
| CLI 3 | partial | `bridge verify` checks the chain and anchors (`packages/cli/src/index.ts`)             | Also check contracts, policies and adapters |
| CLI 4 | met     | `bridge block` / `release` (`packages/cli/src/gate.ts`); host stop in the console      | None                                        |
| CLI 5 | partial | `bridge new app` writes a fixed template                                               | Read a spec (KIRO-02)                       |
| CLI 6 | missing | None                                                                                   | `bridge certify`                            |
| CLI 7 | missing | None                                                                                   | `bridge doctor`                             |
| CLI 8 | partial | Every command returns an exit code (`packages/cli/src/index.ts`, `bin.ts`); no prompts | Exit codes are not documented               |

## TEST: Tests and quality assurance

| ID      | Status  | Evidence                                                                                                                       | Gap / next step                                                                                                             |
| ------- | ------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| TEST-01 | met     | `test/` in every package                                                                                                       | None                                                                                                                        |
| TEST-02 | partial | Generated `contract.test.ts` per target; `packages/adapter-*/test/adapter.test.ts`                                             | No shared conformance suite run against every adapter                                                                       |
| TEST-03 | met     | `fast-check` in 29 test files (Gatekeeper, chain, PII Guard, codecs)                                                           | None                                                                                                                        |
| TEST-04 | met     | `hardening.test.ts`, `approval-identity.test.ts`, `host.test.ts` "refuses missing tokens"                                      | None                                                                                                                        |
| TEST-05 | met     | `packages/pii-guard/test/session.test.ts`, `packages/runtime/test/pii.test.ts`, `apps/payroll/test/privacy.test.ts`            | None                                                                                                                        |
| TEST-06 | partial | Real MCP client in `generate-serve.e2e.test.ts` and app tests                                                                  | No conformance suite for the protocol version                                                                               |
| TEST-07 | met     | `apps/procurement/test/procurement.test.ts`, `apps/payroll/test/payroll.test.ts`, `apps/*/test/demo.test.ts`                   | None                                                                                                                        |
| TEST-08 | partial | Audit failures (`auditability.test.ts` PBT "random book failures"), unreachable endpoint (`adapter-soap/test/adapter.test.ts`) | No timeout simulation                                                                                                       |
| TEST-09 | partial | `.github/workflows/ci.yml` typecheck, lint, test, submission guard                                                             | No dependency or code security scan                                                                                         |
| TEST-10 | met     | Apps use package indexes only; core has no app code paths                                                                      | None                                                                                                                        |
| TEST-11 | partial | Deterministic generator test                                                                                                   | No test that deletes `generated/` and compares a rebuild (generator output is not prettier-formatted, `docs/mvp-status.md`) |
| TEST-12 | partial | `packages/runtime/test/server.test.ts` "architecture"                                                                          | Extend to `apps/` and every package                                                                                         |

## DOC: Documentation and demo

| ID     | Status  | Evidence                                                                             | Gap / next step                                                                     |
| ------ | ------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| DOC-01 | partial | README Quickstart; `bridge stopwatch` measures time-to-MCP                           | Not timed from a fresh clone                                                        |
| DOC-02 | partial | Adapter contract in `docs/skeleton.md`                                               | No step-by-step guide; `docs/build-your-own` named in `structure.md` does not exist |
| DOC-03 | met     | `docs/skeleton.md` "A minimal app", `bridge new app`                                 | None                                                                                |
| DOC-04 | missing | Text flows in `.kiro/specs/gatekeeper/design.md`                                     | Architecture diagram with data and control flows                                    |
| DOC-05 | met     | `docs/threat-model.md`, out of scope in `product.md`, limits in `docs/mvp-status.md` | None                                                                                |
| DOC-06 | met     | `legacy/*`, `mocks/*`, `apps/*/bridge.config.json`                                   | None                                                                                |
| DOC-07 | missing | None                                                                                 | Count hand-written, configured and generated lines per app                          |
| DOC-08 | met     | `pnpm demo:stack`, `docs/demo/storyboard.md`                                         | None                                                                                |
