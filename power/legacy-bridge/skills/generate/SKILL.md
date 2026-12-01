---
name: generate
description: Turn a legacy interface description (OData $metadata, WSDL, RFC/BAPI signature JSON, COBOL copybook) into a guarded MCP server in generated/<system>/, review it and let a human confirm classifications and field sensitivity.
---

# Generate a guarded MCP server from a legacy description

Use this when the user drops or names an interface description and wants MCP tools for it. Run every command from
the Legacy Bridge repository root (`$LEGACY_BRIDGE_HOME`). `pnpm bridge …` and
`node --import tsx packages/cli/src/bin.ts …` are the same command.

## 1. Put the description into `legacy/`

| Input           | File                          |
| --------------- | ----------------------------- |
| SAP OData V2/V4 | `$metadata` (`.edmx`, `.xml`) |
| SOAP            | WSDL 1.1 with XSD (`.wsdl`)   |
| SAP RFC/BAPI    | signature JSON (`.rfc.json`)  |
| COBOL           | copybook (`.cpy`)             |

Use invented test data only. Never commit SAP-original `$metadata` or the SAP NW RFC SDK; originals belong in
`legacy/sap-original/`, which is gitignored.

In the repository, the Kiro hook `.kiro/hooks/legacy-generate.json` runs steps 2 and 3 by itself when a new file
appears in `legacy/`.

## 2. Preview, then generate

```bash
pnpm bridge generate legacy/<file> --system <id> --dry
pnpm bridge generate legacy/<file> --system <id> [--base-url <url>] [--service-path <path>] [--api-key-env <VAR>]
```

The output in `generated/<id>/` is meant to be read and committed: `ir.json`, starter Cedar policies in
`policies/`, `bridge.config.json`, contract tests in `tests/`, a README and an `mcp.json` client snippet. Humans own
`policies/` and `bridge.config.json`; `bridge generate` never overwrites them. Credentials are only named here
(`--api-key-env`), never written.

## 3. Review what was generated

```bash
pnpm bridge ir validate generated/<id>/ir.json
pnpm bridge data map generated/<id>
pnpm vitest run generated/<id>/tests
```

- Every operation whose classification nobody confirmed counts as `critical` (unknown means critical).
- Every field whose sensitivity nobody confirmed counts as at least `personal`.
- Ask the Interface Analyst agent for proposals. It writes only `generated/<id>/enrichment.proposed.json` and never
  confirms anything. Then show the comparison:

```bash
pnpm bridge enrich show generated/<id>
```

## 4. A human confirms, one operation and one field at a time

Never confirm on the user's behalf. Show the user the commands; the person who runs them is recorded in the audit
log as "agent proposed X, human set Y".

```bash
pnpm bridge enrich apply generated/<id> --by <person> --op <operation id>=read|write|critical [--op ...] [--naming]
pnpm bridge enrich field generated/<id> --by <person> --op <operation id> --path output.<field> [--category <c>] [--sensitivity <s>]
```

There is no "confirm all". The generator assistant at `http://localhost:4747/assistant` (`pnpm web`) offers the
same confirmations in the browser for approvers.

## 5. Allow what should be allowed

Nothing runs until a Cedar policy permits it (default deny). Edit `generated/<id>/policies/<id>.cedar`: `read`
permits for the groups that may read, `write` permits for the groups that may request writes. Every write still
waits for a different person. Then continue with the `connect-mcp-client` skill.
