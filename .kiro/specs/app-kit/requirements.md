# Requirements: declarative app kit (`@legacy-bridge/runtime`, `src/app/`)

## Introduction

Apps on the Legacy Bridge skeleton are built from one declarative file (`app.json`: targets, tools as steps,
conditions and actions, settings, profile) plus a small rules module. The template turns them into a guarded,
audited MCP server. The app kit is template code: it holds no vocabulary of any example app. Design:
`.kiro/specs/app-kit/design.md`.

## Requirement 1 – The app spec

1. THE runtime SHALL export `AppSpecSchema` (zod/v4) for `app.json` with `specVersion: 1`, `app` (`id`, `version`,
   `title`, `description`, `profile`, optional `system`), `targets`, `policies`, `settings`, `knownValues` and
   `tools`.
2. WHEN a spec is invalid THE runtime SHALL refuse it with a plain-English error that names the spec file and the
   JSON path of every problem.
3. THE spec validation SHALL refuse duplicate tool names, references to unknown targets or settings, `next` tools
   that are not apply tools of the spec, `accepts` kinds that no propose tool sets, and `bridge_intent` as a declared
   field.
4. `loadAppSpec(file)` SHALL resolve every relative path of the spec against the spec file's directory.
5. THE JSON Schema of the spec SHALL be committed as `packages/runtime/app.schema.json`, and a test SHALL fail when
   it drifts from `AppSpecSchema`.

## Requirement 2 – Tools from steps, conditions and actions

1. THE runtime SHALL register every declared tool of kind `operation`, `query`, `propose` or `apply`; apps SHALL NOT
   register tools by hand.
2. THE input of a tool SHALL be declared as a field list and converted to a zod/v4 schema; THE template SHALL add
   `bridge_intent` to every tool.
3. Steps (`read`, `rule`, `require`, `check`) SHALL run in order; each result SHALL be addressable as
   `$steps.<as>`, and `$input`, `$settings`, `$today` and `$checks` SHALL resolve as well.
4. THE condition language SHALL support `eq`, `ne`, `lt`, `lte`, `gt`, `gte`, `in`, `exists`, `all`, `any`, `not`
   and `anyCheck`. Evaluation SHALL be pure and total: unknown references resolve to `undefined` and evaluation
   never throws on data.
5. WHEN a `require` condition is false or a rule calls `reject` THE tool SHALL answer with the plain-English message
   and open no approval.
6. Tool annotations SHALL follow the kind; they are hints only (security rule 7).

## Requirement 3 – Everything through the Gatekeeper

1. THE steps of `query` and `propose` tools SHALL run inside one Gatekeeper call on the app system with
   classification `read` (Cedar permits it, intent and outcome entries are written).
2. EVERY IR call (steps, rules, actions, applies) SHALL go through the operation runner of its target with the
   caller's principal, client and PII session.
3. A `propose` tool SHALL open the write through the runner with the prepared parameters, evidence (`kind` from the
   action, `app: {id, version}`), `requiresSecondApproval`, facts and `requireValidDryRun`, and SHALL handle an
   auto-approved result (`ok`, naming the policies), `pending` (approval link and id, dry-run verdict, next tool), a
   failed dry run (error result with the approval link) and blocked or error results.
4. An `apply` tool SHALL run the approved write by approval id with parameters `{}` only, and WHERE `accepts` is set
   SHALL refuse an approval of the caller whose evidence kind is not accepted, before anything runs.
5. What the agent is told SHALL come from the Gatekeeper's pseudonymised results, never from raw rule values, and
   SHALL pass the caller's PII session once more before it leaves the server.
6. WHERE the spec lists `knownValues` targets THE runtime SHALL register their adapters' known values before any
   app tool runs and SHALL block every app tool while that registration failed (fail-closed).

## Requirement 4 – Rules

1. `defineRules` SHALL declare the rules module; a rule SHALL get a `RuleContext` with `read`, `tryRead`, `today`,
   `settings`, `reject`, `client`, `system`, `maxItems` and placeholder helpers (`isPlaceholder`, `clearOf`,
   `resolve`, `protect`, `pseudonymise`), and never the adapter, the environment, the Gatekeeper or the PII vault.
2. A foreign or unknown placeholder passed to `clearOf` or `resolve` SHALL reject the request.
3. WHEN a spec references a rule that the module lacks THE runtime SHALL refuse to serve it with an error that names
   the rule and the spec file; `unusedRules` SHALL list exported rules no tool uses.

## Requirement 5 – Targets and the base server

1. `createAppFromSpec` SHALL load every target (`loadTarget`), create its adapter through the adapter registry (or
   use a ready adapter or config override per target id) and open the environment with the app's own policies.
2. THE base server SHALL serve the generated tools a target exposes (`reads`, `none` or a list); raw writes SHALL be
   served only when listed and the profile is `read-write`. Several exposing targets SHALL be served on one server.
3. Unknown targets, operations, a read used as a write (or the other way round) and tool name collisions SHALL be
   refused with plain-English errors.

## Requirement 6 – Read-only profile

1. WHERE `app.profile` is `read-only` THE spec validation SHALL refuse `propose` and `apply` tools, and the runtime
   SHALL refuse `expose` lists and `operation` tools that name a write.
2. THE runtime SHALL add the template-owned Cedar policy `app-read-only-<app id>` that forbids `write`, `critical`
   and `autoApprove` in the app's environment, so a permit plus an approval by a different person cannot write.
3. A write attempt in a read-only app SHALL be blocked with that policy id, SHALL never reach the adapter's `invoke`,
   and SHALL leave an intent and an outcome entry.
4. THE runtime SHALL refuse to serve a read-only spec with an environment that lacks the policy.

## Requirement 7 – Shared helpers and HTTP

1. THE runtime SHALL export `toolOk`, `toolFail`, `listItems`, `gateProblem`, `checkLine`, `Check`,
   `ProposalRejected`, `IntentSchema`, `DateSchema` and `ApprovalIdSchema`.
2. `listen(fetch, port, hostname = '127.0.0.1')` and `startAppHttp({ app, principals, port })` SHALL serve an app
   with bearer tokens issued for the audience `bridge:<app system>` only (no token passthrough).
