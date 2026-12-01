---
name: connect-mcp-client
description: Connect Kiro or any other MCP client to a generated Legacy Bridge server, over stdio for one person or over HTTP with an audience-bound bearer token, and run a first audited call.
---

# Connect an MCP client to a generated server

Every tool call goes through the Gatekeeper (Cedar), the PII Guard and the audit log. The client never talks to the
legacy system directly, and the client's token is never forwarded to it.

## Local: stdio, one person

1. Set `LEGACY_BRIDGE_HOME` to the absolute path of the repository checkout. The power's `mcp.json` builds every
   path from it.
2. Set the person the agent works for and their groups. The groups decide which Cedar permits apply:

   ```bash
   export BRIDGE_PRINCIPAL=alice
   export BRIDGE_GROUPS=inforecord-readers     # or inforecord-writers to request writes
   ```

3. Start the SAP mock that `generated/inforecord` talks to, in the repository:

   ```bash
   pnpm --filter @legacy-bridge/sap-mock start
   ```

4. The power's `mcp.json` starts `packages/cli/src/bin.ts serve generated/inforecord`. For another system, copy the
   entry and change the last argument, or use the `mcp.json` snippet that `bridge generate` wrote into
   `generated/<id>/`. Stdout is the MCP channel; the server logs to stderr.

## Remote: HTTP with a token per audience

```bash
pnpm bridge serve generated/<id> --http --port 4800
pnpm bridge token issue --audience bridge:<id> --principal <person> --groups <g1,g2>
```

The token is printed once; only its hash is stored. The endpoint accepts only tokens issued for its own audience
`bridge:<id>`. Put the URL `http://localhost:4800/mcp` and the header `Authorization: Bearer <token>` into the MCP
client. Keep the token in an environment variable, never in a committed file.

## First call

- Pass `bridge_intent` with one plain sentence on why the tool is called. It is recorded, truncated, in the intent
  entry.
- Personal values come back as placeholders such as `[[IBAN_20c2]]`. Use them as they are; they only work in the
  session that minted them.
- A write returns an approval link instead of a result (unless an explicit Cedar `autoApprove` rule permits that
  low-risk write; nothing is auto-approved by default). Ask a different person to open it on the approval screen
  (`pnpm web --port 4747`). After the approval, call the same tool again with `bridge_approval_id`.
- Check the record afterwards:

  ```bash
  pnpm bridge verify
  pnpm bridge stopwatch      # time-to-MCP: from dropped description to first audited call
  ```

## If nothing works

- `⚠ no app policies loaded – every call will be denied (default deny)`: add permits to
  `generated/<id>/policies/<id>.cedar`.
- `Set BRIDGE_PRINCIPAL`: the stdio server refuses to start without the person it acts for.
- Paths not found: check that `LEGACY_BRIDGE_HOME` is set in the environment the MCP client starts servers in.
