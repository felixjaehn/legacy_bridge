---
name: onboard-legacy-system
description: Onboard a legacy system - from an interface description in legacy/ to a guarded, audited MCP server, with Interface Analyst proposals, a human confirmation, contract tests and an Auditor review.
triggers:
  - onboard a legacy system
  - generate an MCP server
  - new interface description
always: false
---

# Onboard a legacy system

The same five steps as the Kiro workflow `.kiro/workflows/onboard-legacy-system.workflow.json` of the repository.
Run every command in the checkout at `$LEGACY_BRIDGE_HOME`.

1. **Generate.** Put the description into `legacy/` (OData `$metadata`, WSDL, `.rfc.json`, copybook; invented test
   data only), then:

   ```bash
   pnpm bridge generate legacy/<file> --system <id>
   ```

   Do not edit generated files by hand. Report the folder and the tools with their classification.

2. **Propose.** Hand `generated/<id>/ir.json` to the `interface-analyst` agent. It writes only
   `generated/<id>/enrichment.proposed.json` and finishes with `pnpm bridge enrich show generated/<id>`.

3. **A human confirms.** Show the proposal summary and ask a person to confirm each operation and each uncertain
   field. Never confirm anything yourself.

   ```bash
   pnpm bridge enrich apply generated/<id> --by <person> --op <operation id>=read|write|critical
   pnpm bridge enrich field generated/<id> --by <person> --op <operation id> --path output.<field> --sensitivity personal
   ```

   Until then the operation stays `critical` and the field at least `personal`.

4. **Contract tests.**

   ```bash
   pnpm vitest run generated/<id>/tests
   ```

   If a test fails, explain why. Do not weaken or delete tests.

5. **Security review.** Ask the `auditor` agent to review `generated/<id>/` and its policies. It lists findings with
   file and line, or says there are none.

Then write the Cedar permits in `generated/<id>/policies/<id>.cedar` and check the result with
`pnpm bridge data map generated/<id>`.
