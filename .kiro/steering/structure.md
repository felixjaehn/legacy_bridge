---
inclusion: always
---

# Repository structure

```
.kiro/            specs, steering, hooks, agents, workflows, settings/mcp.json  (never gitignored!)
packages/
  ir/               Necro-IR: the shared intermediate model (Zod) + JSON Schema export
  book-of-the-dead/ hash-chained audit log, verify, daily anchor, PII vault (crypto-shredding)
  gatekeeper/       Cedar evaluation, approval state machine, kill switch
  pii-guard/        reversible pseudonymisation (placeholders), detectors, session-bound mapping in the PII vault
  runtime/          generic MCP server: IR + adapter -> tools, always wrapped by Gatekeeper + Book of the Dead
  generator/        `necro summon`: writes generated/<name>/ (ir.json, tools, contract tests, README), data map
  adapter-odata/    OData V2/V4 $metadata parser + HTTP adapter (CSRF, paging)
  adapter-soap/     WSDL 1.1 / XSD parser + SOAP adapter
  adapter-rfc/      RFC/BAPI signature parser + transport interface (mock in repo, SDK local only)
  adapter-copybook/ COBOL copybook parser + fixed-length record codec (COMP-3, OCCURS, REDEFINES)
  cli/              `necro` command (summon, haunt, verify, exorcise, ir validate, data map, new app)
  web/              approval screen, auditor view, generator assistant (server-rendered hono/jsx + small vanilla JS;
                    React + Vite were planned but cannot be installed offline, see .kiro/specs/approval-ui/design.md)
  ui-kit/           design tokens and shared components (spooky + serious audit mode)
mocks/              ghost-sap (OData + RFC), haunted-post (SOAP), cobol-batch (GnuCOBOL)
apps/               price-ghost, payroll-phantom – the two Skeleton Crew applications (public package APIs only)
power/              Kiro Power "necro-bridge" (Agent Plugins format)
legacy/             drop folder for interface descriptions (triggers the summon hook)
generated/          output of `necro summon` – readable, committed, reviewed
docs/               architecture, threat model, write-up, build-your-own
scripts/            setup, submission guard, hook runners
```

## Adapter contract (the skeleton)

A new legacy system type needs exactly three functions:

| Function            | Purpose                                              |
| ------------------- | ---------------------------------------------------- |
| `describe()`        | parse the description and return Necro-IR            |
| `invoke(op, input)` | call the legacy system, return typed data            |
| `dryRun(op, input)` | side-effect-free check run, if the target offers one |

Optional fourth hook: `knownValues()` lists personal values per data subject for the PII Guard.
Adapters never talk to the Book of the Dead, Cedar or the PII Guard directly – the runtime wraps every call.
Extension points for apps are listed in `docs/skeleton.md`.
