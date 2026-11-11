# Status: Legacy Bridge application template (version 1.0)

Checked on 2026-11-11 at commit `2fc0c13` against [requirements.md](requirements.md). The previous check was at
commit `dcb3ebd` (2026-11-08); see [Changes since dcb3ebd](#changes-since-dcb3ebd). Every status comes from reading
or grepping the code at `2fc0c13`. `met` means the repository does what the requirement says and a test or file
shows it; `partial` means part of it exists; `missing` means nothing in the repository does it yet. A row whose gap
column names a missing part of the requirement cannot be `met`.

Checks at `2fc0c13` (macOS sandbox, Node 22.18.0): `pnpm typecheck` exit 0; `pnpm lint` exit 0; `pnpm test` exit 0
with 97 of 97 test files passed and 1077 tests passed, 4 skipped (one contract test each in
`generated/{inforecord,payee-check,parcel-tracking,purchasing}/tests/contract.test.ts`), 0 failed;
`pnpm format:check` exit 0. `pnpm guard` could not start in the sandbox because tsx may not open its IPC pipe
(`listen EPERM`); the same script run as `node --import tsx scripts/submission-guard.ts` exits 0 with "submission-guard
passed". These are local results; the CI workflow has never run on GitHub (no git remote).

## Summary

| Group                | Met | Partial | Missing | Total |
| -------------------- | --: | ------: | ------: | ----: |
| ARCH                 |   5 |       5 |       0 |    10 |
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
| **All requirements** |  74 |      50 |      15 |   139 |
| Acceptance criteria  |   6 |       4 |       0 |    10 |

The security core is in place: Cedar default deny, approvals by a second person, the hash-chained audit log and the
PII Guard are met and covered by property-based tests. Most open items are about the "thin app" promise (apps are
still hand-written TypeScript), enterprise operations (OIDC, S3, metrics, health, circuit breaker) and tooling
around the CLI (`certify`, `doctor`, a wider `verify`). The commits since `dcb3ebd` changed only the UI kit, the web
package and documentation (design system, dashboard components, sign-in and landing pages); they close none of these
gaps.

### Gaps that block the mandatory acceptance criteria, in priority order

1. **Acceptance 8 (apps from specs and configurations).** The two apps are about 1,000 lines of TypeScript each
   (`apps/procurement/src/server.ts` 971 lines, `apps/payroll/src/server.ts` 915 lines). Proposal tools, checks and
   evidence are code, not configuration. Needs a declarative workflow description (WF-01, ARCH-02), a spec template
   for apps (KIRO-02) and `bridge new app` reading that spec (CLI 5).
2. **Acceptance 7 (only public template contracts).** Apps use public package indexes, but both re-implement the
   same general helpers (`ok`, `fail`, `items`, `gateProblem`, `light`, `IntentSchema`, `DateSchema` in
   `apps/*/src/server.ts`; HTTP and token wiring in `apps/*/src/demo.ts`), which the binding architecture principle
   and the closing rule forbid. Only `apps/payroll/test/package.test.ts` checks the import boundary; procurement
   and the `bridge new app` template have no such test (ARCH-05, now `partial`, and TEST-12).
3. **Acceptance 10 (all mandatory checks in CI).** `.github/workflows/ci.yml` runs typecheck, lint, tests and the
   submission guard (secret patterns), but no dependency or code security scan (TEST-09) and no MCP conformance
   suite (TEST-06). The repository has no remote, so the workflow has never run on GitHub. Locally every existing
   check passes at `2fc0c13` (see the header).
4. **Acceptance 3 (a read-only app cannot write).** Default deny and the reader-only starter permits already refuse
   writes, but no named read-only app profile exists (for example a policy template or a `bridge new app` option),
   and no test runs an app configured that way and shows that a write is refused even with an approval.
5. **Core wording (ARCH-01, no acceptance criterion of its own, but part of acceptance 7).** App terms in core
   packages: demo policies for group `procurement` in `packages/cli/src/gate.ts` lines 38-41 and 64, seed users
   "procurement clerk" and "purchasing lead" in `packages/web/src/server/users.ts` lines 20-21, a payroll preview
   in `packages/web/src/server/landing.tsx` lines 29, 40-41 and 70-84, and pricing column names ("Deviation",
   "Valid from") in `packages/web/src/server/pages.tsx` line 610 plus the "Correct valid from" field at lines
   565-572. The new `packages/web/src/server/design-system.tsx` uses invented neutral example names (line 155
   comment "no app vocabulary here (ARCH-01)") and adds no app terms.

Other high-value gaps that do not block an acceptance criterion: external OIDC/JWKS tokens (SEC-01, SEC-02), an
audit store contract with an S3 backend (AUD-05), policy version per entry (AUD-09), a cross-process lock in
`ApprovalStore.consume()` and idempotency keys (WF-10, WF-11), output validation (MCP-07), circuit breaker, metrics
and health endpoint (OPS-04, OPS-06, OPS-07).

## Verdict

The acceptance rule in [requirements.md](requirements.md) reads: "The template counts as successfully implemented
only when:" followed by the 10 mandatory acceptance criteria.

**No, the template is not finished.** At `2fc0c13` acceptance criteria 1, 2, 4, 5, 6 and 9 are met, and 3, 7, 8 and
10 are partial (see the blocker list above). Of the 139 requirements, 74 are met, 50 partial and 15 missing. Every
local check passes; that shows the existing code works, not that the open criteria are covered.

## Changes since dcb3ebd

The commits `dcb3ebd..2fc0c13` touch only `packages/ui-kit`, `packages/web/src/server/{app,assets,console,design-system,landing,pages}`,
their tests, `scripts/demo-screens.ts`, `README.md`, `KIRO_LOG.md` and `docs/`. No change in the gatekeeper, runtime,
audit log, PII Guard, generator, adapters, CLI sources, apps, mocks or `.github/workflows/ci.yml`.

Rating changes (one):

- **ARCH-05 met -> partial.** The rating at `dcb3ebd` was inconsistent: the gap column named a missing part (no
  import test for procurement and the app template), and acceptance criterion 7, which states the same obligation,
  was already `partial` because both apps re-implement template helpers. No code changed; the rating was corrected.
  ARCH moves from 6/4/0 to 5/5/0, all requirements from 75/49/15 to 74/50/15.

No acceptance criterion and no principle row changed rating. The UI work adds components but closes no open UI row:
UI-04 and UI-05 components are shown with invented data only, UI-06 still has no schema-driven form, UI-07 still has
no `onError` handler, UI-08 `ApprovalAppOptions` still has no brand option.

Evidence corrections (no rating change):

- ARCH-01 and blocker 5: `pages.tsx` column list is at line 610, not 645; added exact line numbers for `gate.ts`,
  `users.ts`, `landing.tsx` and the "Correct valid from" field; `design-system.tsx` checked and adds no app terms.
- LEG-13: the quoted sentence is in `pages.tsx` line 951; `gatekeeper.ts` says "the target offers no dry run"
  (lines 330, 429).
- TEST-03: `fast-check` is used in 39 test files at `2fc0c13`; the earlier count of 29 was already wrong at
  `dcb3ebd` (35 files then).
- TEST-10: evidence now names `apps/*/test/demo.test.ts` instead of the claim "core has no app code paths", which
  ARCH-01 contradicts for wording.
- LEG-04, MCP-05, SEC-10, WF-03, UI-10: gap column reworded to "None (...)" so that a `met` row names no missing part
  of its requirement; the noted limits (local RFC SDK, OIDC, test scope, branding, Playwright and axe) are tracked in
  other rows or are outside the requirement.
- UI-04, UI-05, UI-07, UI-08, UI-10, acceptance 10, SEC-10: added evidence found at `2fc0c13` (new UI kit components
  and tests, `ApprovalAppOptions` line range, local check results, app calls through `env.gatekeeper.execute`).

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
| 10  | partial | `.github/workflows/ci.yml` jobs `check`, `submission-guard`, `auditor-review`; locally at `2fc0c13` typecheck, lint, 1077 tests and the submission guard pass                                                                             | Security scan and MCP conformance missing; never run on GitHub (see gap 3)           |

## Architecture principle and closing rule

| ID                | Status  | Evidence                                                                                             | Gap / next step                                                                                                       |
| ----------------- | ------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Binding principle | partial | Apps build on `createOperationRunner`, `BridgeEnvironment`, `createApprovalApp` (`docs/skeleton.md`) | Move result helpers and demo HTTP wiring from `apps/*/src/server.ts` and `apps/*/src/demo.ts` into `packages/runtime` |
| Closing rule      | partial | Composite proposal tools run through the shared runner                                               | Same as above; also a generic "propose, approve, apply" tool builder instead of per-app code                          |

These two rows are not counted in the summary.

## ARCH: Architecture and reuse

| ID      | Status  | Evidence                                                                                                                                                                                                                 | Gap / next step                                                                                                                                                                                |
| ------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ARCH-01 | partial | `docs/skeleton.md` "The packages contain no app-specific code"; data categories such as `compensation` in `packages/ir/src/index.ts` are generic; `packages/web/src/server/design-system.tsx` uses neutral example names | Remove app wording from `packages/cli/src/gate.ts` lines 38-41 and 64, `packages/web/src/server/users.ts` lines 20-21, `landing.tsx` lines 29, 40-41, 70-84, `pages.tsx` lines 565-572 and 610 |
| ARCH-02 | partial | `apps/*/bridge.config.json` (targets, policies, thresholds), `apps/*/policies/*.cedar`                                                                                                                                   | Workflows, checks and evidence are TypeScript; needs a declarative app format (WF-01)                                                                                                          |
| ARCH-03 | partial | `registerAdapter` (`packages/runtime/src/adapter.ts`), Cedar files, `packages/ui-kit`; documented in `docs/skeleton.md`                                                                                                  | Audit store is the concrete class `AuditLog` (`packages/audit-log/src/log.ts`), no storage interface                                                                                           |
| ARCH-04 | met     | Apps hold only their own files; `apps/payroll/test/package.test.ts`                                                                                                                                                      | None                                                                                                                                                                                           |
| ARCH-05 | partial | Both apps import `@legacy-bridge/<package>` entry points only (`apps/*/src/*.ts`, checked by grep); `apps/payroll/test/package.test.ts` "imports only @legacy-bridge/<package> indexes"                                  | No import test for `apps/procurement` or the `bridge new app` template; both apps re-implement template helpers instead of using a template contract (see acceptance 7)                        |
| ARCH-06 | partial | `irVersion` in `generated/*/ir.json`, package versions in `package.json`                                                                                                                                                 | No version for tool definitions, policies or app configurations                                                                                                                                |
| ARCH-07 | met     | `packages/generator/test/generate.test.ts` "is deterministic"                                                                                                                                                            | None                                                                                                                                                                                           |
| ARCH-08 | met     | One `BRIDGE_HOME` per app (`scripts/demo-stack.ts` subfolder per surface); per-project audience, tokens and state (`packages/runtime/src/host.ts`); `packages/runtime/test/host.test.ts`                                 | None                                                                                                                                                                                           |
| ARCH-09 | met     | `mocks/*`, `pnpm demo:stack`                                                                                                                                                                                             | None                                                                                                                                                                                           |
| ARCH-10 | met     | Each app has its own tests and state; the full suite (`pnpm test`) runs all apps on every change                                                                                                                         | None                                                                                                                                                                                           |

## LEG: Legacy system integration

| ID     | Status  | Evidence                                                                                                                                                                                                                                                                                  | Gap / next step                                                                                                                                                    |
| ------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| LEG-01 | partial | `Adapter` in `packages/runtime/src/adapter.ts`; all four `packages/adapter-*/src/adapter.ts` implement `describe`, `invoke`, `dryRun`                                                                                                                                                     | `dryRun` is optional in the interface, so a new adapter could omit it; make it required (an adapter without a test run returns an explicit "not supported" result) |
| LEG-02 | met     | `packages/adapter-odata/src/parse.ts`, `adapter.ts`; `packages/adapter-odata/test/*.test.ts`                                                                                                                                                                                              | None                                                                                                                                                               |
| LEG-03 | met     | `packages/adapter-soap/src/*`; `packages/adapter-soap/test/guarded.test.ts` "records a SOAP fault as a failed outcome"                                                                                                                                                                    | None                                                                                                                                                               |
| LEG-04 | met     | `packages/adapter-rfc/src/signature.ts` (function metadata), `transport.ts` (integration point, parameter mapping); `packages/adapter-rfc/test/*.test.ts`                                                                                                                                 | None (the real SAP NW RFC SDK transport stays local by design; the repository ships the transport interface and a mock)                                            |
| LEG-05 | met     | `packages/adapter-copybook/src/*` (codec, batch input); `packages/adapter-copybook/test/batch.test.ts`                                                                                                                                                                                    | None                                                                                                                                                               |
| LEG-06 | met     | `registerAdapter` in `packages/runtime/src/adapter.ts`, used by `packages/adapters/src/index.ts`                                                                                                                                                                                          | None                                                                                                                                                               |
| LEG-07 | met     | `packages/ir/src/index.ts` (`BridgeIRSchema`); `packages/ir/test/ir.test.ts`                                                                                                                                                                                                              | None                                                                                                                                                               |
| LEG-08 | partial | Inputs validated by Zod schemas from the IR (`toZodInput`, `packages/runtime/src/server.ts`)                                                                                                                                                                                              | Outputs are not validated against the IR types (see MCP-07)                                                                                                        |
| LEG-09 | met     | Parsers list every operation from `$metadata`, WSDL, RFC signature and copybook                                                                                                                                                                                                           | None                                                                                                                                                               |
| LEG-10 | met     | `enrichment.confirmed.json` via `bridge enrich apply` / `enrich field` (`packages/cli/src/enrich.ts`); `packages/generator/test/enrichment.test.ts`                                                                                                                                       | None                                                                                                                                                               |
| LEG-11 | partial | `bridge.config.json` per target (`baseUrl`, `servicePath`, secret env names); secrets via `getSecret` (`packages/runtime/src/secrets.ts`)                                                                                                                                                 | No named environments (dev, test, prod) per connection                                                                                                             |
| LEG-12 | partial | `timeoutMs` in OData and SOAP adapters; plain-English unreachable and fault messages (`packages/adapter-soap/test/adapter.test.ts`)                                                                                                                                                       | No structured error kinds; invalid responses are not detected; no timeout in RFC/copybook                                                                          |
| LEG-13 | met     | Dry run on the approval screen; "The target system offers no dry run for this operation." (`packages/web/src/server/pages.tsx` line 951); "the target offers no dry run" (`packages/gatekeeper/src/gatekeeper.ts` lines 330, 429); OData and SOAP adapters say so in their dry-run result | None                                                                                                                                                               |
| LEG-14 | met     | Unconfirmed operations are `critical` (`effectiveClassification`, `packages/ir/src/index.ts`); `packages/generator/test/generate.test.ts` "critical until a person confirms it"                                                                                                           | None                                                                                                                                                               |

## MCP: MCP generation and runtime

| ID     | Status  | Evidence                                                                                                                                                             | Gap / next step                                                                                                 |
| ------ | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| MCP-01 | met     | `toZodInput` / JSON Schema in `packages/ir/src/index.ts`; generated contract test "builds a JSON schema for every tool"                                              | None                                                                                                            |
| MCP-02 | met     | `createBridgeServerFactory` in `packages/runtime/src/server.ts`; `packages/runtime/test/server.test.ts`                                                              | None                                                                                                            |
| MCP-03 | met     | `tools/list` through the MCP SDK; `packages/runtime/test/server.test.ts` "lists IR tools plus helper tools"                                                          | None                                                                                                            |
| MCP-04 | partial | MCP TypeScript SDK v2 (`@modelcontextprotocol/server` 2.x); e2e tests with the SDK client                                                                            | Document the protocol version; add conformance tests                                                            |
| MCP-05 | met     | stdio and HTTP (`bridge serve --http`, `packages/runtime/src/http.ts`); bearer tokens per audience; `packages/runtime/test/server.test.ts` "requires a bearer token" | None (external identity providers are tracked under SEC-01)                                                     |
| MCP-06 | partial | Register via `bridge generate`, disable via `bridge block` / `release` (`packages/gatekeeper/src/kill-switch.ts`), host start/stop in the console                    | No tool versions and no retire step                                                                             |
| MCP-07 | missing | Results are only pseudonymised, scrubbed and capped (`packages/runtime/src/server.ts`)                                                                               | Validate adapter results against the IR output type before returning them                                       |
| MCP-08 | partial | Every refusal is a tool error with a plain-English message (`fail()` in `packages/runtime/src/server.ts`)                                                            | No uniform error category or code for protocol, policy, connection and execution errors                         |
| MCP-09 | met     | No LLM vendor dependency; any MCP client (`product.md` out of scope)                                                                                                 | None                                                                                                            |
| MCP-10 | partial | Hints never enforce (`packages/runtime/test/threats.test.ts` "fake tool hints"); Interface Analyst proposals need a person                                           | Descriptions from external metadata go into tool descriptions unfiltered; add a check for instruction-like text |

## SEC: Authentication and authorisation

| ID     | Status  | Evidence                                                                                                                                                                                                 | Gap / next step                                                                        |
| ------ | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| SEC-01 | missing | Own bearer tokens only (`TokenRegistry`, `packages/runtime/src/http.ts`)                                                                                                                                 | OIDC/OAuth with an external identity provider                                          |
| SEC-02 | partial | Audience and SHA-256 hash checked in constant time (`TokenRegistry.verify`); `packages/runtime/test/host.test.ts` "refuses ... tokens of another audience"                                               | No signature, issuer, expiry or scope checks                                           |
| SEC-03 | met     | Adapters use their own credentials; `packages/runtime/test/threats.test.ts` "the agent's bearer token never reaches the adapter"                                                                         | None                                                                                   |
| SEC-04 | met     | Secrets by env var name only; scrubbed from logs and results; `threats.test.ts` "PBT: no audit log line ... contains a loaded secret"; `scripts/guard-lib.ts`                                            | None                                                                                   |
| SEC-05 | met     | `packages/gatekeeper/src/policy.ts` (`isAuthorized`); `packages/gatekeeper/test/gatekeeper.test.ts`                                                                                                      | None                                                                                   |
| SEC-06 | met     | Starter permits scoped to one action and system; `hardening.test.ts` "a permit for one system and action grants nothing else"                                                                            | None                                                                                   |
| SEC-07 | met     | `gatekeeper.test.ts` "denies by default and names determining policies"                                                                                                                                  | None                                                                                   |
| SEC-08 | partial | Classification `read`, `write`, `critical` in `packages/ir/src/index.ts`, set by `bridge enrich apply`                                                                                                   | No `DESTRUCTIVE` / `PRIVILEGED` distinction; decide a mapping or extend the IR enum    |
| SEC-09 | met     | Cedar principal, `Tool`/`System` resource and context (`facts`, approval) in `packages/gatekeeper/policies/schema.cedarschema`                                                                           | None                                                                                   |
| SEC-10 | met     | Only `makeTarget()` calls adapters; `packages/runtime/test/server.test.ts` "architecture"; app code calls targets only through `env.gatekeeper.execute` (e.g. `apps/procurement/src/server.ts` line 186) | None (the architecture test covers `packages/runtime/src` only; tracked under TEST-12) |
| SEC-11 | partial | Host/Origin allow-list (`hostProblem`, `packages/runtime/src/http.ts`); allowed target hosts for console uploads (`packages/web/src/server/upload.ts`)                                                   | No allowed-host list for adapter targets, no TLS settings                              |
| SEC-12 | met     | `gatekeeper.test.ts` "denies when a policy errors", "fails closed when the audit log cannot be written"                                                                                                  | None                                                                                   |
| SEC-13 | met     | Untrusted-data blocks; `apps/procurement/test/procurement.test.ts` "prompt-injection text ... stays data"; `docs/threat-model.md`                                                                        | None                                                                                   |
| SEC-14 | partial | New writes stay `critical` until a person confirms (`bridge enrich apply`); `generate` reports tool changes                                                                                              | No explicit enablement step when an existing write tool changes                        |

## WF: Human in the loop and workflow engine

| ID    | Status  | Evidence                                                                                                                                         | Gap / next step                                                             |
| ----- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| WF-01 | missing | `.kiro/workflows/onboard-legacy-system.workflow.json` describes the build process only                                                           | A declarative engine for business steps, conditions and actions             |
| WF-02 | met     | `packages/gatekeeper/src/gatekeeper.ts`; `gatekeeper.test.ts` "turns an unapproved write into a pending approval"                                | None                                                                        |
| WF-03 | met     | `createApprovalApp` with `evidence.summary`, `checks`, `source` (`packages/web/src/server/app.tsx`); `packages/web/test/approval-screen.test.ts` | None (branding is tracked under UI-08)                                      |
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

| ID    | Status  | Evidence                                                                                                                                                                                                                                                                                                                                  | Gap / next step                                                                                                      |
| ----- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| UI-01 | met     | `AppShell` (`packages/ui-kit/src/components/ui/app-shell.tsx`); `packages/ui-kit/test/ui.test.ts`                                                                                                                                                                                                                                         | None                                                                                                                 |
| UI-02 | met     | Approval screen and API (`packages/web/src/server/pages.tsx`, `decide.ts`); `packages/web/test/approval-screen.test.ts`                                                                                                                                                                                                                   | None                                                                                                                 |
| UI-03 | met     | Audit home with filters, chain integrity card, case timeline; `packages/web/test/audit.test.ts`                                                                                                                                                                                                                                           | None                                                                                                                 |
| UI-04 | partial | Console project page lists operations, classification and data map (`packages/web/src/server/console.tsx`); new `RankedTable`, `MetricCard` in `packages/ui-kit` show tool tables only with invented data on `/design-system`                                                                                                             | Only for console projects; no inspector for served targets or app tools                                              |
| UI-05 | partial | `/approvals` (pending), case statuses on `/audit`; new `ActivityFeed` (`packages/ui-kit/src/components/ui/activity-feed.tsx`) is shown with invented data only                                                                                                                                                                            | No single view of running, pending, completed and failed operations                                                  |
| UI-06 | missing | None                                                                                                                                                                                                                                                                                                                                      | Forms generated from tool input schemas                                                                              |
| UI-07 | partial | Plain-English messages with a next step, `Callout`, `EmptyState` (`packages/ui-kit`); charts show an empty state instead of a broken chart (`packages/ui-kit/test/dashboard.test.ts`)                                                                                                                                                     | No shared error page or `onError` handler in `packages/web/src/server/app.tsx` (still none at `2fc0c13`)             |
| UI-08 | partial | `AppShell` takes `brand` and nav sections; design tokens in `packages/ui-kit/src/tokens.ts`                                                                                                                                                                                                                                               | `ApprovalAppOptions` (`packages/web/src/server/app.tsx` lines 35-57) still has no brand, colour or navigation option |
| UI-09 | partial | Apps extend screens through data (`evidence.summary`, `SourceResolver`)                                                                                                                                                                                                                                                                   | No slot for app-specific presentation components                                                                     |
| UI-10 | met     | `checkHtml`, `focusOrder` (`packages/ui-kit/src/a11y.ts`); `approval-screen.test.ts` "every action is a native, labelled control"; new components checked in `packages/ui-kit/test/dashboard.test.ts` (screen-reader sentences, data tables, labelled meter) and `packages/web/test/design-system.test.ts` (`checkHtml` on every variant) | None for the requirement (browser checks with Playwright and axe from the tech steering are not installed offline)   |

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

| ID      | Status  | Evidence                                                                                                                                                                     | Gap / next step                                                                                                             |
| ------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| TEST-01 | met     | `test/` in every package                                                                                                                                                     | None                                                                                                                        |
| TEST-02 | partial | Generated `contract.test.ts` per target; `packages/adapter-*/test/adapter.test.ts`                                                                                           | No shared conformance suite run against every adapter                                                                       |
| TEST-03 | met     | `fast-check` in 39 test files at `2fc0c13` (Gatekeeper, chain, PII Guard, codecs, generated contract tests, UI kit)                                                          | None                                                                                                                        |
| TEST-04 | met     | `hardening.test.ts`, `approval-identity.test.ts`, `host.test.ts` "refuses missing tokens"                                                                                    | None                                                                                                                        |
| TEST-05 | met     | `packages/pii-guard/test/session.test.ts`, `packages/runtime/test/pii.test.ts`, `apps/payroll/test/privacy.test.ts`                                                          | None                                                                                                                        |
| TEST-06 | partial | Real MCP client in `generate-serve.e2e.test.ts` and app tests                                                                                                                | No conformance suite for the protocol version                                                                               |
| TEST-07 | met     | `apps/procurement/test/procurement.test.ts`, `apps/payroll/test/payroll.test.ts`, `apps/*/test/demo.test.ts`                                                                 | None                                                                                                                        |
| TEST-08 | partial | Audit failures (`auditability.test.ts` PBT "random book failures"), unreachable endpoint (`adapter-soap/test/adapter.test.ts`)                                               | No timeout simulation                                                                                                       |
| TEST-09 | partial | `.github/workflows/ci.yml` typecheck, lint, test, submission guard                                                                                                           | No dependency or code security scan                                                                                         |
| TEST-10 | met     | Apps import package entry points only; `apps/*/test/demo.test.ts` start each app; the core changes since `dcb3ebd` (UI kit, web) needed no app change and all app tests pass | None                                                                                                                        |
| TEST-11 | partial | Deterministic generator test                                                                                                                                                 | No test that deletes `generated/` and compares a rebuild (generator output is not prettier-formatted, `docs/mvp-status.md`) |
| TEST-12 | partial | `packages/runtime/test/server.test.ts` "architecture"                                                                                                                        | Extend to `apps/` and every package                                                                                         |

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
