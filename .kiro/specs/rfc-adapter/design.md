# Design: RFC/BAPI adapter

## Overview

```
legacy/purchasing.rfc.json ──parseRfcSignature()──▶ Necro-IR (kind "rfc", binding: functionModule, params, testRun,
                                                     documentNumber, commit, commitFunction, rollbackFunction)
agent ──tool call──▶ runtime ──Gatekeeper──▶ RfcAdapter
   first call (write):  dryRun → TESTRUN = 'X' → ROLLBACK      → approval request with the TESTRUN messages
   after approval:      consume approval (Book of the Dead entry) → invoke(ctx.approval)
                        → BAPI → RETURN ok? → BAPI_TRANSACTION_COMMIT → documentNumber → outcome entry
```

## Components (`packages/adapter-rfc/src/`)

| File           | Purpose                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------- |
| `signature.ts` | Zod schema of `*.rfc.json`, classification by BAPI verb, tool names, IR builder               |
| `abap.ts`      | ABAP types, `toAbap` / `fromAbap` codec, IR type mapping, `AbapValueError`                    |
| `transport.ts` | `RfcTransport` / `RfcConnection` interfaces and `loadTransport` for `adapter.transportModule` |
| `adapter.ts`   | `RfcAdapter` (describe/invoke/dryRun), RETURN handling, the commit gate                       |

Registered in `packages/adapters` (`registerAdapter('rfc', …)`, `baseDir` = generated directory) and in the
generator parser table (`packages/generator/src/describe.ts`).

## Decisions

- **JSON instead of SE37 screenshots or SDK metadata.** A signature file can be written from SE37 by hand or
  exported once; it needs no SAP library and is reviewed like any other legacy description.
- **Commit gate in two places.** The Gatekeeper is the enforcement point: it consumes the approval (which writes the
  approval entry to the Book of the Dead, fail-closed) and only then passes `{ correlationId, approval }` to the
  target. `makeTarget()` in the runtime forwards it as `ctx.approval`. The adapter refuses writes without it, or
  when the approver equals the principal, before anything is sent. Reads never receive an approval.
- **One session per call.** The BAPI and `BAPI_TRANSACTION_COMMIT` run in the same RFC session, as SAP requires.
  Closing the session discards anything not committed, so an exception in between can never leave a half-written
  change behind.
- **TESTRUN only via dryRun.** `invoke` always sends `TESTRUN = ''`; `dryRun` always sends `X` and rolls back. The
  parameter is hidden from the tool schema, so an agent cannot turn a test run into a real one or the other way.
- **RETURN is the contract.** Messages of type E, A or X stop the call: writes are rolled back, the message text is
  quoted in a plain-English error and lands in the failed outcome entry.
- **No new dependency.** Ghost SAP's RFC mock is plain TypeScript and matches the transport interface structurally,
  so the mock does not depend on the adapter.

## Optional local transport (not committed)

A real system needs the SAP NW RFC SDK, which may not be committed (see `.kiro/steering/sap.md`). To connect
locally, install the SDK and `node-rfc` outside the repo and write a module next to the generated server, for
example `generated/purchasing/local-rfc.mjs` (`generated/*/local-rfc.*` is gitignored):

```js
import { Client } from 'node-rfc';
export function createRfcTransport(options, secret) {
  return {
    async open() {
      const c = new Client({ ...options, user: secret('SAP_RFC_USER'), passwd: secret('SAP_RFC_PASSWORD') });
      await c.open();
      return { call: (fm, params) => c.call(fm, params), close: () => c.close() };
    },
  };
}
```

and set `adapter.transportModule` to `"./local-rfc.mjs"` and `adapter.transportOptions` to the non-secret
connection settings (`ashost`, `sysnr`, `client`). Use a technical user restricted via `S_RFC` to the listed
function modules. This path is documented only; it was not run here.

## Ghost SAP over RFC (`mocks/ghost-sap/src/rfc.ts`)

- Invented info records 5300000123-5300000126 (suppliers 17300001-17300003, materials RM-1000, RM-1001, RM-2000,
  RM-3000) and one committed purchase order 4500000001; new orders get 4500000002, 4500000003, …
- `BAPI_PO_CREATE1` checks supplier, purchasing organization, items, info record per material and quantity and
  answers with BAPIRET2 messages (`ZGHOST 010`-`017`); TESTRUN only checks.
- `calls` logs every function module call per session, `snapshot()` returns the full state; the tests use both to
  prove that TESTRUN never mutates and that commits happen only after approval.
- `createRfcTransport()` (one shared system per process, for `necro haunt`) and `createContractMock()` (fresh system
  per contract test, `{ adapter: { transport } }`).
