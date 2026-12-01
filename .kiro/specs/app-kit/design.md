# Design: declarative app kit

Code: `packages/runtime/src/app/` (exported from `@legacy-bridge/runtime`). Tests: `packages/runtime/test/app-*.test.ts`
with the fixture apps in `packages/runtime/test/fixtures/` (`stock-desk`: read-write, `stock-viewer`: read-only).

| File            | Contents                                                                                                                                |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `spec.ts`       | `AppSpecSchema`, `parseAppSpec`, `loadAppSpec`, `appSystem`, `appSpecJsonSchema`                                                        |
| `conditions.ts` | references, value expressions, conditions, interpolation (pure, total)                                                                  |
| `fields.ts`     | field list -> zod/v4 (`fieldsToZod`), `fieldSensitivity`                                                                                |
| `results.ts`    | `toolOk`, `toolFail`, `listItems`, `gateProblem`, `checkLine`, `Check`, `ProposalRejected`, input schemas, `isIsoDate`, `signedPercent` |
| `rules.ts`      | `defineRules`, `Rule`, `RuleContext`, `ResolvedValues`                                                                                  |
| `engine.ts`     | `createAppServerFactory`, `readOnlyPolicy`, `readOnlyPolicyId`, `referencedRules`, `unusedRules`                                        |
| `create.ts`     | `createAppFromSpec`                                                                                                                     |
| `http.ts`       | `listen`, `createAppHttp`, `startAppHttp`, `appAudience`                                                                                |

## 1. The spec (`app.json`)

```jsonc
{
  "$schema": "../../packages/runtime/app.schema.json",
  "specVersion": 1,
  "app": {
    "id": "orders", // package @legacy-bridge/<id>; same name rule as `bridge new app`
    "version": "1.0.0", // recorded in every approval's evidence as evidence.app
    "title": "Orders app",
    "description": "...",
    "profile": "read-write", // or "read-only" (section 6)
    "system": "orders", // optional Cedar/audit system of the app's own tools (default: id)
    "approvalUrl": "http://localhost:4747", // optional approval screen; BRIDGE_APPROVAL_URL overrides it
  },
  "targets": {
    "erp": {
      "dir": "../../generated/erp", // generated server (bridge generate), relative to app.json
      "kind": "odata", // optional: must match the IR system kind
      "adapter": { "baseUrl": "..." }, // merged over the generated bridge.config.json adapter settings
      "adapterBaseDir": ".", // optional: where the adapter resolves files and modules (default: dir)
      "expose": "reads", // "reads" | "none" (default) | ["tool", ...]: generated tools served as they are
    },
  },
  "policies": ["policies/orders.cedar"], // only these app policies (plus base) are loaded, not the starter ones
  "settings": { "limit": 0.1 }, // thresholds and limits: configuration, not code
  "knownValues": ["erp"], // targets whose Adapter.knownValues() are registered first (fail-closed)
  "tools": [],
}
```

`parseAppSpec` validates the shape and cross references (section 7 of the requirements) and reports
`<file> is not a valid app spec. Fix these entries and try again:` followed by one `- <json path>: <problem>` line
per issue. `app.schema.json` is `z.toJSONSchema` of the spec (input side); regenerate it with
`UPDATE_SCHEMA=1 pnpm vitest run packages/runtime/test/app-spec.test.ts`, then `pnpm format`.

## 2. Tools

