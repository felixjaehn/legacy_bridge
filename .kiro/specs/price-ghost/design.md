# Design: Price Ghost

## Overview

```
.eml ──ingest_price_mail──▶ MailStore (NECRO_HOME/price-ghost/mails, untrusted)
                              │ sender checks (SPF / DKIM / supplier domain)
agent ──propose_price_change──▶ checks (quotes, date, currency, supplier, deviation)
                              │ reads via runtime runner → Gatekeeper → ODataAdapter → Ghost SAP
                              ▼
                    Gatekeeper: pending approval (dry run + checks + quotes as evidence)
                              │ approval screen (packages/web): bob [+ carol above threshold]
agent ──apply_price_change────▶ runner → Gatekeeper (approvedParams only) → OData create → new validity
```

## Components (`apps/price-ghost/src/`)

| File        | Purpose                                                                                            |
| ----------- | -------------------------------------------------------------------------------------------------- |
| `mime.ts`   | RFC 5322 / MIME parser with node built-ins (mailparser is not installable offline)                 |
| `checks.ts` | Pure checks: trusted Authentication-Results, SPF/DKIM/domain lights, lookalikes, quotes, deviation |
| `mails.ts`  | `MailStore` (content-addressed ids, 0600 files) and `wrapUntrusted()`                              |
| `config.ts` | Loads `necro.config.json`, Price Ghost policies, supplier master, target IR                        |
| `server.ts` | `createPriceGhostServerFactory()` and `createPriceGhost()`                                         |
| `demo.ts`   | `startDemo()` – Ghost SAP, approval screen, MCP over HTTP                                          |
| `main.ts`   | stdio entry point for MCP clients                                                                  |

## Decisions

- **Runtime runner.** `packages/runtime` now exports `createOperationRunner({ ir, adapter, env })`, the same path the
  generated tools use (`Gatekeeper.execute` + `makeTarget`). Price Ghost uses it for reads and the write, so the
  architecture test (only `makeTarget` touches the adapter) stays valid. `clientOf` is exported so app tools record
  the agent the same way.
- **Raw create tool hidden.** Price Ghost passes a read-only copy of the IR to `createNecroServerFactory`. The write
  is requested by `propose_price_change` and executed by `apply_price_change` (separate tool instead of
  `necro_approval_id`, so the agent cannot resend changed values; the Gatekeeper uses `approvedParams` anyway).
- **Local tools are gated too.** `ingest_price_mail`, `read_price_mail` and `propose_price_change` run as `read`
  actions on system `price-ghost` through `Gatekeeper.execute` with a local target. They are therefore subject to
  Cedar (default deny, kill switch) and get intent + outcome entries. `eml` and `quotes` are redacted as personal.
- **Hard rejections vs. traffic lights.** Value problems the agent can fix (quotes, date, currency, wrong supplier)
  reject the proposal. Sender authenticity is a judgement for the human: red lights are shown and force a second
  approver.
- **Trusted Authentication-Results only.** The receiving server prepends its header; only the topmost header with our
  authserv-id counts. Anything else may be forged by the sender.
- **Deviation per unit.** `price / priceUnit` is compared, so "13.10 per 100" and "0.131 per 1" are equal.
- **Deterministic tests.** `today` is injected (Ghost SAP and Price Ghost), tests run Ghost SAP in memory and the
  demo on port 0.

## Deviations from the plan

- `mailparser` is not available offline: own parser in `src/mime.ts` (≈250 lines), covered by unit tests and PBT.
- Approval screen: checks with `{id, label, status, reason}` are now rendered as traffic lights and quotes with the
  value highlighted (`packages/web/src/server/pages.tsx`), still inside the untrusted block.
