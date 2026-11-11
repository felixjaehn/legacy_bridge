# Design: Procurement app

## Overview

```
agent ──procurement_compare_prices──▶ local read (procurement) ─▶ runner reads: info records, org/plant, validities, scales
                                                                  (Gatekeeper → ODataAdapter → SAP mock OData)

agent ──procurement_propose_validity──▶ checks (date, org/plant, currency, deviation, scales)
                                         │ runner → Gatekeeper: pending approval (CheckPriceConditionValidity dry run)
                                         ▼ approval screen: bob [+ carol above threshold]
agent ──procurement_apply_validity────▶ runner (approvedParams) → OData create → new validity, old one delimited

agent ──procurement_propose_purchase_order──▶ pre-checks + server-computed scale prices
                                         │ runner → Gatekeeper: pending approval, dry run = BAPI_PO_CREATE1 TESTRUN
                                         │                     + BAPI_TRANSACTION_ROLLBACK (RFC adapter)
                                         ▼ approval screen: bob
agent ──procurement_commit_purchase_order──▶ runner (approvedParams) → BAPI_PO_CREATE1 → BAPI_TRANSACTION_COMMIT
                                              → PO number in the outcome entry
```

## Components (`apps/procurement/`)

The app is built on the template (`.kiro/specs/app-kit/design.md`): `app.json` declares it, `src/rules.ts` computes
what the spec cannot say, and `createAppFromSpec` of `@legacy-bridge/runtime` serves it.

| File                   | Purpose                                                                                                                                                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app.json`             | Targets (`generated/inforecord` OData, reads exposed; `generated/purchasing` RFC, nothing exposed), policies, settings (`deviationThreshold`, `validTo`, `maxOrderItems`) and the six tools: inputs, require/check steps, approval parameters, four-eyes condition, texts |
| `src/rules.ts`         | Named rules: price rows per org/plant (`ctx.read`), comparison text, deviation, approval-screen summary, priced order lines, BAPI RETURN errors; `settingsSchema`                                                                                                         |
| `src/pricing.ts`       | Pure: validity in force on a date, scale price for a quantity, per-unit price, cheapest per currency                                                                                                                                                                      |
| `src/checks.ts`        | Pure: valid-from date, deviation per unit with traffic light, two-decimals check                                                                                                                                                                                          |
| `src/index.ts`         | Template-owned (`bridge new app --check procurement`): `createApp()` from `app.json` and the rules                                                                                                                                                                        |
| `src/demo.ts`          | `startDemo()`: SAP mock OData + RFC on one database, approval screen, the app over MCP (`startAppHttp`)                                                                                                                                                                   |
| `src/main.ts`          | stdio entry point for MCP clients                                                                                                                                                                                                                                         |
| `test/package.test.ts` | Template-owned architecture test (`checkAppBoundary`)                                                                                                                                                                                                                     |

## Decisions

- **Two targets, one environment.** The OData adapter serves `generated/inforecord`, the RFC adapter
  `generated/purchasing`; both are wrapped by one `BridgeEnvironment` (Gatekeeper, Audit log, PII guard) and
  one runner each from `createOperationRunner`. The architecture test (only `makeTarget` touches adapters) stays
  valid.
- **Raw write tools hidden.** The base server gets a read-only copy of the info record IR. The purchasing IR is not
  exposed as tools at all; `procurement_read_purchase_order` reads orders through the runner.
- **Separate propose and execute tools.** The agent cannot resend changed values; execution passes `params: {}` and
  the approval id, and the Gatekeeper uses `approvedParams`. An approval is bound to its tool and single use.
- **Local tools are gated.** Compare and the two proposals run as `read` on system `procurement` through
  `Gatekeeper.execute`, so Cedar (default deny, kill switch) applies and each gets intent + outcome. Every inner read
  is a separate, audited runner call.
- **Hard rejections vs. traffic lights.** Problems the agent can fix (date, currency, org/plant, plant of another
  organization, no price, delivery date, mixed currencies) reject the proposal before an approval exists. Judgement
  calls are lights for the approver (deviation, dropped scale lines, free texts).
- **Scale price rule.** The scale line with the largest quantity not above the order quantity applies; below the
  first line (or without lines) the base rate of the validity applies. The SAP mock uses the same rule, so the price the
  approver sees is the price the TESTRUN confirms. PBTs: result is always the base rate or one of the lines, the
  selected line is monotone in the quantity.
- **Server-computed prices on the order.** `NET_PRICE` and `PRICE_UNIT` are set by the Procurement app, so the approver
  approves concrete prices; if prices change before the commit, the SAP mock keeps the approved price and warns (W).
- **TESTRUN with errors.** The Gatekeeper runs the dry run while it opens the approval, so an approval exists before
  the TESTRUN result is known. The Procurement app pre-checks everything it needs for the price (so E messages are rare) and
  leaves the rest (e.g. minimum order quantity) to the SAP mock. On an E message the tool returns an error with the
  messages ("TESTRUN FAILED", ask the approver to reject); the approval screen shows the messages in the dry-run
  section and an amber "TESTRUN" check telling the approver to reject on type E. A real run after an approval still
  fails in SAP and is recorded as an error outcome; nothing is committed.
- **Scales are read-only.** The OData mock accepts a deep insert of scale lines with the validity, but the generated
  create operation has no navigation field and the OData adapter sends only IR input fields. Supporting it would
  need an adapter change, and splitting validity and scales into two approvals is not acceptable. The proposal shows
  an amber check when the current price has scale lines.
- **Free text is data.** Item short texts are cut to 40 characters (CHAR 40) without control characters; they are
  parameters, never part of checks or the summary.
- **Deterministic tests.** `today` is injected (SAP mock OData, RFC and Procurement app), the SAP mock runs in memory, the
  demo on port 0.

## Deviations from the plan

- Scale writes are not supported (see above); scales are read and used for prices only.
- No order-value threshold for a second approver on purchase orders yet (no requirement for it).
- Since the rebuild on the template (app version 1.0.0) the hand-written server is gone. Behaviour changes that come
  from the template: the comparison text and structured result are built from the Gatekeeper's pseudonymised
  result; every app tool waits for the known-values registration; the pending purchase-order result also carries
  `requiresSecondApproval` (always `false`) plus `orderValue` and `currency`; approvals record the evidence kind
  (`procurement-price-validity`, `procurement-purchase-order`) and `app: { id, version }`, and the apply tools refuse
  approvals of another kind with a plain-English error.
