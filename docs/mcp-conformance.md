# MCP conformance

Legacy Bridge serves MCP with the TypeScript SDK v2 (`@modelcontextprotocol/server` and `@modelcontextprotocol/client`
2.4.0).

## Protocol version

- **Documented version: `2026-07-28`.** A client that negotiates (`versionNegotiation: { mode: 'auto' }` or
  `{ pin: '2026-07-28' }`) gets this revision through `server/discover`.
- **Fallback: `2025-11-25`** (the SDK's `LATEST_PROTOCOL_VERSION`). A client without version negotiation runs the
  2025 `initialize` handshake and gets this revision. Older 2025-era revisions in the SDK's
  `SUPPORTED_PROTOCOL_VERSIONS` are accepted too.

## Suite

`packages/runtime/test/conformance.test.ts`, run alone with `pnpm test:conformance` (and as part of `pnpm test`). CI
runs it as its own job.

It runs the same checks against every kind of server the template produces:

| Subject                                 | How it is built                                                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------- |
| Generated target `generated/inforecord` | `loadTarget` + `createAdapter` + `createBridgeServerFactory`, SAP mock in process     |
| Example app `apps/procurement`          | `createApp()` from its `app.json` and rules, SAP mock (OData + RFC) in process        |
| Example app `apps/payroll`              | `createApp()` from its `app.json` and rules, payroll master file and Payee Check mock |

Transports: streamable HTTP through `createMcpHandler` (in-process fetch, no network) and an in-memory message pipe
to the same `McpServer` that `serveStdio` gets (the stdio-equivalent path; the suite does not spawn a process).

## Checks

| Area          | Check                                                                                                                                                                                                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Version       | A negotiating client gets `2026-07-28`; pinning `2026-07-28` works; a client without negotiation gets `2025-11-25`                                                                                                                                                                                |
| Version       | `initialize` with an unsupported version is answered with a supported one; a request with an unknown `MCP-Protocol-Version` header gets HTTP 400; pinning an unknown version fails to connect                                                                                                     |
| Server info   | Server name and version are present; the `tools` capability is declared (both eras)                                                                                                                                                                                                               |
| tools/list    | Every tool has a unique name matching `^[a-zA-Z0-9_-]{1,64}$`, a description, an `inputSchema` of `type: "object"` whose `required` entries are properties, an `outputSchema` of `type: "object"` if present, and annotations (`readOnlyHint`; `destructiveHint` on tools that are not read-only) |
| tools/list    | The expected tools of the subject are present; the list is the same on both eras and both transports                                                                                                                                                                                              |
| Pagination    | `nextCursor` is followed until the last page; the SDK serves the list as one page and an unknown cursor does not break it                                                                                                                                                                         |
| tools/call    | A valid call returns text content; an unknown tool and invalid arguments end in a JSON-RPC error or an `isError` result; the session keeps working afterwards                                                                                                                                     |
| ping          | Answered on the 2025 revision (the `2026-07-28` revision has no `ping`; the SDK refuses to send it there)                                                                                                                                                                                         |
| HTTP security | A foreign `Host` or `Origin` gets 403; a missing, forged or foreign-audience bearer token gets 401 with `WWW-Authenticate`; the subject's own token is accepted and lists the same tools                                                                                                          |

The suite also unit-tests its tool checker against bad declarations, so a weakened check is noticed.

## Limits

- The suite checks the behaviour the SDK and the runtime are responsible for. It is not the official MCP conformance
  test kit, which needs network access to install.
- Real stdio (a spawned `bridge serve` process) is covered by the CLI tests, not by this suite.
