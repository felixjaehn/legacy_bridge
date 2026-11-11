# Procurement app

Purchasing over MCP for SAP systems: compare price validities across purchasing organizations and plants (with
quantity scales), propose a new price validity, and create purchase orders through BAPI_PO_CREATE1 TESTRUN →
approval by a different person → BAPI_TRANSACTION_COMMIT. Built on Legacy Bridge (generated servers
`generated/inforecord` (OData) and `generated/purchasing` (RFC), Gatekeeper, Audit log, PII guard) and only
its public package APIs. Runs against the SAP mock (`mocks/sap-mock`), a local mock for SAP systems. Not affiliated with
SAP SE. All suppliers, materials and prices are invented.

A plain-English guide to both apps (who decides what, the rules, how to try it) is in [docs/apps.md](../../docs/apps.md).

## Run the demo

```sh
pnpm demo:procurement        # or: pnpm --filter @legacy-bridge/procurement demo
```

This starts three servers on 127.0.0.1, all sharing one state directory (`BRIDGE_HOME`, default `./.bridge`):

| Server            | URL                                                                | Port variable          |
| ----------------- | ------------------------------------------------------------------ | ---------------------- |
| SAP mock (OData)  | http://localhost:4710/sap/opu/odata/sap/API_INFORECORD_PROCESS_SRV | `PROCUREMENT_SAP_PORT` |
| SAP mock retro UI | http://localhost:4710/ui                                           |                        |
| Approval screen   | http://localhost:4747/approvals (sign in as `bob` or `carol`)      | `PROCUREMENT_WEB_PORT` |
| Procurement MCP   | http://localhost:4760/mcp (audience `bridge:procurement`)          | `PROCUREMENT_MCP_PORT` |

The RFC side of SAP mock runs in the same process on the same database, so a price posted over OData is the price a
purchase order gets. Port `0` picks a free port. The script prints a bearer token for `alice` (group
`procurement-buyers`) and example prompts. Configure your MCP client with the URL and
`Authorization: Bearer <token>`. For stdio clients (e.g. Kiro) use
`BRIDGE_PRINCIPAL=alice BRIDGE_GROUPS=procurement-buyers pnpm --filter @legacy-bridge/procurement start` while the SAP mock and
`pnpm web` run (purchase orders then go to an in-memory SAP mock RFC unless `transportOptions.dbFile` points at the
SAP mock database).

## Tools

| Tool                                 | What it does                                                                                                                                                            |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `procurement_compare_prices`         | For a material or info record: the validity in force on a date per org/plant, scale lines, price per unit, scale price for a quantity; cheapest per currency marked (★) |
| `procurement_propose_validity`       | Checks a new price for one info record in one org/plant and opens an approval (dry run `CheckPriceConditionValidity`)                                                   |
| `procurement_apply_validity`         | After approval: posts the approved values as a new validity; the old one is delimited (end = new start - 1 day)                                                         |
| `procurement_propose_purchase_order` | Builds BAPI_PO_CREATE1 from supplier, org and items, prices each item from the validity and its scale, runs the TESTRUN and opens an approval                           |
| `procurement_commit_purchase_order`  | After approval: BAPI_PO_CREATE1 + BAPI_TRANSACTION_COMMIT; the PO number goes into the outcome entry                                                                    |
| `procurement_read_purchase_order`    | BAPI_PO_GETDETAIL1                                                                                                                                                      |
| `inforecord_*` (generated reads)     | Info records, org/plant data, validities, scales, the dry-run function. The raw create tools of both systems are not exposed.                                           |

Rejected before any approval, with a plain-English error and recorded in the audit log:

- validity: valid-from in the past, currency different from the existing condition, org/plant not maintained for the
  info record, unknown info record, more than two decimals;
- purchase order: plant of another purchasing organization, no info record of the supplier for the material, no
  price valid today, delivery date in the past, items in different currencies.

Shown as traffic lights to the approver: the deviation per unit (above `deviationThreshold`, 10 %, a second,
different approver is required), scale lines that a new validity would drop, item short texts written by the agent
(data, not instructions), the price per item with the scale line used, the order value and the TESTRUN.

## Example session

```
agent: procurement_compare_prices { material: "RM-1000", quantity: 1000 }
  ★ 5300000123 supplier 17300001 RM-1000 · purchasing organization 1010 / plant 1010: 12.40 EUR per 100 PC … scale
    from 1: 12.40, from 500: 12.00, from 1000: 11.50 · for 1000 PC: 11.50 per 100 = 115.00 EUR
  ★ 5300000123 … purchasing organization 1710 / plant 1710: 13.20 USD per 100 PC … for 1000 PC: 12.60 per 100
agent: procurement_propose_purchase_order { supplier: "17300001", purchasingOrganization: "1010",
         items: [{ material: "RM-1000", plant: "1010", quantity: 5000, deliveryDate: "2026-11-20" }] }
  Not created yet: a different person must approve this purchase order.
  TESTRUN passed: S Item 10: net price 11.50 EUR per 100 PC from the scale (1000 PC and more) …
bob approves on the approval screen
agent: procurement_commit_purchase_order { approvalId: "…" }
  Purchase order created and committed. Document number: 4500000002
agent: procurement_propose_purchase_order { supplier: "17300001", purchasingOrganization: "1010",
         items: [{ material: "RM-1000", plant: "1010", quantity: 1000 }] }
  Created and committed automatically under policy procurement-auto-approve-small-orders (order value 115.00 EUR,
  supplier 17300001: a small order from a known supplier, no second person needed).
  Document number: 4500000003
```

