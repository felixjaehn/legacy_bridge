---
name: new-app
description: Create a new app on the Legacy Bridge template from a Kiro spec with bridge new app (app.json plus a rules module), optionally read-only, and keep the template-owned files reproducible with --check and --update.
---

# Build a new app on the template

An app is an `app.json` (targets, settings, policies, and tools as steps, conditions and actions) plus a rules
module. The template registers the tools and runs every step through the Gatekeeper, the PII Guard and the audit
log. An app never calls an adapter, the audit log or Cedar itself; its template-owned architecture test refuses it.
Run every command from the repository root.

## 1. Generate the targets

Each legacy system the app uses is a generated server (see the `generate` skill):

```bash
pnpm bridge generate legacy/<file> --system <id>
```

## 2. Write the spec first

Copy `.kiro/specs/app-template/requirements.md` to `.kiro/specs/<name>/requirements.md` and answer its ten
sections: purpose, users and groups, targets, tools, approval rules, auto-approval facts, personal data, profile,
settings, demo data. Then write `.kiro/specs/<name>/app.json`. The example `.kiro/specs/app-template/app.json` (a
parcel desk on `generated/parcel-tracking`) shows every tool kind. The format is
`packages/runtime/app.schema.json`.

Tool kinds: `operation` and `query` read; `propose` and `apply` write. A write is always proposed, approved by a
different person and then applied with exactly the approved parameters.

## 3. Create the app

```bash
pnpm bridge new app <name> --spec .kiro/specs/<name>/app.json
pnpm bridge new app <name> --spec .kiro/specs/<name>/app.json --profile read-only   # can never write
pnpm install                                                                         # link workspace packages
```

The spec's `app.id` must equal `<name>`. With `--profile read-only` the template leaves out `propose` and `apply`
tools and adds a Cedar forbid on `write`, `critical` and `autoApprove` that no permit or approval can lift.

Files you own: `app.json`, `policies/<name>.cedar`, `src/rules.ts`, `package.json`, `README.md`,
`test/app.test.ts`. Files the template owns: `src/index.ts`, `src/main.ts`, `test/package.test.ts`.

## 4. Implement rules and permits

- Every rule stub in `src/rules.ts` refuses with `Rule <name> is not implemented yet.` until you write it. A rule
  gets reads through the Gatekeeper, the settings, today's date and placeholder helpers, never an adapter.
- `policies/<name>.cedar` starts with comments only, so everything is refused. Add `read` permits for the roles
  that use the app's tools and `write` permits for the writes the proposals open.

## 5. Test and check

```bash
pnpm vitest run apps/<name>
pnpm bridge new app --check <name>     # exit 0: template-owned files match app.json
pnpm bridge new app --update <name>    # re-render template-owned files, add missing starter files
node --import tsx scripts/app-size.ts  # how many lines the app needs, by kind
```

`--check` exits 1 and names the file when someone edited a template-owned file; move the change into `app.json` or
`src/rules.ts`. Exit codes: 0 done, 1 refused or files differ, 2 usage error.
