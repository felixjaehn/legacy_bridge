# Spec template: a new app on the Legacy Bridge template (KIRO-02)

Copy this file to `.kiro/specs/<app id>/requirements.md` and answer every section before you write `app.json`. The
answers map one to one onto the app spec, so the spec is a translation of this document, not new design work.
[`app.json`](app.json) next to this file is a complete example (the Parcel desk: lookups and redeliveries against
`generated/parcel-tracking`); it validates against `packages/runtime/app.schema.json`.

Create the app from the finished spec:

```sh
bridge new app <app id> --spec .kiro/specs/<app id>/app.json [--profile read-only]
bridge new app --check <app id>    # template-owned files unchanged? exit 0 / 1
```

Without `--spec`, `bridge new app <app id>` starts from the example. Reference of the spec format:
`.kiro/specs/app-kit/design.md`. Extension points: `docs/skeleton.md`.

## 1. Purpose

- What the app does in one or two sentences, for whom, and what it never does.
- Spec: `app.id` (lower-case letters, digits and dashes; also the package name `@legacy-bridge/<id>`), `app.title`,
  `app.description`, `app.version` (the version of this configuration; recorded with every approval).

## 2. Users and Cedar groups

- Who uses the app (roles), which Cedar group each role is in, and what each role may read, propose and approve.
- Who approves writes. The approver is always a different person than the one who proposed (base policy).
- Spec: `policies` (Cedar files of the app, default deny). The app's own tools (`query`, `propose`) run as reads of
  the app system (`app.system`, default the app id), so every role that uses them needs a read permit on it.

## 3. Targets and connection profiles

- Which legacy systems the app talks to, which description each comes from (`legacy/...`) and the generated server
  (`bridge generate`, `generated/<id>/`).
- Per target: kind (`odata`, `soap`, `rfc`, `copybook`), adapter settings that differ from the generated
  `bridge.config.json` (base URL, service path; secrets only as environment variable names), and which generated
  tools are served as they are (`expose`: `"reads"`, `"none"` or a list).
- Spec: `targets.<id>.dir`, `kind`, `adapter`, `adapterBaseDir`, `expose`.

## 4. Tools: steps, conditions and actions

For every tool: name (snake case, prefixed with the app), title, description for the agent, input fields (type,
pattern, bounds, sensitivity) and the kind:

- `operation`: one operation of a target under a new name and input; optional `after` steps.
- `query`: read-only steps (`read`, `rule`, `require`, `check`) and the answer (`respond`).
- `propose`: steps that check the request, then an `action` that opens an approval for a write of a target.
- `apply`: runs an approved write by approval id; `accepts` lists the evidence kinds it runs.

Write down each step in order and what it stores (`as`), each `require` with its plain-English refusal, and each
traffic-light `check` (green, amber, red) with its condition. Everything that is not a declarative step is a rule in
`src/rules.ts`: name it here, with its input and output.

## 5. Approval and four-eyes rules

- Which writes need one approver and which need two (`action.requiresSecondApproval`, typically
  `{ "anyCheck": "amber" }`).
- Whether a passed dry run is required (`action.requireValidDryRun`) and how its verdict is read (`action.dryRun`).
- What the approver sees as evidence (`action.evidence`) and what the agent is told (`action.texts`,
  `action.agent`).

## 6. Auto-approval facts

- Whether any low-risk write may be approved by a Cedar `autoApprove` permit instead of a person. Never for
  `critical` operations, never above the four-eyes threshold, never without a passed dry run, never while a kill
  switch is on.
- Which facts the permit decides on (`action.facts`, for example an amount, a currency and labels). Facts come from
  the legacy system or the rules, never from the agent's free text.
- Leave this section empty when nothing is auto-approved (the default).

## 7. Data categories and personal data

- Which fields are personal or secret (bank details, names, addresses, ids) and which data subjects they belong to.
- Which targets register their known personal values before any tool runs (`knownValues`).
- Who may see clear values (`readSensitive`, `revealSensitive` permits); everyone else sees placeholders. Declare
  the `sensitivity` of every input field: a field without one counts as `personal` and is recorded only as a
  fingerprint, so mark business identifiers that auditors must read as `internal` or `public`.
- Check the result with `bridge data map`.

## 8. Profile

- `read-write` or `read-only` (`app.profile`). A read-only app has no `propose` or `apply` tools, serves no write
  tool, and the template adds a Cedar forbid so that no permit and no approval can make it write.
  `bridge new app <id> --profile read-only` writes that profile and leaves out write tools.

## 9. Settings and limits

- Thresholds, validity dates and caps the tools use (`settings`, referenced as `$settings.<name>` in steps, texts and
  field bounds). Thresholds are configuration, not code.
- Result caps and rate limits per query that differ from the defaults.
- Optional: a zod `settingsSchema` exported by `src/rules.ts` validates the settings when the app starts.

## 10. Demo data

- Which mock serves the targets in tests and demos (`mocks/...`), the invented test records the scenarios use, and
  the people (principal ids and groups) of the demo. Test data only: no real customer, supplier, price or mail data.
- The scenarios a reviewer runs, each with the expected result (read, refused, pending approval, approved and
  applied).
