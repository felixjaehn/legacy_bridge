# How we used Kiro to build Legacy Bridge

Legacy Bridge is a Skeleton Crew entry for Kiroween 2026: a template that turns a legacy interface description
(SAP OData `$metadata`, SOAP WSDL, RFC/BAPI signatures, COBOL copybooks) into a guarded, audited MCP server, plus two
apps on it that have little in common: purchasing over SAP OData and BAPIs (`apps/procurement`) and payroll changes
over a COBOL copybook with a SOAP verification of payee (`apps/payroll`). This page answers the Devpost questions on
how Kiro was used. The day-by-day source is [KIRO_LOG.md](../KIRO_LOG.md); every file named here is in the
repository.

Works with SAP systems; not affiliated with SAP SE. All data is invented test data.

## The numbers

Counted on 2026-12-01 in this repository.

| What                          | Number                                                                                       | How it was counted                                                     |
| ----------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Template packages             | 14 packages, 30957 lines in 145 files                                                        | `pnpm app:size` (`packages/*/src`, `packages/*/policies`, no tests)    |
| Procurement app, hand-written | 1250 lines: `app.json` 427, policies 87, `src/rules.ts` 484, helpers and demo wiring 252     | `pnpm app:size`                                                        |
| Payroll app, hand-written     | 1167 lines: `app.json` 232, policies 66, `src/rules.ts` 504, helpers and demo wiring 365     | `pnpm app:size`                                                        |
| Tests                         | 121 test files, 1337 tests passed, 4 skipped                                                 | `pnpm test`                                                            |
| Property-based tests          | 38 test files use `fast-check`, with 79 `fc.assert` calls                                    | `grep -rl fast-check` and `grep -o "fc\.assert"` over the test folders |
| Kiro specs                    | 21 spec folders: 21 `requirements.md`, 18 `design.md`, 18 `tasks.md`; 655 lines with `SHALL` | `ls .kiro/specs/*/`, `grep -c SHALL`                                   |
| Steering files                | 6 (`.kiro/steering/`), one of them conditional (`sap.md`, `fileMatch`)                       | `ls .kiro/steering`                                                    |
| Agent hooks                   | 6 (`.kiro/hooks/`): 5 `command` hooks, 1 `prompt` hook (`spec-consistency`)                  | `ls .kiro/hooks`                                                       |
| Custom agents                 | 3 for Kiro CLI (`.kiro/agents/`), the same 3 in the Crew app                                 | `ls .kiro/agents/*.json`, `crew/legacy-bridge-crew/agents/`            |
| Generated MCP servers         | 6 in `generated/` from 4 description formats                                                 | `ls generated`                                                         |
| First measured time-to-MCP    | 14.3 s from a dropped description to the first audited tool call                             | `bridge stopwatch`, recorded in KIRO_LOG.md (Task 8, 2026-11-06)       |
| Development history           | 78 commits from 2026-11-06 to 2026-11-11, restored as full `main` history                    | `git log --oneline backup/history-before-initial-commit \| wc -l`      |

Time-to-MCP is the north-star metric: from dropping a description into `legacy/` to the first audited tool call.
`bridge stopwatch` measures it from the audit log, and the console's build flow shows it on its last card.

## Kiro IDE, CLI, Web and Crew

**Kiro CLI was the main tool.** Everything in KIRO_LOG.md was done in Kiro CLI sessions: specs, steering, hooks,
custom agents and the code. Kiro CLI ran headless too: `kiro-cli` with `--no-interactive` let the `bridge-operator`
agent call a generated MCP server during development (Task 8), the `legacy-generate` and `auditor-review` hooks call
the Interface Analyst and the Auditor headless when a Kiro CLI is installed (`scripts/hooks/legacy-generate.ts`), and
the CI job `auditor-review` in `.github/workflows/ci.yml` installs Kiro CLI and runs the Auditor on pull requests
when a `KIRO_API_KEY` secret exists.

**Sub-agents carried most of the work.** A typical feature went planner, then context-gatherer, then coder, then
the semantic reviewer, then coder again, until the reviewer approved. The `introspect` sub-agent answered questions
about Kiro itself from the kiro.dev documentation (agent format, hooks, powers, Crew manifests), and
general-task-execution sub-agents ran bounded tasks on their own.

