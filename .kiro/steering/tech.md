---
inclusion: always
---

# Tech stack and rules

- **Runtime:** Node ≥ 22 (`.nvmrc`), TypeScript strict (ESM, `NodeNext`), pnpm workspaces. Source is run directly with `tsx`;
  packages export `src/index.ts` (no build step for libraries).
- **MCP:** TypeScript SDK **v2** only: `@modelcontextprotocol/server` and `@modelcontextprotocol/client` (2.x).
  - Schemas: `import * as z from 'zod/v4'` and `z.object({...})` for `inputSchema`.
  - stdio: `serveStdio(factory)` from `@modelcontextprotocol/server/stdio`.
  - HTTP: `createMcpHandler(factory)`; mount `handler.fetch` with host/origin validation in front.
  - Elicitation on the 2026-07-28 protocol: return `inputRequired({ inputRequests: { k: inputRequired.elicitUrl(...) } })`.
  - **Never** import `@modelcontextprotocol/sdk` (v1), `McpServer.tool()`, `StdioServerTransport + connect()`.
- **Policies:** Cedar via `@cedar-policy/cedar-wasm/nodejs` (`isAuthorized`). Policies live in `*.cedar` files.
- **HTTP services / mocks:** Hono + `@hono/node-server`.
- **Persistence:** Book of the Dead = append-only JSONL with canonical JSON; mocks use `better-sqlite3`.
- **Crypto:** `node:crypto` only (SHA-256, AES-256-GCM, Ed25519). No home-grown primitives.
- **Tests:** Vitest + `fast-check` for property-based tests (PBT). Playwright + axe for UIs.
  - Every package has `test/`. Write the failing test first (TDD).
  - PBT is mandatory for codecs (roundtrips), the hash chain (tamper detection), the Gatekeeper (no write
    without approval) and the PII Guard (no clear personal value reaches the client or the chain, placeholders
    roundtrip, foreign sessions are rejected).
- **Style:** small pure functions, explicit types at package boundaries, errors in plain English that tell the
  user what to do next. Log to stderr in MCP stdio servers (stdout is the protocol channel).
- Before finishing a task run `pnpm check` (typecheck, lint, test, submission guard).
