# Requirements: Generator (`bridge generate`) and time-to-MCP

## Requirement 1 – Readable generated server

1. WHEN `bridge generate <description>` runs THE generator SHALL write `generated/<system>/` with `ir.json`,
   `bridge.config.json`, `policies/<system>.cedar`, `README.md`, `tests/contract.test.ts` and `mcp.json`.
2. THE generator SHALL never overwrite `bridge.config.json` or files in `policies/` that already exist (human edits).
3. WHEN the description changed THE generator SHALL report added and removed tools.
4. THE starter policies SHALL permit reads for group `<system>-readers` and write requests for `<system>-writers`;
   critical operations SHALL get no permit (default deny) until a human adds one.
5. THE generated output SHALL be deterministic for the same input (stable snapshot), except timestamps in the
   Audit log.

## Requirement 2 – Generated contract tests

1. THE generated tests SHALL validate the IR and build every tool schema.
2. WHERE a mock is configured THE tests SHALL call every list operation against it and read one entity back by key.
3. THE tests SHALL check (property-based) that walking all pages with any page size returns the same rows as one
   large page.

## Requirement 3 – time-to-MCP

1. WHEN generate runs THE Audit log SHALL get a `generate` event with the description hash, the time the
   description was dropped (file mtime) and the generation time.
2. WHEN the first successful tool call for that description hash happens THE runtime SHALL append a `time-to-mcp`
   event with the seconds since the drop.
3. `bridge stopwatch` SHALL list measured times; `bridge stopwatch --live` SHALL show a running clock until the next
   time-to-mcp event appears.

## Requirement 4 – Enrichment by the Interface Analyst, confirmation by a human

1. THE Interface Analyst agent SHALL only write `generated/<system>/enrichment.proposed.json` (tool name, title,
   description, classification, rationale per operation id); the schema SHALL reject any other key.
2. WHILE an operation has no human confirmation THE runtime SHALL treat it as `critical`, whatever the agent proposed.
3. WHEN a person confirms an operation (`bridge enrich apply` or `/assistant`) THE generator SHALL write
   `enrichment.confirmed.json`, set `classificationSource: "confirmed"` in `ir.json`, record "agent proposed X,
   human set Y" in the audit log and refuse agent names as confirmer.
4. IF the operation changes later THEN its old confirmation SHALL be ignored (fingerprint mismatch).
5. WHEN a file is created in `legacy/` THE `legacy-generate` hook SHALL run generate, the Interface Analyst (headless Kiro
   CLI, skipped with a message if missing) and the contract tests.
6. THE workflow `onboard-legacy-system` SHALL chain generate, enrich, human confirmation, contract tests and a
   security review, and SHALL pass the documented recipe checks.
7. THE generator assistant (`/assistant`) SHALL accept a dropped description, show an IR summary, let approvers
   confirm the classification per operation and show the time-to-MCP stopwatch. It SHALL contain no LLM.
