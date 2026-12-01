---
inclusion: always
---

# Repository structure

```
.kiro/            specs, steering, hooks, agents, workflows, settings/mcp.json  (never gitignored!)
packages/
  ir/               Bridge IR: the shared intermediate model (Zod) + JSON Schema export
  audit-log/        hash-chained audit log, verify, daily anchor, PII vault (crypto-shredding)
  gatekeeper/       Cedar evaluation, approval state machine, kill switch
  pii-guard/        reversible pseudonymisation (placeholders), detectors, session-bound mapping in the PII vault
  runtime/          generic MCP server: IR + adapter -> tools, always wrapped by Gatekeeper + Audit log
  generator/        `bridge generate`: writes generated/<name>/ (ir.json, tools, contract tests, README), data map
  adapter-odata/    OData V2/V4 $metadata parser + HTTP adapter (CSRF, paging)
  adapter-soap/     WSDL 1.1 / XSD parser + SOAP adapter
  adapter-rfc/      RFC/BAPI signature parser + transport interface (mock in repo, SDK local only)
  adapter-copybook/ COBOL copybook parser + fixed-length record codec (COMP-3, OCCURS, REDEFINES)
  cli/              `bridge` command (generate, serve, verify, block, release, ir validate, data map, new app)
  web/              approval screen, auditor view, generator assistant (server-rendered hono/jsx + small vanilla JS;
                    React + Vite were planned but cannot be installed offline, see .kiro/specs/approval-ui/design.md)
  ui-kit/           design tokens and shared components (audit mode + dark mode)
mocks/              sap-mock (OData + RFC), parcel-tracking (SOAP), cobol-batch (GnuCOBOL)
apps/               procurement, payroll – the two Skeleton Crew applications (public package APIs only)
power/legacy-bridge/ Kiro Power "legacy-bridge" (Agent Plugins format: plugin.json, mcp.json, skills/)
crew/legacy-bridge-crew/ Kiro Crew app (app.json manifest, agents/, skills/; no UI bundle; not an apps/* app)
legacy/             drop folder for interface descriptions (triggers the legacy-generate hook)
generated/          output of `bridge generate` – readable, committed, reviewed
docs/               architecture, threat model, write-up (docs/write-up.md), app guide, demo script
scripts/            setup, submission guard, security scan, hook runners, demo walkthrough, app-size
```

## Adapter contract (the skeleton)

A new legacy system type needs exactly three functions:

| Function            | Purpose                                              |
| ------------------- | ---------------------------------------------------- |
| `describe()`        | parse the description and return Bridge IR           |
| `invoke(op, input)` | call the legacy system, return typed data            |
| `dryRun(op, input)` | side-effect-free check run, if the target offers one |

Optional fourth hook: `knownValues()` lists personal values per data subject for the PII Guard.
Adapters never talk to the audit log, Cedar or the PII Guard directly – the runtime wraps every call.
Extension points for apps are listed in `docs/skeleton.md`.