**Kiro Crew** is the target of `crew/legacy-bridge-crew/`: a Crew app manifest with the three agents and three
skills (see below). It has no UI bundle, because this repository is built offline and has no front-end build.

**Kiro CLI was the only tool used in this project.** IDE and Web were not used. Everything in KIRO_LOG.md was done in Kiro CLI sessions: specs, steering, hooks, custom agents and the code.

## Custom agents

Three custom agents live in `.kiro/agents/` as JSON for Kiro CLI, with their prompts in `.kiro/agents/prompts/`.
The same three, with the same guarantees, are packaged for Kiro Crew in `crew/legacy-bridge-crew/agents/`.

| Agent               | Job                                                                                                     | Guarantee                                                                                                                                         | Where it ran                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `interface-analyst` | reads `generated/<system>/ir.json`, proposes tool names, descriptions, classifications, field semantics | writes only `enrichment.proposed.json` (strict Zod schema, extra keys refused); never confirms; when in doubt, proposes `critical` and `personal` | Kiro CLI; step `enrich` of the workflow `.kiro/workflows/onboard-legacy-system.workflow.json`; the `legacy-generate` hook |
| `auditor`           | reviews generated tools and Cedar policies against `security.md` and `audit.md`                         | read-only: reports findings, never edits code, policies or confirmations                                                                          | hook `auditor-review`, workflow step `security-review`, CI job `auditor-review`                                           |
| `bridge-operator`   | uses the generated info-record server as a procurement clerk                                            | always passes `bridge_intent`; never approves itself; never retries with other wording after a block                                              | Kiro CLI headless against `generated/inforecord` (Task 8)                                                                 |

**Impact.** The agents made the human step explicit instead of optional. An agent proposes; a person confirms with
`bridge enrich apply --by <person>`, and the audit log records "agent proposed X, bob set Y". The code enforces it:
`packages/generator/test/enrichment.test.ts` "an unconfirmed operation stays critical even when the agent proposes
read", and `field-enrichment.test.ts` "agents cannot confirm". Dogfooding with `bridge-operator` gave the first real
end-to-end result: Kiro CLI called `inforecord_list_purg_info_recd_org_plant_data` and answered "12.400 EUR per 100
PC", and the audit chain grew by the matching entries. It also surfaced two Kiro CLI findings that are recorded in
KIRO_LOG.md: the 3.1 agent loader accepted JSON agents only, and `tools: ["@<server>"]` resolved before the stdio
server connected, so the agent saw no tools until we used `["*"]`.

**Multi-agent review loops.** Beyond our own agents, every larger feature went through the semantic reviewer
sub-agent until it approved. The pre-squash history has eight commits named "review round …" and KIRO_LOG.md records
two more review fix rounds for the privacy core. Three examples where the reviewer found what our tests did not:

- **Four-eyes bypass through tokens** (privacy core, review round 1): a token issued in the console could be used by
  the issuer to approve their own request. Fix: tokens are personal, approvals record `tokenIssuedBy`, the approval
  screen refuses a decision by the issuer. Test: `packages/gatekeeper/test/approval-identity.test.ts`.