The second order (115.00 EUR) is below 500 EUR and comes from a supplier on the policy's list, so the rule
`procurement-auto-approve-small-orders` lets it run once the TESTRUN passed. The first (575.00 EUR) waits for a person.

If the TESTRUN returns an error (for example a quantity below the minimum order quantity), the tool answers
"TESTRUN FAILED" with the messages and asks for the request to be rejected; the approval screen shows the messages.
Even if someone approves it, the SAP mock refuses the real run and nothing is committed.

## Policies

`policies/procurement.cedar`: `procurement-buyers` may read `inforecord`, `purchasing` and the local `procurement`
tools and request the two writes; `procurement-readers` may only read; everything else is denied. No
`readSensitive`, so personal fields such as `CreatedByUser` stay placeholders. The base policies of the Gatekeeper
always apply (every write waits for a different person).

One rule lets a write run without a second person: `procurement-auto-approve-small-orders` permits `autoApprove` for
purchase orders below 500.00 EUR (`amount < 50000` cents, currency EUR) from the suppliers `17300001` and `17300002`.
The order value and supplier come from the app, priced from the info records in SAP, not from the agent. The TESTRUN
must pass, and the audit log names the policy in the intent entry. Price validities are never auto-approved. Delete
the policy to send every purchase order to a person again; change the amount or supplier list to tune it.

## How it is built

The app is a spec plus rules on the Legacy Bridge template; there is no hand-written MCP server:

- `app.json` declares the two targets, the policy file, the settings and all six tools: their inputs, the hard
  checks the spec can express (a material or an info record, the currency of the existing condition, one currency per
  order), the traffic lights for the approver, the approval parameters, the four-eyes condition, the TESTRUN handling
  and every text the agent sees. The generated `inforecord` reads are exposed as they are (`"expose": "reads"`), the
  RFC target exposes nothing.
- `src/rules.ts` holds the named rules the tools call: price rows per purchasing organization and plant (read through
  `ctx.read`, so every read is gated and audited), the comparison text, the deviation per unit, the approval
  screen's summary, the priced order lines and the BAPI RETURN errors. `src/pricing.ts` and `src/checks.ts` are pure
  helpers with property-based tests.
- `src/index.ts`, `src/main.ts` (serves the app over stdio) and `test/package.test.ts` belong to the template.
  `pnpm bridge new app --check procurement` proves they match app.json; `pnpm bridge new app --update procurement`
  re-renders them.
- `src/demo.ts` wires the SAP mock and the approval screen to the app.

## Configuration

`settings` in `app.json` (validated by `settingsSchema` in `src/rules.ts` before the server starts):

| Setting              | Value        | Meaning                                                                   |
| -------------------- | ------------ | ------------------------------------------------------------------------- |
| `deviationThreshold` | `0.1`        | A new price more than 10 % per unit from the current one needs two people |
| `validTo`            | `9999-12-31` | Validity end of new price conditions                                      |
| `maxOrderItems`      | `20`         | Most items in one purchase order (input bound and tool description)       |

To change the four-eyes threshold, edit `deviationThreshold` (for example `0.05`) and restart; no code changes. The
targets in `app.json` hold the OData base URL and service path of `generated/inforecord` and the RFC transport module
of `generated/purchasing`. Secrets are referenced by environment variable name only.

## Limits

- Quantity scales are read-only: a new validity is created without scale lines (an amber check says so). The mock
  accepts deep inserts, but the generated create operation has no navigation field.
- Prices are compared only within a currency (no exchange rates).
- An approval is opened before the TESTRUN result is known (the Gatekeeper runs the dry run while creating it).
- Purchase orders have no order-value threshold for a second approver: orders from 500 EUR need one approver, and
  orders below 500 EUR from a listed supplier need none (see Policies). An order split into several small ones is not
  detected across requests.

## Tests

`pnpm vitest run apps/procurement`: the app spec, its settings and policies (`test/app.test.ts`), the template's
architecture test (`test/package.test.ts`), pure pricing and checks with PBTs (scale selection, monotonicity, per-unit
invariance), end to end through an MCP client with in-process SAP mock and approval screen (compare, validity,
second approver, rejections, purchase order commit only after approval, TESTRUN error, injected short text), and the
demo over real HTTP on free ports.
