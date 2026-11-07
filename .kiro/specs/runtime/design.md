# Design: MCP runtime

## Adapter contract

```ts
interface Adapter {
  describe(): BridgeIR | Promise<BridgeIR>;
  invoke(op: Operation, input: Record<string, unknown>, ctx: InvokeContext): Promise<InvokeResult>;
  dryRun?(op: Operation, input: Record<string, unknown>, ctx: InvokeContext): Promise<unknown>;
}
InvokeResult = { data: unknown; documentNumber?: string; nextCursor?: string }
```

## Server factory

`createBridgeServerFactory(opts)` returns `(identity) => McpServer`. It is used by `serveStdio` (identity from env)
and by `createMcpHandler` (identity from the verified bearer token in `authInfo.extra`).

`makeTarget(op, adapter)` is the **only** place that references `adapter.invoke` / `adapter.dryRun`; it returns a
`GateTarget` that is handed to `Gatekeeper.execute`. An architecture test asserts this.

## Approval round trip

```
call (write) ─▶ Gatekeeper.execute ─▶ pending
   ├─ client supports elicitation.url ─▶ inputRequired({approval: elicitUrl(url)}, requestState = mint({approvalId}))
   │      retry ─▶ requestState.approvalId ─▶ Gatekeeper.execute(approvalId) ─▶ ok | pending | blocked
   └─ otherwise ─▶ text "ask a second person to open <url>, then call again with bridge_approval_id"
```

`requestState` uses the SDK's HMAC codec with a 32-byte key in `.bridge/keys/request-state.key` (shared by all
instances of one installation).

## HTTP

`createHttpFetch(opts)` → `(Request) => Promise<Response>`: host/origin validation → bearer verification through
`TokenRegistry` (SHA-256 hashed tokens with audience) → `handler.fetch(req, { authInfo })`. Served with
`@hono/node-server`.