Common fields: `name` (snake case), `title`, `description` (`{$settings.x}` is filled in), `placeholderNote`
(appends the runtime's placeholder note), `input` (field list, not for `apply`).

Fields: `{ name, type: string|number|integer|boolean|date|enum|array|object, description, pattern, min, max, enum,
items, fields, optional, default, sensitivity }`. `min`/`max` are lengths for strings, values for numbers, item
counts for arrays, and may be `"$settings.<name>"`. `date` is a calendar date as `YYYY-MM-DD` (`2026-02-30` is
refused at the input; rules can use `isIsoDate` for dates they compute). `sensitivity` goes to the local Gatekeeper
step, one value per top-level field. A field without `sensitivity` counts as `personal` (unconfirmed means at least
personal, security rule 11), so the intent entry holds only a keyed fingerprint of it unless the value consists of
placeholders only. Declare `internal` or `public` for business identifiers that auditors must read in clear. A
sensitivity declared on an array or object covers its nested fields unless one of them declares a stricter one; an
undeclared container takes the strictest of its nested fields.

| kind        | Fields                                                                 | What the template does                                                                                                                                       |
| ----------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `operation` | `target`, `operation`, `params?`, `after?`, `respond?`                 | runs one IR **read** through the runner (`params` maps the input, default: the input), then the `after` steps with `$steps.result` = the Gatekeeper's result |
| `query`     | `steps`, `output?`, `respond?`                                         | runs the steps inside one local Gatekeeper read of the app system; `output` (default: all step results) is the value that goes through the Gatekeeper        |
| `propose`   | `steps`, `action`                                                      | runs the steps inside one local Gatekeeper read, then opens the write of `action` through the runner                                                         |
| `apply`     | `target`, `operation`, `accepts?`, `done?`, `showData?`, `structured?` | runs the approved write by approval id with `{}` as parameters                                                                                               |

An `operation` tool cannot serve a write: it has no approval id input, so an approved write could never be finished
through it. `validateWiring` refuses it and points to a `propose` tool plus an `apply` tool. Writes always take that
pair.

### Steps

- `{ "read": { "target", "operation", "params", "as" } }`: an IR read through the runner (throws on failure).
- `{ "rule": "<name>", "as"? }`: a rule of the rules module, `(ctx, input, steps) => value`.
- `{ "require": { "that": <condition>, "otherwise": "text with {$input.x}" } }`: rejects with the text.
- `{ "check": { "id", "label", "when"?, "status", "reason", "otherwise"?: { "status", "reason" } } }`: adds a check
  to `$checks` when `when` holds (default: always), else the `otherwise` check if given.

### Expressions and conditions

A value expression is a literal, a whole `$` reference (`$input.items[0].sku`, `$steps.prepared.params`,
`$settings.limit`, `$today`, `$checks`), an array or object of expressions (mapped), or one function object:
`{"$literal": x}`, `{"$number": e}` (0 when not a finite number), `{"$string": e}`, `{"$join": [e, sep]}`,
`{"$if": [condition, then, else]}`, `{"$count": e}`, `{"$concat": [e, ...]}` (one list; lists are spread, missing
values skipped, e.g. a rule's checks followed by `$checks`) and `{"$merge": [e, ...]}` (one object; later keys win,
keys whose value is missing are left out, e.g. `$checks` plus a rule's optional evidence parts). Only own properties
are followed, so `constructor` or
`__proto__` resolve to `undefined`.

Conditions: `true`/`false`, `{eq|ne|lt|lte|gt|gte|in: [a, b]}`, `{exists: a}`, `{all: [...]}`, `{any: [...]}`,
`{not: c}`, `{anyCheck: "green|amber|red"}`. `eq`/`ne`/`in` compare structurally; `lt`... compare two numbers or two
strings (ISO dates compare as text) and are false otherwise. A malformed condition is false. Texts interpolate
`{$ref}`: nothing for `undefined`/`null`, lists joined with `, `, objects as JSON.

Roots per place: steps, `output` and `action`: `input`, `steps`, `checks`, `settings`, `today`. `respond`: `input`,
`settings`, `today`, `result` (the Gatekeeper's result), `item` in `lines`. Propose texts: `input`, `settings`,
`today`, `view` (the agent view from the Gatekeeper's result), `gate` (`approvalId`, `approvalUrl`, `policies`,
`documentNumber`, `correlationId`), `dryRun` (the pseudonymised dry-run result). Apply: `settings`, `data`, `gate`.

### `respond` (query, operation)

`{ text?, lines?: { each, line, empty? }, rule?, structured? }`. With `rule`, the rule gets
`(ctx, input, { result })` and returns `{ text, structured? }`. Otherwise the text is `text` plus one `line` per item
of `each` (or `empty`); without both it is the JSON of the result (operation: plus `[audit <id>]`). `structured`
defaults to the result (an array becomes `{ items }`).

### `action` (propose)

| Field                    | Meaning                                                                                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `target`, `operation`    | the write operation (must not be a read)                                                                                          |
| `kind`                   | evidence kind; set as `evidence.kind`, matched by `apply.accepts`                                                                 |
| `params`                 | expression that must resolve to an object (the approval's parameters)                                                             |
| `evidence`               | expression (default `{ checks }`); the template adds `kind` and `app: { id, version }`                                            |
| `facts`                  | business facts for Cedar autoApprove rules, computed by rules from target-system data                                             |
| `requiresSecondApproval` | condition or expression (default false)                                                                                           |
| `requireValidDryRun`     | open no approval if the dry run fails (Gatekeeper)                                                                                |
| `checks`                 | the approver's checks (default `$checks`)                                                                                         |
| `next`                   | apply tool named in the agent text                                                                                                |
| `agent`                  | `checks` (default: the checks), `lines`, `view` (merged into the structured result), `withholdApproverCount`, `checksDetail: full | summary`, `hideChecks` (ids left out of the text) |
| `dryRun`                 | `field` (default `dryRun`), `passedWhen`, `passed`, `failed`, `messages`, `messagesField`, `messageLine`, `failedHint`            |
| `texts`                  | `pending`, `secondApprover`, `withheldApprover`, `checksHeading`, `autoApproved`, `rejected`, `notOpened`                         |

Without `passedWhen` a dry run passed only with a recognised success shape (`wouldSucceed: true`, `valid: true` or
`ok: true`) and no failure marker, the same rule the Gatekeeper uses.

Pending text, in order: `pending` (left out when the dry run failed), the approver line (`withheldApprover` when the
count is withheld, `secondApprover` when two are needed), `agent.lines`, the dry-run line (`passed`/`failed`) with
one `messageLine` per message, `checksHeading` and the check lines, `Approval screen: <url>`, `approval id: <id>`,
then `When it is approved, call <next> with approvalId="<id>". Do not approve it yourself.` or `failedHint`.
Structured: `status: pending`, `approvalId`, `approvalUrl`, `requiresSecondApproval` (unless withheld), the dry-run
field and messages, `checks`, then the agent view. A failed dry run is an error result with the same content.

Auto-approved (`ok`): `autoApproved` text, `Document number: …`, the checks, `[audit <id>]`; structured `status: ok`,
`autoApprovedBy`, `documentNumber`, `correlationId`, `checks`, agent view. Local rejection:
`<rejected>: <message>` (default `Proposal rejected`); blocked or error from the write: `<notOpened>: <problem>`.

### `apply`

`accepts` is required as soon as more than one tool can open an approval for the apply tool's operation (two
`propose` tools for it, or a `propose` tool next to the raw write in `expose`): `parseAppSpec` reports
`tools[i].accepts: <tools> can all open an approval for <operation>; set "accepts" ...`. With a single opener it may
be left out. With `accepts`, an approval of the caller for this operation whose `evidence.kind` is not accepted is refused before
anything runs: `Approval <id> was not opened by <propose tools>, so it is not executed. Propose the change with …`.
Otherwise the runner executes the approved parameters. `ok`: `done` text (default
`Executed. Document number: {$gate.documentNumber}`), the data as JSON when `showData`, `[audit <id>]`; structured
`status`, `documentNumber`, the `structured` mapping (over `$data`), `correlationId`. `pending`:
`Still waiting for approval. …`. Blocked or error: the Gatekeeper problem plus
`Do not retry with different wording; ask a human to review the approval.`

## 3. Rules

`export default defineRules({ name: (ctx, input, steps) => value })`. `RuleContext`: `read(target, operation,
params)` (throws `Could not read <operation>: <problem>`), `tryRead` (returns `{ ok, data } | { ok: false, problem }`),
`today()`, `settings`, `reject(message)`, `client`, `system(target)` (IR system id), `maxItems(target, operation)`
(IR `maxItems` of the first array input), and `pii`: `isPlaceholder`, `clearOf`, `resolve` (a foreign or unknown
placeholder throws `ProposalRejected`), `protect(value, fallbackLabel, subject)`, `pseudonymise(value, label,
subject?)`. Rules get no adapter, environment, Gatekeeper or vault. A rule that throws `ProposalRejected` rejects the
request; any other error is reported as the tool error.

Rules only read. `read` / `tryRead` on a write operation is refused before the Gatekeeper is asked (no approval, no
audit entry, no adapter call) with `<operation> is a write operation, and rules can only read. Not executed. ...`.

What the template guarantees for personal values, whatever a rule returns: every clear value a rule obtained through
`pii.clearOf` / `pii.resolve` during the request is recorded (`ResolvedValues`) and masked again with its own
placeholder in everything the agent is told (text and structured content, as a whole value or inside a text). This
covers numbers, which the PII session does not track. The engine also masks the message of any error a step throws
inside the local Gatekeeper read before the Gatekeeper records it, so a rejection such as "The salary 48213 is
above the limit" reaches neither the agent nor the Audit log in clear. Placeholders, UUIDs and the approval screen's
base URL are masked only as a whole token, so the masking cannot break the approval URL. A resolved value inside any
other URL host or port, ISO date or timestamp is masked (fail-closed), because the masking cannot tell whether a rule
wrote it there. Values shorter than three characters are too generic to
recognise and are skipped, like in the PII Guard. A value a rule **computes** (a sum, a delta, a reformatted
amount) was never behind a placeholder and cannot be recognised: rules mint those with `pii.pseudonymise(value,
label, subject)` (the payroll rules do this for new salaries and totals). Proven by
`packages/runtime/test/app-privacy.test.ts` (PBT).

## 4. Server assembly (`createAppServerFactory`)

1. `validateWiring` refuses (one message listing every problem, naming the spec file): missing targets, a kind
   mismatch, unknown operations, reads used as writes and writes used as reads, `operation` tools on a write, writes
   in a read-only app, missing
   rules, settings that fail the optional `settingsSchema`, and a read-only spec without its policy.
2. Base server: `createBridgeServerFactory` for the first target with its exposed operations (possibly none), named
   after the app id; the exposed operations of further targets are added with `createOperationTools`, which was
   refactored out of `createBridgeServerFactory` without behaviour change. Tool name collisions are refused.
3. Per identity: one PII session (`env.piiGuard.session(principal.id)`) is used for the local step, every runner call
   and the final pass; one runner per target.
4. Every declared tool first waits for the known-values registration of `knownValues` targets (fail-closed).
5. `query`/`propose`: the steps run inside `env.gatekeeper.execute` with `system = app.system ?? app.id`,
   `tool = <tool name>`, `classification: 'read'`, the input (without `bridge_intent`) as parameters and the field
   sensitivities. A thrown error becomes an `error` outcome and the tool answers with its message.
6. `propose` uses the raw prepared values (parameters, evidence, facts, approver count) for the approval, and the
   agent part (checks, lines, view, withhold flag) from the Gatekeeper's pseudonymised result.
7. Every agent-facing text and structured result passes `pii.pseudonymise` of the caller's session and then
   `toolOk`/`toolFail` (secrets scrubbed); finally the clear values the request's rules resolved are masked again
   (section 3).

## 5. `createAppFromSpec`

`createAppFromSpec({ specFile, rules?, home?, approvalBaseUrl?, today?, adapters?, settingsSchema? })` returns
`{ factory, env, spec, specFile, targets }`. Adapters come from the runtime registry (`createAdapter`). The runtime
cannot import `@legacy-bridge/adapters` (it depends on the runtime), so an app imports it once for its side effect
before calling `createAppFromSpec`. `adapters[targetId]` is either a ready `Adapter` (tests) or settings merged over
the target's adapter config (injected `fetch`, RFC `transport`, `baseUrl`). The adapter config is
`mergeAdapterConfig(generated bridge.config.json adapter, app.json target adapter, override)`: nested plain objects
merge key by key (an override of `batchInput.file` keeps the generated `batchInput.copybook` and `stamp`), anything
else (arrays, functions, class instances) replaces the value below it, `undefined` changes nothing, own keys only
(`__proto__` ignored). Tested in `packages/runtime/test/app-helpers.test.ts`. The approval URL is
`approvalBaseUrl`, else `BRIDGE_APPROVAL_URL`, else `app.approvalUrl`, else `http://localhost:4747`.

## 6. Read-only profile

- Spec: no `propose`/`apply` tools.
- Engine: no exposed or `operation` write; the environment must contain `app-read-only-<app id>`.
- `createAppFromSpec` adds the template-owned policy
  `@id("app-read-only-<id>") forbid (principal, action in [Action::"write", Action::"critical", Action::"autoApprove"], resource);`
  It covers every system of the app's environment (the environment belongs to this app), type-checks against
  `schema.cedarschema`, and a forbid always wins over any permit or approval.
- Proof: `packages/runtime/test/app-read-only.test.ts` (blocked with the policy id, no `invoke`, intent + outcome
  entries, a PBT over random write parameters, principals, groups and approvals).

## 7. HTTP

`listen(fetch, port, hostname = '127.0.0.1')` -> `{ port, close }`. `createAppHttp({ app, principals })` issues one
token per principal for the audience `bridge:<app system>` (`appAudience`) and returns the guarded fetch handler
(`createHttpFetch`: host/origin checks, bearer for this audience only). `startAppHttp({ app, principals, port })`
listens on 127.0.0.1 and returns `{ url, port, audience, tokens, close }`.

## 8. How the example apps map onto the kit

Procurement (FEAT-004) and payroll (FEAT-005) are rebuilt on this kit. The behaviours their servers have today and
the kit feature that carries each one:

| Behaviour today                                                               | In the kit                                                                                                |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| local Gatekeeper step on the app system (`procurement`, `payroll-app`)        | `query`/`propose` local read, `app.system`                                                                |
| base server with the read operations of one target, raw writes hidden         | `expose: "reads"` / `"none"`                                                                              |
| price comparison, employee search (text built from results)                   | `query` with rule steps and `respond.rule`                                                                |
| proposals computing params, checks, evidence, approver count, facts           | `rule` step returning them, `action` mapping `$steps.<as>.*`                                              |
| auto-approved purchase order (`ok`, policy names, document number)            | propose `ok` branch, `texts.autoApproved`, `$view` / `$gate.policies`                                     |
| TESTRUN passed/failed text, messages, `testRun`/`testRunMessages`             | `dryRun.passedWhen`, `passed`/`failed`, `messages`, `messageLine`, `field`, `messagesField`, `failedHint` |
| `requireValidDryRun` for batch-input writes                                   | `action.requireValidDryRun`                                                                               |
| `procurement app checks` heading, TESTRUN check hidden in text                | `texts.checksHeading`, `agent.hideChecks`                                                                 |
| payroll agent view vs approver view, withheld approver count, check summaries | `agent.checks`, `agent.lines`, `agent.view`, `agent.withholdApproverCount`, `checksDetail: summary`       |
| apply only for approvals of the proposal tools (`EVIDENCE_KINDS`)             | `action.kind` + `apply.accepts`                                                                           |
| known values registered first, fail-closed                                    | `knownValues`                                                                                             |
| PII session reuse, `clearOf`, `protect`, `pseudonymiseValue`                  | one session per identity, `RuleContext.pii`                                                               |
| read purchase order with RETURN errors                                        | `operation` with `params` mapping and `after` rule + `require`                                            |
| `recordCount` in the apply result                                             | `apply.structured: { "recordCount": { "$number": "$data.recordCount" } }`                                 |
| limits in tool descriptions and input bounds                                  | `{$settings.x}` in descriptions, `max: "$settings.x"`                                                     |

Differences the rebuild has to accept: query texts are built from the Gatekeeper's pseudonymised result (today the
price comparison text uses the raw value); every app tool waits for the known-values registration (today payroll's
apply does not); the purchase-order `pending` result also carries `requiresSecondApproval` unless withheld; derived
numbers in descriptions (for example a percentage) need their own setting.

Payroll (FEAT-005) needed one kit change: the deep adapter-config merge above (tests and the demo point the copybook
target at their own master and batch-input files). Its derived number is handled by the setting
`salaryLimitPercent` (10) instead of the fraction 0.1, and its token audience became `bridge:payroll-app`.

## 9. `bridge new app` and the architecture check

`bridge new app <name> [--spec <app.json>] [--profile read-only|read-write]` (`packages/cli/src/new-app.ts`, render
functions in `packages/cli/src/app-template.ts`, exported from `@legacy-bridge/cli`) creates `apps/<name>/` from a
spec. Without `--spec` the example `.kiro/specs/app-template/app.json` is the starter (id, title, policy file and the
tool-name prefix replaced). Relative paths of a copied spec (`targets.*.dir`, `adapterBaseDir`, `$schema`) are
rebased so they still name the same files from the app folder. `--profile read-only` writes the profile and leaves
out `propose` and `apply` tools (reported).

Files are either template-owned or starters:

- Template-owned (`TEMPLATE_FILES`): `src/index.ts` (identical for every app; `createApp(options)` calls
  `createAppFromSpec` with `app.json` and `src/rules.ts`, re-exports the rules module's named exports and passes its
  optional `settingsSchema`), `src/main.ts` (identical for every app: the stdio entry point, `pnpm start`, reads
  `BRIDGE_PRINCIPAL`, `BRIDGE_GROUPS`, `BRIDGE_HOME`, `BRIDGE_APPROVAL_URL`) and `test/package.test.ts` (calls
  `checkAppBoundary(appDir, { indexSha256 })`).
  `bridge new app --check <name>` re-renders them from `app.json` and exits 1 naming each differing file;
  `--update <name>` re-writes them and adds missing starter files.
- Starters, written only when missing and then owned by the app: `app.json`, the policy files of `spec.policies`
  (default deny with commented examples), `src/rules.ts` (one stub per referenced rule that throws
  `ProposalRejected('Rule <x> is not implemented yet.')`), `package.json` (with the `start` script), `README.md`,
  `test/app.test.ts`.
  `package.json` is a starter because apps add their own dependencies (mocks for demos, zod, test tools); its
  invariants are checked by `checkAppBoundary` instead.

`checkAppBoundary` lives in `@legacy-bridge/runtime` (every app depends on it), so apps need no dependency on the
CLI. The rendered test holds the SHA-256 of the rendered `src/index.ts`; the test file itself is covered by
`--check`. All rendered files are in prettier format (`formatJson` reproduces prettier's JSON layout, checked by a
property-based test against prettier).