- **Salary oracle** (Payroll app, review round 1): for an absolute salary change, the limit verdict and the approver
  count told the agent whether the new amount was above the current, pseudonymised salary. Fix: the agent gets
  identical output for amounts within, above and equal to the current salary (test "an absolute salary tells the agent
  nothing about the limits or the current salary" in `apps/payroll/test/payroll.test.ts`).
- **Auto-approval and a failed dry run** (policy auto-approval, three passes): pass 1 found that the automatic path
  skipped the dry run when the operation had none; pass 2 found that a failed OData check (`ok: false`) counted as
  passed. Fix: a dry run passes only with a recognised success shape. The rule went into `.kiro/steering/security.md`
  rule 2 ("a dry run counts as passed only when it reports success"), and the property test
  `packages/gatekeeper/test/auto-approve.test.ts` "(f7) PBT: an auto-approved write runs only when its dry run reports
  success and no failure" pins it.

The plans and review documents of these loops (23 review documents) were kept in a local `.agents/` folder that is
gitignored and not part of the submission; the fixes and their tests are in the repository.

## Agent hooks

Six hooks in `.kiro/hooks/`: five `command` hooks that run `scripts/hooks/kiro-hook.ts <name>` and one `prompt` hook (`spec-consistency`) that asks the agent to check spec consistency:

| Hook                 | Type & trigger                                                                          | What it does                                                                                                                                                             |
| -------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pre-commit-guard`   | `command`, `PreToolUse` on shell tools                                                  | on `git commit`: runs the submission guard; exit 2 **blocks the commit** on a possible secret, an ignored `.kiro/`, the SAP NW RFC SDK, SAP-original artefacts or a logo |
| `legacy-generate`    | `command`, `PostFileCreate` on `^legacy/[^/]+\.(edmx\|xml\|wsdl\|cpy\|cbl\|cob\|json)$` | runs `bridge generate`, asks the Interface Analyst for proposals (if Kiro CLI exists) and runs the new contract tests                                                    |
| `auditor-review`     | `command`, `PostFileSave` on `generated/*/ir.json` and `*.cedar`                        | asks the Auditor for a review; never blocks                                                                                                                              |
| `cedar-policy-tests` | `command`, `PostFileSave` on `*.cedar` and `*.cedarschema`                              | re-runs the Gatekeeper and app policy tests, including "no write without a second person"                                                                                |
| `audit-log-tests`    | `command`, `PostFileSave` on `packages/audit-log/`                                      | re-runs the hash-chain tests, including the tamper-detection property tests                                                                                              |
| `spec-consistency`   | `prompt`, `PostFileSave` on `\.kiro/specs/.*/requirements\.md$`                         | checks that `tasks.md` and `status.md` in the same spec folder cover every `SHALL` requirement and reports any gaps                                                      |

**How they helped.** The test hooks turned the mandatory properties into a reflex: every save of a `.cedar` file or
of audit-log code re-ran the properties that matter most, so a policy edit that let a principal approve itself would
fail within seconds (the mutation check in Task 4 found exactly that counterexample, `bob approves bob`, in 101 ms).
`legacy-generate` makes the north-star path one action: drop a file into `legacy/`, and the server, the proposals and
the contract tests follow; it fired on the payroll descriptions on 2026-11-07. `pre-commit-guard` protects the
disqualifying cases of the hackathon rules: `.kiro/` must never be gitignored and no secret or SAP-original file may
be committed; its rules are unit-tested in `scripts/test/guard.test.ts`, and the same guard runs in CI (`pnpm guard`).
The decision logic of the hooks (which file triggers which step) is tested in `scripts/test/workflow.test.ts`.

## Spec-driven development

Every component started as a Kiro spec in `.kiro/specs/<component>/`: `requirements.md` in EARS form ("WHEN … THE
Gatekeeper SHALL …"), `design.md`, and `tasks.md` whose first task is always the failing tests, with each task linked
to its requirement numbers. Example: `.kiro/specs/gatekeeper/tasks.md` task 1 is "Failing tests: PBT decision
property, execute property, fail-closed, kill switch, single-use approvals" for requirements 1.1 to 4.3. Test names
carry the requirement ids, e.g. `packages/ir/test/ir.test.ts` "treats operations with unknown classification source
as critical (Req 2.2)".

The 21 spec folders cover the IR, every adapter, the Gatekeeper, the audit log, the PII Guard, the runtime, the
generator, the web screens, the console, both apps, the app kit, and the submission finalization. Two specs are different in kind:

- `.kiro/specs/template-requirements/` holds the requirements of the template as a whole (139 requirements, 10
  acceptance criteria) and `status.md`, which rates each one as met, partial or missing with file and test
  evidence. It was re-checked three times; each check moved ratings in both directions (for example ARCH-05 went from
  met back to partial when a review showed the evidence did not hold).
- `.kiro/specs/app-template/` is the spec template for a new app: ten sections that map onto `app.json`.
  `bridge new app <name> --spec .kiro/specs/<name>/app.json` creates the app from it, so the spec is the input of the
  scaffolding, not only documentation.

**Compared with vibe coding.** The specs made the agent's work checkable. A requirement such as "IF Cedar reports any
evaluation error THEN THE Gatekeeper SHALL deny the request" becomes a test before it becomes code, and `status.md`
says where each requirement stands, so "done" is a claim with evidence instead of a feeling. The specs also kept
scope honest: when React, Vite, Playwright or a PDF library could not be installed offline, the deviation was written
into the spec (e.g. `.kiro/specs/approval-ui/design.md`) instead of silently changing the plan. The cost was speed at
the start of each feature; the gain was that the late rebuild of both apps on the app kit (their hand-written MCP
servers of 971 and 915 lines deleted) ran against an unchanged list of requirements and tests.

## Steering docs

Six files in `.kiro/steering/`: `product.md` (pitch, glossary, language and naming rules), `tech.md` (stack, MCP SDK v2
only, PBT is mandatory for four areas), `structure.md` (repository layout, the adapter contract), `security.md` (11
non-negotiable rules), `audit.md` (audit log rules) and `sap.md`, which is included only for matching files
(`fileMatchPattern: ['packages/adapter-*/**', 'mocks/sap-mock/**', 'apps/procurement/**', 'legacy/**']`), so SAP
rules such as "commit only after approval" and "create a new validity instead of overwriting" were loaded exactly
when the agent worked on SAP code.

**The strategy that mattered most: rules that a test can check.** Every rule in `security.md` names behaviour, and
the closing line asks for a test and a threat-model entry whenever a change touches a rule. Rule 10, "Unknown means
critical", shows how a steering rule shaped generated code:

- The Bridge IR turns any unknown classification into `critical` and treats `classificationSource: "unknown"` as
  `critical` (`packages/ir/src/index.ts`, `effectiveClassification`; tests "turns any unknown classification into
  critical (Req 2.1)" and "treats operations with unknown classification source as critical (Req 2.2)").
- Each parser follows it: unknown SOAP verbs stay critical (`packages/adapter-soap/test/parse.test.ts`), OData
  actions are critical/unknown (`packages/adapter-odata/test/parse.test.ts`), and a COBOL change-record append is
  "critical until a person confirms it" (`packages/adapter-copybook/test/batch.test.ts`).
- The Gatekeeper sends a missing classification to Cedar as `critical` (`packages/gatekeeper/src/policy.ts`), and
  unconfirmed fields count as at least `personal` (`effectiveSensitivity`, PBT in `packages/ir/test/semantics.test.ts`).
- The explanations follow it too: the demo page labels `critical` "denied until a person confirms it", and every
  generated README says a critical operation "is denied until a human adds an explicit policy".

Steering also kept the language consistent. `product.md` requires plain English names; when the first working names
were themed, the steering rule changed and one rename replaced them in code, configuration, generated output, docs
and specs on 2026-11-07, before any public artefact existed (KIRO_LOG.md, "Plain English rename").

## MCP

**MCP extended Kiro while we built it.** `docs/kiro/mcp.json` is the template for a Context7 documentation server;
the agent could not write `.kiro/settings/mcp.json` itself (a permission rule protects it), so a person copied it.
Fetching current docs mattered for MCP SDK v2: probing the SDK showed that `elicitInput` throws on the 2026-07-28
protocol, so the runtime uses `inputRequired` with URL elicitation instead (KIRO_LOG.md, Task 5). The MCP Inspector
CLI checked the servers against a 2025-era client.

**MCP is also the product.** Every generated server and both apps are MCP servers built with the TypeScript SDK v2
(`@modelcontextprotocol/server`), over stdio and Streamable HTTP with audience-bound tokens. Kiro was the first
client: the `bridge-operator` agent (above) and the Kiro MCP configuration in
[docs/demo/recording-checklist.md](demo/recording-checklist.md#kiro-mcp-configuration) connect Kiro to the
procurement and payroll servers. `packages/runtime/test/conformance.test.ts` (`pnpm test:conformance`) checks version
negotiation, tool declarations, errors and Host/Origin/audience checks against `generated/inforecord` and both apps.
What it enabled: a write request from a Kiro chat ends on an approval screen for a second person, and the agent only
ever sees placeholders such as `[[IBAN_20c2]]` for personal data.

## Property-based testing

`.kiro/steering/tech.md` makes PBT mandatory for four areas: codecs (roundtrips), the hash chain (tamper detection),
the Gatekeeper (no write without approval) and the PII Guard (no clear personal value reaches the client or the
chain, placeholders roundtrip, foreign sessions are rejected). 38 test files use `fast-check` with 79 `fc.assert` calls. The properties per
requirement:

| Requirement                                  | Property test                                                                                                                                            |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every write needs a different person         | `packages/gatekeeper/test/gatekeeper.test.ts` "never allows a write without a distinct approver, even with permit-all … – PBT"                           |
| The adapter gets exactly the approved values | `gatekeeper.test.ts` "only invokes the target after approval and with the approved params (PBT)"                                                         |
| A manipulated audit entry is detected        | `packages/audit-log/test/chain.test.ts` "detects any single-character change in any entry (Req 1.4, PBT)", "detects deleted and swapped entries (PBT)"   |
| No personal value reaches the MCP client     | `packages/runtime/test/pii.test.ts` "PBT (a)", with an automated mutation check: with pseudonymisation disabled, PBT (a) finds a counterexample          |
| No clear value in the chain                  | `pii.test.ts` "PBT (d)"; `apps/payroll/test/privacy.test.ts` "no clear master name, IBAN or salary reaches agent-visible output or the chain file (PBT)" |
| Foreign placeholders are refused             | `packages/pii-guard/test/session.test.ts` "PBT (c)"                                                                                                      |
| Codecs roundtrip                             | COBOL numbers (500 runs over all digit counts, scales, signs, DISPLAY/COMP-3/COMP), EBCDIC cp037, XSD values to XML, Bridge IR to JSON                   |
| A read-only app cannot write                 | `packages/runtime/test/app-read-only.test.ts` "no generated write input or principal ever reaches the adapter"                                           |

**Did PBT catch issues unit tests missed?** Yes, and it is worth being exact about what kind.

- **Edge cases nobody wrote down.** The masking property for the approval screen ("the masked form never contains
  the whole value", `packages/pii-guard/test/display.test.ts`) failed with seed 234850848 on a value of only spaces,
  and later on values of only `*` characters. The code was right in both cases; the property was too strict, because
  a value made only of mask characters is indistinguishable from its own mask. We narrowed the property and pinned
  the counterexample as a unit test ("masks whitespace-only values without echoing them (seed 234850848
  counterexample)"). No hand-written unit test had tried those inputs.
- **A non-finite number.** While preparing this write-up, the full test run failed once in the read-only property:
  fast-check generated a price of `Infinity` (seed -2030002091). The audit log uses canonical JSON, which refuses
  non-finite numbers, so no approval can be opened for such a value and the call is refused (fail-closed, nothing
  reaches the adapter). The property now expects that refusal instead of crashing in its own setup. MCP clients send
  JSON, which cannot carry `Infinity`, so this is not reachable from a client, but the property found the path.
- **Proof that the properties bite.** For the security properties we broke the code on purpose and let the property
  find it: dropping `approver != principal.id` from the base policy gave the counterexample "bob approves bob" in 101
  ms; making the Gatekeeper use the retry's parameters gave `{"a":false}` at once; disabling the secret registry or
  the pseudonymisation was caught at once (KIRO_LOG.md, Tasks 4, 9 and 14, and the privacy core). These mutation
  checks are why we trust the green runs.

The behavioural bugs that the semantic reviewer found (above) were then pinned with new properties where a property
fits, such as the auto-approval rule (f7).

## Kiro surprises

Five things that worked differently from what we expected, all sourced from KIRO_LOG.md.

**`elicitInput` throws on the 2026-07-28 protocol** (2026-11-06, Task 5). The MCP SDK v2 `elicitInput` helper looked
like the right way to ask an agent a question mid-call, but probing the SDK showed it throws at runtime on the
2026-07-28 protocol version. The fix was to use `inputRequired` with URL elicitation (`inputRequired.elicitUrl`), so
the agent gets an approval link instead of an inline form. The KIRO_LOG note says "Probed SDK first: `elicitInput`
throws on 2026-07-28 → had to use input_required."

**Node 20's missing `Map.groupBy`** (2026-11-06, Task 2). The first test run failed because Vitest 5 uses
`Map.groupBy`, which does not exist in Node 20. The only fix was to pin Node 22 via `.nvmrc`. This is a silent
incompatibility: nothing at install time warned about it, and the error appeared only on the first `pnpm test`. Every
task description in the repository now starts with the nvm use line as a reminder.

**PBT generated a price of `Infinity`** (2026-11-11, submission packaging). While preparing the submission, the
read-only property in `packages/runtime/test/app-read-only.test.ts` failed with seed -2030002091: fast-check had
generated a price of `Infinity`. Canonical JSON refuses non-finite numbers, so the audit log entry cannot be written
and the call is refused fail-closed. The property now expects that refusal. MCP clients cannot send `Infinity` over
JSON, so this is not reachable from outside, but the property found the code path that the MCP layer masks.

**"bob approves bob" in 101 ms** (2026-11-06, Task 4). To verify that the security properties actually bite, we
dropped `approver != principal.id` from the base Cedar policy on purpose and ran the Gatekeeper property test. The
counterexample "bob approves bob" appeared in 101 ms across 1000 runs. The speed matters: fast-check exhausts the
space of small principals quickly, so a mutation that breaks four-eyes enforcement is detected before the developer
can move to the next line.

**Kiro CLI 3.1 agent loader accepts JSON only** (2026-11-06, Task 8). When the `bridge-operator` agent was first
written as a Markdown file (`.md`), `kiro-cli agent validate` rejected it. The agent loader in CLI 3.1 only accepts
JSON agent files, not Markdown. The same session surfaced a second finding: `tools: ["@legacy-bridge-inforecord"]`
resolves the tool list before the stdio MCP server connects, so the agent sees zero tools. Using `tools: ["*"]`
instead makes the agent wait and pick up the server's tools correctly.

## Kiro Powers

**Our own power:** [power/legacy-bridge](../power/legacy-bridge/README.md) packages Legacy Bridge in the Agent
Plugins format: `plugin.json`, an `mcp.json` that starts the generated info-record server through the real CLI entry
`packages/cli/src/bin.ts`, and five skills: `generate`, `connect-mcp-client`, `new-app`, `operate` and
`security-rules`. The bundled best practices are the repository's non-negotiable rules: `security-rules` carries all
eleven rules of `.kiro/steering/security.md` and the audit rules of `audit.md`, so an agent that installs the power
writes Cedar permits per system, never approves its own writes and treats unconfirmed operations as critical.
`scripts/test/power.test.ts` checks the manifest fields, the skill front matter, that every `bridge` command a skill
names exists in the CLI, that every path in `mcp.json` exists, and that the security skill names every rule of the
steering file, so the power cannot drift from the code silently.

**The Crew app** [crew/legacy-bridge-crew](../crew/legacy-bridge-crew/README.md) is the team-facing package: the
three agents plus the skills `onboard-legacy-system`, `review-pending-approval` and `verify-audit-log`, validated by
`scripts/test/crew.test.ts`.

**Third-party tooling, disclosed.** The photos on the landing and sign-in pages (`packages/web/assets/homepage/`)
were generated with the image generation of the OpenAI Codex CLI, not with Kiro (see
[THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)). The visual design was benchmarked in a loop against public
reference products (documented in [docs/design-system.md](design-system.md)). Runtime libraries are the Cedar WASM
build, the MCP TypeScript SDK v2, Hono, fast-check and Vitest; the pseudonymisation concept was inspired by
watt-mind/pii-guard (Apache-2.0, no code copied).

No third-party Kiro powers were installed during development. The only external Kiro tooling was the Kiro CLI itself.

## Try it

**Live demo:** <https://legacy-bridge.quietdayventures.com/demo> (public demo mode on Render Free tier, no install required).

```bash
pnpm install
pnpm bridge web --port 4747      # then open http://localhost:4747/demo
pnpm demo:walkthrough            # the same path without a browser, every link and asset checked
pnpm check                       # typecheck, lint, tests, submission guard, security scan
```
