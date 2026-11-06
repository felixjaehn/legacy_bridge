# Requirements: Generator (`necro summon`) and time-to-MCP

## Requirement 1 – Readable generated server

1. WHEN `necro summon <description>` runs THE generator SHALL write `generated/<system>/` with `ir.json`,
   `necro.config.json`, `policies/<system>.cedar`, `README.md`, `tests/contract.test.ts` and `mcp.json`.
2. THE generator SHALL never overwrite `necro.config.json` or files in `policies/` that already exist (human edits).
3. WHEN the description changed THE generator SHALL report added and removed tools.
4. THE starter policies SHALL permit reads for group `<system>-readers` and write requests for `<system>-writers`;
   critical operations SHALL get no permit (default deny) until a human adds one.
5. THE generated output SHALL be deterministic for the same input (stable snapshot), except timestamps in the
   Book of the Dead.

## Requirement 2 – Generated contract tests

1. THE generated tests SHALL validate the IR and build every tool schema.
2. WHERE a mock is configured THE tests SHALL call every list operation against it and read one entity back by key.
3. THE tests SHALL check (property-based) that walking all pages with any page size returns the same rows as one
   large page.

## Requirement 3 – time-to-MCP

1. WHEN summon runs THE Book of the Dead SHALL get a `summon` event with the description hash, the time the
   description was dropped (file mtime) and the summon time.
2. WHEN the first successful tool call for that description hash happens THE runtime SHALL append a `time-to-mcp`
   event with the seconds since the drop.
3. `necro stopwatch` SHALL list measured times; `necro stopwatch --live` SHALL show a running clock until the next
   time-to-mcp event appears.
