# Requirements: MCP runtime (`necro haunt`)

## Introduction

The runtime turns a Necro-IR document plus an adapter into an MCP server. The Gatekeeper and the Book of the Dead are
built in and cannot be switched off.

## Requirement 1 – Tools from IR

1. THE runtime SHALL register one MCP tool per IR operation with the operation's tool name, title, description and an
   input schema derived from the IR.
2. EVERY tool SHALL accept an optional `necro_intent` (why the agent calls it, recorded in the audit log); write and
   critical tools SHALL also accept an optional `necro_approval_id`.
3. THE runtime SHALL set `readOnlyHint`/`destructiveHint` annotations from the classification as UI hints only.
4. WHERE an operation supports paging THE result SHALL contain `nextCursor` when more data exists, and results SHALL be
   capped at `maxResults` items.
5. Errors SHALL be returned as tool results with `isError: true` and a plain-English message saying what to do next.

## Requirement 2 – Every call through the Gatekeeper

1. THE runtime SHALL call the adapter's `invoke` and `dryRun` only through `Gatekeeper.execute`.
2. THE agent identity (MCP client name/version) SHALL be recorded in every entry.

## Requirement 3 – Approval flow

1. WHEN a write returns `pending` AND the client declared URL elicitation THE runtime SHALL return an `input_required`
   result with a URL-mode elicitation pointing to the approval screen and an HMAC-protected `requestState` holding
   the approval id.
2. WHEN the client retries with that state THE runtime SHALL execute the write if the approval is approved, or report
   that it is still pending / rejected.
3. WHEN the client did not declare URL elicitation THE runtime SHALL return the approval URL and id as text and the
   agent SHALL retry with `necro_approval_id`.
4. THE runtime SHALL offer `necro_approval_status` and `necro_whoami` helper tools; their calls are recorded as events.

## Requirement 4 – Transports and identity

1. THE runtime SHALL serve stdio (principal from `NECRO_PRINCIPAL` / `NECRO_GROUPS`) and Streamable HTTP.
2. ON HTTP THE runtime SHALL require a bearer token issued by `necro token issue` for this server's audience and
   SHALL reject tokens for other audiences (no token passthrough).
3. ON HTTP THE runtime SHALL validate Host and Origin headers against localhost unless configured otherwise.

## Requirement 5 – Hardening (task 14)

1. WHEN a result contains fields marked `personal` or `secret` in the IR output type THE Gatekeeper SHALL mask them
   unless a Cedar policy permits `readSensitive` for the principal and system, and SHALL record `maskedFields` or
   `unmaskedBy` in the outcome entry.
2. THE runtime SHALL cap list results at `maxResults` (default 200) and say so in the tool result.
3. WHEN a principal exceeds the token bucket for a tool THE Gatekeeper SHALL record the attempt, block it with a
   plain-English message that says how long to wait, and SHALL NOT open an approval request.
4. THE runtime SHALL read secrets only through `getSecret(name)` (environment, then macOS keychain) and SHALL
   remove every loaded secret from Book of the Dead entries, tool results, dry runs, errors and stderr logs.
